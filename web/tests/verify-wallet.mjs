import assert from 'node:assert/strict';
import {AbiCoder} from 'ethers';
import {selectorOf} from '@taperelay/client';
import {WalletController} from '../apps/admin/wallet-controller.js';
import {findCurrentCircuits} from '../vendor/current-circuits.js';
const owner='0x'+'1'.repeat(40),other='0x'+'2'.repeat(40);let address=owner,holder=owner,chain='0xc4',signed=0,sent=0;
const events={};const provider={on:(k,v)=>events[k]=v,request:async({method})=>{if(method==='eth_chainId')return chain;if(method==='eth_accounts'||method==='eth_requestAccounts')return [address];if(method==='eth_sendTransaction'){sent++;return '0x123';}if(method==='eth_getTransactionReceipt')return {status:'0x1'};throw new Error(method);}};
const sdk={createKernel:()=>({resolve:async()=>({status:'ok',holder,container:other})}),normalizeCircuitInput:s=>s.endsWith('.tape')?s:s+'.tape',readDiscovery:async()=>({status:'ok',primaryNames:['relay1.taperelay.com:443'],serverNames:['relay1.taperelay.com:443']}),eip1193Wallet:()=>({}),authorizeSession:async({seconds,scopes})=>{assert.equal(seconds,8*60*60);assert.deepEqual(scopes,['objects','pointers']);signed++;return {privateKey:new Uint8Array([9]),delegation:{},expires:Date.now()/1000+seconds};},delegationSigner:()=>owner};
const c=new WalletController({sdk,provider});await c.connect('1.2.0');assert.equal(signed,1);await c.assert();const key=c.session.privateKey;events.accountsChanged();assert.equal(c.identity,null);assert.equal(key[0],0);await assert.rejects(()=>c.assert());
address=other;await assert.rejects(()=>c.connect('1.2.0'),/不是/);assert.equal(signed,1,'Non-owner cannot obtain authorization');address=owner;await c.connect('1.2.0');holder=other;await assert.rejects(()=>c.assert(),/变化/);assert.equal(c.identity,null);
holder=owner;await c.connect('1.2.0');const transport=await c.chain();address=other;await assert.rejects(()=>transport.send({to:other,data:'0x'}));assert.equal(sent,0,'Account rechecked before sending');
address=owner;await c.connect('1.2.0');c.session.expires=0;await assert.rejects(()=>c.assert(),/失效/);await assert.rejects(()=>new WalletController({sdk}).connect('1.2.0'),/钱包/);
const originalSigner=sdk.delegationSigner;sdk.delegationSigner=()=>other;await assert.rejects(()=>c.connect('1.2.0'),/签名校验失败/);assert.equal(c.session,null);sdk.delegationSigner=originalSigner;
const originalAuthorize=sdk.authorizeSession;sdk.authorizeSession=async()=>{throw Object.assign(new Error('用户取消'),{code:4001});};await assert.rejects(()=>c.connect('1.2.0'),/用户取消/);assert.equal(c.identity,null);sdk.authorizeSession=originalAuthorize;
console.log('PASS: owner gate, signature verification, account switch, owner transfer, expiration, and per-transaction recheck.');

const originalKernel=sdk.createKernel;
sdk.createKernel=()=>({resolve:async name=>({status:'ok',holder:name==='2.2.0.tape'?other:owner,container:other})});
sdk.findCircuits=async(kernel,who,options)=>{assert.equal(who,owner);assert.deepEqual(options.chainIds,[196]);return [{name:'1.2.0.tape'},{name:'2.2.0.tape'},{name:'1.3.0.tape'}];};
const picker=new WalletController({sdk,provider}),beforeSigned=signed;
const listed=await picker.discover(['1.2.0.tape',null]);assert.deepEqual(listed.circuits,['1.2.0.tape']);assert.equal(signed,beforeSigned,'Discovery does not request session signatures');
sdk.findCircuits=async()=>{events.accountsChanged();return [{name:'1.2.0.tape'}];};await assert.rejects(()=>picker.discover(),/查询期间/);
sdk.findCircuits=async(kernel,who,options)=>{options.onScan({failed:true});return [];};assert.equal((await picker.discover()).scan.failed,true);
sdk.createKernel=originalKernel;
console.log('PASS: X Layer-only circuit discovery, owner verification, no signing during listing, account change and RPC failure reporting.');

