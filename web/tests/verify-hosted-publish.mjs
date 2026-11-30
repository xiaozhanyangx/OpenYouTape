import assert from 'node:assert/strict';
import {Interface,Transaction,ZeroAddress,hexlify,sha256} from 'ethers';
import {executeSitePublish,planSitePublish} from '@taperelay/client';
import {hasHostedWallet,publishHosted,refundHosted} from '../apps/admin/hosted-publish.js';
import {confirmedPublishChain} from '../apps/admin/publish-chain.js';
import {enablePublicAccess,inspectPublicAccess} from '../apps/admin/public-access.js';

const abi=new Interface([
 'function fileInfo(address,string) view returns(uint32,string,bytes32,uint40,uint256)',
 'function read(address,string) view returns(bytes)',
 'function fallbackPath(address) view returns(string)',
 'function operatorOf(address) view returns(address)',
 'function operatorUntil(address) view returns(uint40)',
 'function canEdit(address,address) view returns(bool)',
 'function setOperator(address,address,uint256)',
 'function putFile(address,string,string,bytes32,bytes)',
 'function setFallback(address,string)',
]);
const owner='0x'+'12'.repeat(20),container='0x'+'34'.repeat(20),registry='0x'+'56'.repeat(20);
const identity={address:owner,account:'123.2.0.tape',resolved:{container}};
const storage=new Map(),entries=new Map(),receipts=new Map(),stages=[];
globalThis.sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
let operator=ZeroAddress,expires=0n,fallback='',nonce=0,balance=0n,refunded=0n;
let grants=0,funds=0,uploads=0,loseAck=true,pinnedReads=0,delayBlock=true,creditFunding=true;
const accountEquals=(a,b)=>a.toLowerCase()===b.toLowerCase();
const chain={
 async call({to,data,from}){
  assert.equal(to,registry);
  const {name,args}=abi.parseTransaction({data});
  assert.equal(args[0].toLowerCase(),container);
  const argument=args.length>1?args[1]:undefined;
  const file=entries.get(argument);
  const result={
   operatorOf:[operator],operatorUntil:[expires],canEdit:[argument===operator],
   fallbackPath:[fallback],fileInfo:file?[file.size,file.type,file.hash,0,1]:[0,'','0x'+'0'.repeat(64),0,0],read:[file?.data],
  };
  if(name==='setOperator'){
   assert.equal(from,owner,'Grant support is simulated before requesting a transaction');
   return '0x';
  }
  return abi.encodeFunctionResult(name,result[name]);
 },
 async send({to,data,value,onSubmitted}){
  const hash='0x'+String(receipts.size+1).padStart(64,'0');
  onSubmitted(hash);
  receipts.set(hash,{status:1,blockNumber:100});
  if(data){
   const {name,args}=abi.parseTransaction({data});
   assert.equal(to,registry);
   assert.equal(name,'setOperator');
   assert.equal(args[0].toLowerCase(),container);
   assert.equal(args[2],3600n);
   operator=args[1];
   expires=BigInt(Math.floor(Date.now()/1000))+args[2];
   grants++;
  }else{
   assert.ok(accountEquals(to,operator));
   if(creditFunding)balance+=value;
   funds++;
  }
 },
};
const rpc={
 async send(method,[raw]){
  if(method==='eth_chainId')return '0xc4';
  if(method==='eth_gasPrice')return '0x2';
  assert.equal(method,'eth_sendRawTransaction');
  const tx=Transaction.from(raw);
  assert.ok(accountEquals(tx.from,operator));
  assert.equal(tx.chainId,196n);
  assert.equal(tx.nonce,nonce++);
  balance-=tx.gasLimit*tx.gasPrice+tx.value;
  receipts.set(tx.hash,{status:1,blockNumber:nonce});
  if(tx.data==='0x'){
   assert.ok(accountEquals(tx.to,owner),'Unused gas returns to the authenticated holder');
   refunded=tx.value;
  }else{
   assert.ok(accountEquals(tx.to,registry));
   assert.equal(tx.value,0n);
   const {name,args}=abi.parseTransaction(tx);
   assert.equal(args[0].toLowerCase(),container);
   if(name==='putFile'){
    const data=args[4];
    assert.equal(sha256(data),args[3]);
    entries.set(args[1],{size:(data.length-2)/2,type:args[2],hash:args[3],data});
   }else{
    assert.equal(name,'setFallback');
    fallback=args[1];
   }
   uploads++;
   if(loseAck){loseAck=false;throw new Error('Lost acknowledgement after broadcast');}
  }
  return tx.hash;
 },
 getBalance:async()=>balance,
 call:async({to,data,blockTag})=>{
  if(to===registry){
   if(blockTag==='latest'||blockTag===undefined)return chain.call({to,data});
   assert.equal(BigInt(blockTag),BigInt(nonce));
   pinnedReads++;
   if(delayBlock){delayBlock=false;throw new Error('header not found');}
   return chain.call({to,data});
  }
  assert.equal(to,'0x420000000000000000000000000000000000000f');
  return '0x'+'0'.repeat(64);
 },
 getTransactionCount:async()=>nonce,
 estimateGas:async({data,gasPrice})=>{
  assert.equal(gasPrice,undefined,'Gas simulation runs independently of the temporary wallet balance');
  return data?100000n:21000n;
 },
 getTransactionReceipt:async hash=>receipts.get(hash),
 waitForTransaction:async hash=>receipts.get(hash),
};

