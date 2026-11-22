import assert from 'node:assert/strict';
import * as real from '@taperelay/client';
import {siteConfig,loadRelayCatalog,publishRelayCatalog,MAX_CATALOG_BYTES} from '../shared/catalog-relay.js';
import {publicCatalog} from '../shared/catalog.js';

// Public deterministic test key. No real wallet, RPC or relay requests are made.
const wallet=real.keyWallet(new Uint8Array(32).fill(1));
const account='123.2.0.tape',servers=['a.example.com:443','b.example.com:443'];
const film={id:'public-film',title:'公开影片',type:'短片',year:2026,length:12,status:'published'};
const catalog=publicCatalog([film,{...film,id:'draft',title:'PRIVATE_DRAFT_MARKER',status:'draft'}]);
assert.equal(catalog.films.length,1);
assert.ok(!JSON.stringify(catalog).includes('PRIVATE_DRAFT_MARKER'));
assert.deepEqual(siteConfig('123.2.0'),{version:1,circuit:account,pointer:'catalog'});
assert.throws(()=>siteConfig('https://example.com'),/电路编号/);

function fixture(){
 let bytes=new TextEncoder().encode(JSON.stringify(catalog)),signed,mode='',writes=0,signs=0,uploads=0;
 const provider={request:async({method,params})=>{assert.equal(method,'eth_signTypedData_v4','No transaction or gas request');signs++;if(mode==='cancel')throw Object.assign(new Error('cancelled'),{code:4001});return wallet.signTypedData(JSON.parse(params[1]));}};
 const identity={account,address:wallet.address,servers,resolved:{status:'ok',holder:wallet.address}};
 const client={getPointer:async(server)=>{if(mode==='unreachable')throw Object.assign(new Error('offline'),{code:'network'});if(!signed||(mode==='partial'&&server===servers[1]))throw Object.assign(new Error('missing'),{code:'not-found'});if(mode==='conflict'&&server===servers[1])return JSON.parse((await real.signPointer(real.walletAuth(wallet,account),{...signed.pointer,target:'0x'+'b'.repeat(64)})).body);return mode==='tamper'?{...signed,pointer:{...signed.pointer,target:'0x'+'b'.repeat(64)}}:signed;},putPointer:async(server,auth,actualAccount,name,body)=>{assert.equal(actualAccount,account);assert.equal(name,'catalog');if(mode==='write-failure'&&server===servers[1])throw new Error('offline');writes++;signed=JSON.parse(new TextDecoder().decode(body));if(mode==='switch')controller.epoch++;}};
 const kernel={resolve:async()=>({...identity.resolved,holder:mode==='transfer'?'0x'+'2'.repeat(40):wallet.address})};
 const sdk={...real,createKernel:()=>kernel,readDiscovery:async()=>({status:'ok',primaryNames:servers,serverNames:servers}),createStoreClient:()=>client,sessionAuth:()=>({}),createTapeStore:()=>({upload:async value=>{uploads++;bytes=value;return {manifest:'a'.repeat(64),settled:Promise.resolve()};},check:async()=>({servers:Object.fromEntries(servers.map(server=>[server,{ok:mode!=='missing-replica',missing:mode==='missing-replica'?1:0}]))})}),readObject:async()=>new Uint8Array(),parseManifest:()=>({size:mode==='oversize'?MAX_CATALOG_BYTES+1:bytes.length}),readFile:async()=>mode==='corrupt'?new Uint8Array(bytes.length):bytes};
 const controller={identity,kernel,provider,epoch:1,session:{},abort:new AbortController(),assert:async()=>identity};
 return {sdk,controller,setMode:value=>mode=value,publish:()=>publishRelayCatalog({sdk,controller,catalog}),load:()=>loadRelayCatalog({sdk,config:siteConfig(account)}),counts:()=>({writes,signs,uploads})};
}

const happy=fixture();const first=await happy.publish();assert.equal(first.complete,true);assert.equal(happy.counts().signs,1);assert.deepEqual(await happy.load(),catalog);const second=await happy.publish();assert.ok(second.version>first.version,'Monotonic versions even within a second');
happy.setMode('conflict');await assert.rejects(happy.load,/冲突/);
happy.setMode('transfer');await assert.rejects(happy.load,/验证/);happy.setMode('tamper');await assert.rejects(happy.load,/验证/);happy.setMode('oversize');await assert.rejects(happy.load,/大小/);
const delegated=fixture();await delegated.publish();delegated.sdk.readPointer=async()=>({ok:true,signedBy:'session',pointer:{kind:'manifest'}});await assert.rejects(delegated.load,/不是持有人/);
const absent=fixture();await assert.rejects(absent.load,/尚未发布/);absent.setMode('unreachable');await assert.rejects(absent.publish,/完整核验/);assert.equal(absent.counts().uploads,0);
for(const mode of ['missing-replica','corrupt','cancel']){const f=fixture();f.setMode(mode);await assert.rejects(f.publish);assert.equal(f.counts().writes,0,mode+' cannot update pointer');}
const switched=fixture();switched.setMode('switch');await assert.rejects(switched.publish,/授权变化/);assert.equal(switched.counts().writes,1,'Account change stops subsequent node writes');
const partial=fixture();partial.setMode('partial');assert.equal((await partial.publish()).complete,false,'Readback missing replica is not full success');
const failed=fixture();failed.setMode('write-failure');assert.equal((await failed.publish()).complete,false);
await assert.rejects(()=>loadRelayCatalog({sdk:happy.sdk,config:siteConfig()}),/尚未配置/);
console.log('PASS: real EIP-712 signatures, monotonic pointers, no gas transactions, owner/tamper checks, bounded reads, no drafts, cancellation, replica failures and account-switch guards.');