// Initialization is a reset, not a user-visible session lock.
let locks=0,scans=0;const progress=[];
const fastSdk={...sdk,createKernel:()=>({resolve:async()=>({status:'ok',holder:owner,container:other})}),findCircuits:async()=>{scans++;return [];}};
const fast=new WalletController({sdk:fastSdk,provider,onLock:()=>locks++});
assert.deepEqual((await fast.discover(['1.2.0.tape'],{onProgress:value=>progress.push(value)})).circuits,['1.2.0.tape']);assert.equal(scans,0,'Verified recent circuits bypass log scan');assert.equal(locks,0,'Normal discovery must not show locked status');
await fast.connect('1.2.0');assert.equal(locks,0,'Normal authorization must not show locked status');
let finish;const hangingSdk={...fastSdk,findCircuits:async()=>new Promise(resolve=>finish=resolve)};
const hanging=new WalletController({sdk:hangingSdk,provider});
await assert.rejects(()=>hanging.discover([],{timeoutMs:30}),/超时/);finish([{name:'1.2.0.tape'}]);await new Promise(resolve=>setTimeout(resolve,5));assert.equal(hanging.identity,null,'Late scan results do not authorize a session');
const retry=await hanging.discover(['1.2.0.tape']);assert.equal(retry.circuits.length,1,'Retry succeeds after timeout');
const cancelled=hanging.discover([]);await new Promise(resolve=>setTimeout(resolve,5));hanging.lock(false,new Error('取消查询'));await assert.rejects(()=>cancelled,/取消查询/);finish([]);
const listeners={};let walletChain='0x1';const eventful={on:(name,callback)=>listeners[name]=callback,request:async({method})=>{if(method==='eth_requestAccounts'){listeners.accountsChanged([owner]);return [owner];}if(method==='eth_chainId')return walletChain;if(method==='wallet_switchEthereumChain'){walletChain='0xc4';listeners.chainChanged(walletChain);return;}if(method==='eth_accounts')return [owner];throw new Error(method);}};
const initialEvents=new WalletController({sdk:fastSdk,provider:eventful,onLock:()=>{throw new Error('Unexpected lock while connecting');}});assert.equal((await initialEvents.discover(['1.2.0.tape'])).circuits.length,1,'Wallet approval and expected chain switch events do not lock login');
console.log('PASS: silent initialization, cached discovery, timeout, cancellation, stale-result rejection, retry and expected wallet events.');

const {findCircuits}=await import('../vendor/mycircuits.js');
const abortScan=new AbortController();let calls=0;
const pendingScan=findCircuits({networks:[{chainId:196}],rpc:{forChain:()=>({pinBlock:()=>new Promise(()=>{}),many:async()=>{calls++;return [];}})}},owner,{signal:abortScan.signal});
abortScan.abort(new Error('停止扫描'));await assert.rejects(()=>pendingScan,/停止扫描/);assert.equal(calls,0,'No log requests after cancelled block lookup');
let scanReport;const boundedRpc={pinBlock:async()=> '0x2710',many:async reqs=>{calls++;return reqs.map(()=>({ok:true,logs:[]}));}};
await findCircuits({networks:[{chainId:196}],rpc:{forChain:()=>boundedRpc}},owner,{maxScanMs:0,onScan:value=>scanReport=value});assert.equal(scanReport.partial,true);assert.equal(scanReport.blocks,300);
console.log('PASS: vendor discovery abort propagation and bounded scan batches.');

const disconnectHandlers={};const disconnectedProvider={on:(name,fn)=>disconnectHandlers[name]=fn,request:async()=>new Promise(()=>{})};
const disconnected=new WalletController({sdk:fastSdk,provider:disconnectedProvider});const waiting=disconnected.discover();disconnectHandlers.disconnect();await assert.rejects(()=>waiting,/查询期间/);
console.log('PASS: provider disconnect cancels a pending wallet prompt.');
let finishWallet;const delayedProvider={on(){},request:async()=>new Promise(resolve=>finishWallet=resolve)};const delayedLogin=new WalletController({sdk:fastSdk,provider:delayedProvider});const delayed=delayedLogin.connect('1.2.0');delayedLogin.lock(false,new Error('取消登录'));await assert.rejects(()=>delayed,/取消登录/);finishWallet([owner]);await new Promise(resolve=>setTimeout(resolve,5));assert.equal(delayedLogin.identity,null);
console.log('PASS: cancelled wallet approval cannot resume authorization later.');
const {circuitOfResolved}=await import('@taperelay/client');
const manualSdk={...fastSdk,circuitOfResolved,createKernel:()=>({resolve:async()=>({status:'ok',chainId:196,cpu:265,tokenId:7n,holder:owner,container:other})}),findCircuits:async()=>{throw new Error('Direct login must not scan');}};
const manual=new WalletController({sdk:manualSdk,provider});assert.equal((await manual.connect(other)).account,'7.2.265.tape');await assert.rejects(()=>manual.connect('0x123'),/请输入/);
const badContainer=new WalletController({sdk:{...manualSdk,createKernel:()=>({resolve:async()=>({status:'ok',chainId:8453,cpu:265,tokenId:7n,holder:owner,container:other})})},provider});await assert.rejects(()=>badContainer.connect(other),/不是有效/);
console.log('PASS: direct container login canonicalizes identity, rejects malformed addresses and other chains without scanning.');