const files=[{path:'index.html',contentType:'text/html',bytes:new TextEncoder().encode('<h1>Test</h1>')},{path:'style.css',contentType:'text/css',bytes:new TextEncoder().encode('body{color:black}')}];
const makePlan=()=>planSitePublish({chain,registry,container,files,fallback:'index.html'});
const params={identity,chain,files,execute:executeSitePublish,assertActive:()=>{},onStage:(stage)=>stages.push(stage),rpc};
assert.equal(hasHostedWallet(identity),false);
await assert.rejects(async()=>publishHosted({...params,plan:await makePlan()}),/Lost acknowledgement/);
assert.equal(hasHostedWallet(identity),true);
assert.deepEqual(stages,['authorize','fund']);
assert.equal((await makePlan()).txs,2);
const confirmed=await publishHosted({...params,plan:await makePlan()});
assert.equal(grants,1,'Resume reuses the existing temporary permission');
assert.equal(funds,1,'Resume never funds the same batch twice');
assert.equal(uploads,3,'A transaction already included on-chain is not resubmitted');
assert.equal((await makePlan()).txs,0);
assert.ok(pinnedReads>1,'Verification reads confirmed blocks, including after a retry');
assert.equal((await planSitePublish({chain:confirmed,registry,container,files})).txs,0);
assert.equal(entries.get('index.html').data,hexlify(files[0].bytes));
assert.equal(await refundHosted({identity,assertActive:()=>{},rpc}),refunded);
assert.ok(refunded>0n);
assert.equal(balance,0n);

files[0]={...files[0],bytes:new TextEncoder().encode('changed')};
operator='0x'+'78'.repeat(20);
await assert.rejects(async()=>publishHosted({...params,plan:await makePlan()}),/其他有效的网站操作员/);
assert.equal(grants,1);
operator=ZeroAddress;
creditFunding=false;
await assert.rejects(async()=>publishHosted({...params,plan:await makePlan()}),/转账已确认，但临时发布钱包没有收到足够的 OKB/);
assert.equal(uploads,3,'A confirmed transaction without the expected credit cannot trigger contract writes');
let pinnedTag;
const walletChain=confirmedPublishChain({
 send:async()=>({blockNumber:'0x123'}),
 call:async(_tx,tag)=>{pinnedTag=tag;},
});
await walletChain.call({});
assert.equal(pinnedTag,'latest');
await walletChain.send({});
await walletChain.call({});
assert.equal(pinnedTag,'0x123','Wallet mode reads at the receipt block as well');

const publicAbi=new Interface(['function monthlyFee() view returns(uint256)','function bind(string,address,uint256) payable','function paidUntil(bytes32,address) view returns(uint40)']);
const publicName='1405.2.265.tape',publicUntil=Math.floor(Date.now()/1000)+360*86400;
let fee=0n,submissions=0,publicStatus='unpaid',paths=['index.html'];
const publicIdentity={address:owner,account:publicName,resolved:{container}};
const session={
 abort:new AbortController(),
 assert:async()=>publicIdentity,
 kernel:{
  networks:[{chainId:196,binding:registry}],
  resolve:async()=>({status:publicStatus,chainId:196,holder:owner,container,paidUntil:publicStatus==='ok'?BigInt(publicUntil):0n}),
  manifest:async()=>({paths}),
 },
 chain:async()=>({
  call:async(tx,tag)=>{
   assert.equal(tx.to,registry);
   const {name,args}=publicAbi.parseTransaction(tx);
   if(name==='monthlyFee')return publicAbi.encodeFunctionResult(name,[fee]);
   if(name==='bind'){
    assert.deepEqual([...args],[publicName,container,12n]);
    assert.equal(tx.from,owner);
    assert.equal(BigInt(tx.value),12n*fee);
    return '0x';
   }
   assert.equal(tag,'0x456');
   return publicAbi.encodeFunctionResult(name,[publicUntil]);
  },
  send:async tx=>{assert.equal(tx.value,12n*fee);submissions++;publicStatus='ok';return {blockNumber:'0x456'};},
 }),
};
paths=[];
assert.equal((await inspectPublicAccess(session)).status,'unpublished');
paths=['index.html'];
const zeroQuote=await inspectPublicAccess(session);
assert.equal(zeroQuote.feeWei,'0');
fee=2n;
const refreshed=await enablePublicAccess(session,zeroQuote);
assert.equal(refreshed.quoteChanged,true);
assert.equal(submissions,0);
assert.equal((await enablePublicAccess(session,refreshed)).status,'open');
assert.equal((await enablePublicAccess(session,refreshed)).status,'open');
assert.equal(submissions,1,'Already public does not submit another bind');
console.log('PASS: scoped delegated publish, two owner transactions, no duplicate writes on resume, refund, and existing operator protection.');