const attachOnly=new WalletController({sdk:{...fastSdk,createKernel:()=>({resolve:async()=>{throw new Error('No lookup before choosing a method');}}),findCircuits:async()=>{throw new Error('No scan during wallet connection');}},provider});assert.equal((await attachOnly.discover([],{connectOnly:true})).address,owner);console.log('PASS: first-step wallet connection does not resolve or scan circuits.');
const unpaidState={status:'unpaid',opened:true,chainId:196,holder:owner,container:other};
const unpaidSdk={...fastSdk,createKernel:()=>({resolve:async()=>({...unpaidState})})};const unpaidManager=new WalletController({sdk:unpaidSdk,provider});const beforeUnpaid=signed;
await unpaidManager.connect('1405.2.265');await unpaidManager.assert();assert.equal(signed,beforeUnpaid+1,'Unpaid website status does not block holder authentication');
unpaidState.holder=other;await assert.rejects(()=>unpaidManager.assert(),/变化/);unpaidState.holder=owner;
for(const state of ['not-opened','store-changed','blocked','no-such-token']){unpaidState.status=state;await assert.rejects(()=>unpaidManager.connect('1405.2.265'),state==='not-opened'?/尚未开通/:/链上状态/);}
assert.equal(signed,beforeUnpaid+1,'Invalid containers/stores never request authorization');
console.log('PASS: unpaid holder login and ongoing authorization, ownership change rejection and distinct blocked/unopened/invalid status errors.');

const currentOwnerSdk={...fastSdk,findCurrentCircuits:async()=>({circuits:[{name:'1405.2.265.tape'},{name:'1.2.416.tape'}],complete:true}),findCircuits:async()=>{throw new Error('Recent-log scan must not hide current holdings');}};
const currentOwner=new WalletController({sdk:currentOwnerSdk,provider});
const holdings=await currentOwner.discover(['1405.2.265.tape']);
assert.deepEqual(holdings.circuits,['1405.2.265.tape','1.2.416.tape'],'A cached circuit must not hide holdings on other processors');
assert.equal(holdings.scan.source,'holdings');assert.equal(holdings.scan.complete,true);

const abi=AbiCoder.defaultAbiCoder(),factory='0x'+'a'.repeat(40);
const word=number=>abi.encode(['uint256'],[number]);
const addressOfCpu=index=>'0x'+(index+1n).toString(16).padStart(40,'0');
const selectors=Object.fromEntries(['cpuCount()','cpuAt(uint256)','balanceOf(address)','nextId()','ownerOf(uint256)','tokenOfOwnerByIndex(address,uint256)','aggregate3((address,bool,bytes)[])'].map(signature=>[signature,selectorOf(signature)]));
function simulateCall(to,data){
 const selector=data.slice(0,10),raw='0x'+data.slice(10);
 if(selector===selectors['cpuCount()'])return word(417n);
 if(selector===selectors['cpuAt(uint256)'])return abi.encode(['address'],[addressOfCpu(BigInt(raw))]);
 const processor=BigInt(to)-1n;
 const id=processor===265n?1405n:processor===416n?1n:null;
 if(selector===selectors['balanceOf(address)'])return word(id===null?0n:1n);
 if(selector===selectors['nextId()'])return processor===265n?word(1409n):null;
 if(selector===selectors['ownerOf(uint256)'])return abi.encode(['address'],[BigInt(raw)===id?owner:other]);
 if(selector===selectors['tokenOfOwnerByIndex(address,uint256)'])return id===null?null:word(id);
 throw new Error('Unexpected contract call '+selector);
}
const registryRpc={pinBlock:async()=>'0x1234',many:async requests=>requests.map(({params:[{to,data},block]})=>{
 assert.equal(block,'0x1234','All registry and ownership reads are pinned to the same block');
 if(data.slice(0,10)!==selectors['aggregate3((address,bool,bytes)[])'])return {ok:true,value:simulateCall(to,data)};
 const [calls]=abi.decode(['tuple(address target,bool allowFailure,bytes callData)[]'],'0x'+data.slice(10));
 const entries=calls.map(({target,callData})=>{const result=simulateCall(target,callData);return [result!==null,result??'0x'];});
 return {ok:true,value:abi.encode(['tuple(bool success,bytes returnData)[]'],[entries])};
})};
const registry={networks:[{chainId:196,factory}],rpc:{forChain:()=>registryRpc}};
const acrossProcessors=await findCurrentCircuits(registry,owner);
assert.deepEqual(acrossProcessors.circuits,[{name:'1405.2.265.tape'},{name:'1.2.416.tape'}]);
assert.equal(acrossProcessors.complete,true,'Current ownership can also be enumerated by a processor with no nextId');
assert.equal((await findCurrentCircuits(registry,owner,{maxProcessors:416})).complete,false,'A bounded registry scan must report incomplete coverage');
console.log('PASS: cached candidates are merged with actual holdings across X Layer processors.');
