import {FetchRequest,Interface,JsonRpcProvider,Transaction,Wallet,ZeroAddress,formatEther,hexlify,keccak256,sha256} from 'ethers';
import {confirmedPublishChain} from './publish-chain.js';

const CHAIN=196,TTL=3600,CHUNK=24000;
const registryAbi=new Interface([
 'function operatorOf(address container) view returns (address)',
 'function operatorUntil(address container) view returns (uint40)',
 'function canEdit(address container,address editor) view returns (bool)',
 'function setOperator(address container,address op,uint256 ttl)',
 'function putFile(address container,string path,string contentType,bytes32 hash,bytes data)',
 'function appendChunk(address container,string path,uint256 index,bytes data)',
 'function setFallback(address container,string path)',
]);
const feeOracle='0x420000000000000000000000000000000000000f';
const feeAbi=new Interface([
 'function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)',
 'function getOperatorFee(uint256 gasUsed) view returns (uint256)',
]);
let publicRpc;
function rpcClient(){
 if(!publicRpc){
  const request=new FetchRequest('https://rpc.xlayer.tech');
  request.timeout=12000;
  publicRpc=new JsonRpcProvider(request,CHAIN,{batchMaxCount:1,cacheTimeout:-1,pollingInterval:1500,staticNetwork:true});
 }
 return publicRpc;
}
const same=(a,b)=>a?.toLowerCase()===b?.toLowerCase();
const addressPattern=/^0x[0-9a-f]{40}$/i;
const hashPattern=/^0x[0-9a-f]{64}$/i;
const storageKey=identity=>'oyt-hosted:'+identity.address.toLowerCase()+':'+identity.account;

export function hasHostedWallet(identity){
 if(!identity)return false;
 try{return !!sessionStorage.getItem(storageKey(identity));}catch{return false;}
}

function openJob(identity,registry){
 const key=storageKey(identity);
 const container=identity.resolved.container;
 if(!addressPattern.test(container)||!addressPattern.test(identity.address))throw new Error('托管发布需要有效的容器和持有人地址');
 const raw=sessionStorage.getItem(key);
 const job=raw?JSON.parse(raw):{privateKey:Wallet.createRandom().privateKey,registry,container};
 if(!addressPattern.test(job.registry)||!same(container,job.container)||(registry&&!same(registry,job.registry))||!hashPattern.test(job.privateKey)){
  throw new Error('已保存的托管任务与当前容器或网站仓库不一致');
 }
 const save=()=>sessionStorage.setItem(key,JSON.stringify(job));
 save();
 return {job,wallet:new Wallet(job.privateKey),save};
}

function approvedCalls(plan,files){
 const contents=new Map(files.map(file=>[file.path,file]));
 const approved=new Map();
 for(const item of plan.files){
  const file=contents.get(item.path);
  if(!file||sha256(file.bytes)!=='0x'+item.sha256||file.contentType!==item.contentType){
   throw new Error('待发布文件与计划不一致，请重新生成计划');
  }
  for(let index=item.chunks-item.txs;index<item.chunks;index++){
   const bytes=file.bytes.subarray(index*CHUNK,(index+1)*CHUNK);
   const data=index
    ?registryAbi.encodeFunctionData('appendChunk',[plan.container,item.path,index,hexlify(bytes)])
    :registryAbi.encodeFunctionData('putFile',[plan.container,item.path,item.contentType,'0x'+item.sha256,hexlify(bytes)]);
   // Replacing a file can also clear the storage slots for its previous chunks.
   const clearing=index===0&&item.reason==='changed'?2100000n:0n;
   approved.set(data,400000n+260n*BigInt(bytes.length)+clearing);
  }
 }
 if(plan.fallback.txs)approved.set(registryAbi.encodeFunctionData('setFallback',[plan.container,plan.fallback.want]),200000n);
 if(approved.size!==plan.txs)throw new Error('托管交易与发布计划不一致');
 return approved;
}

async function ownerRead(chain,registry,method,args){
 const data=registryAbi.encodeFunctionData(method,args);
 return registryAbi.decodeFunctionResult(method,await chain.call({to:registry,data}))[0];
}

async function waitForReceipt(rpc,hash){
 const receipt=await rpc.waitForTransaction(hash,1,120000);
 if(!receipt)throw new Error('交易确认超时，请检查链上状态后重试');
 return receipt;
}

async function settleOwnerTransaction(rpc,{job,save}){
 if(!job.ownerHash)return;
 if(!hashPattern.test(job.ownerHash))throw new Error('主钱包交易记录无法读取');
 const receipt=await waitForReceipt(rpc,job.ownerHash);
 delete job.ownerHash;
 save();
 if(Number(receipt.status)!==1)throw new Error('主钱包交易执行失败，请重新生成发布计划');
 return receipt;
}

async function settlePending(rpc,context,identity,assertActive,canResend){
 const {job,wallet,save}=context;
 await settleOwnerTransaction(rpc,context);
 if(!job.raw)return;
 const tx=Transaction.from(job.raw);
 const method=registryAbi.getFunction(tx.data.slice(0,10));
 const refund=tx.data==='0x'&&same(tx.to,identity.address);
 const write=same(tx.to,job.registry)&&tx.value===0n&&['putFile','appendChunk','setFallback'].includes(method?.name)&&
  same(registryAbi.decodeFunctionData(method,tx.data)[0],job.container);
 if(!same(tx.from,wallet.address)||tx.chainId!==BigInt(CHAIN)||!(refund||write))throw new Error('托管交易记录与当前容器不一致');
 let receipt=await rpc.getTransactionReceipt(tx.hash);
 if(!receipt&&canResend({refund,data:tx.data})){
  // A transport timeout can occur after broadcast. Resend the exact same signed transaction.
  assertActive();
  try{await rpc.send('eth_sendRawTransaction',[job.raw]);}catch{}
 }
 receipt??=await waitForReceipt(rpc,tx.hash);
 delete job.raw;
 save();
 if(Number(receipt.status)!==1)throw new Error('托管交易执行失败，请重新生成发布计划');
}

async function sendTemporary(rpc,context,transaction,assertActive){
 const {job,wallet,save}=context;
 const nonce=await rpc.getTransactionCount(wallet.address,'pending');
 assertActive();
 const raw=await wallet.signTransaction({...transaction,type:0,chainId:CHAIN,nonce});
 assertActive();
 job.raw=raw;
 save();
 const hash=keccak256(job.raw);
 await rpc.send('eth_sendRawTransaction',[job.raw]);
 const receipt=await waitForReceipt(rpc,hash);
 delete job.raw;
 save();
 if(Number(receipt.status)!==1)throw new Error('托管交易执行失败，请重新生成发布计划');
 return receipt;
}

async function quoteGas(rpc){
 if(Number(await rpc.send('eth_chainId',[]))!==CHAIN)throw new Error('托管发布只支持 X Layer 主网');
 const price=BigInt(await rpc.send('eth_gasPrice',[]));
 if(price<=0n)throw new Error('暂时无法获取有效的 X Layer gas 报价');
 return price;
}

async function rollupFees(rpc,bytes,gas){
 const fee=async(method,value)=>{
  const data=feeAbi.encodeFunctionData(method,[value]);
  const result=await rpc.call({to:feeOracle,data});
  return feeAbi.decodeFunctionResult(method,result)[0];
 };
 const [l1,operator]=await Promise.all([fee('getL1FeeUpperBound',bytes),fee('getOperatorFee',gas)]);
 return (l1+operator)*125n/100n;
}

async function refundBalance(rpc,context,identity,assertActive,gasPrice){
 const {wallet}=context;
 const balance=await rpc.getBalance(wallet.address);
 if(balance<=gasPrice*21000n)return 0n;
 const gasLimit=await rpc.estimateGas({from:wallet.address,to:identity.address});
 const value=balance-gasPrice*gasLimit-await rollupFees(rpc,256,gasLimit);
 if(value<=0n)return 0n;
 await sendTemporary(rpc,context,{to:identity.address,value,gasPrice,gasLimit},assertActive);
 return value;
}

export async function refundHosted({identity,assertActive,rpc=rpcClient()}){
 if(!hasHostedWallet(identity))return 0n;
 const gasPrice=await quoteGas(rpc);
 const context=openJob(identity);
 await settlePending(rpc,context,identity,assertActive,tx=>tx.refund);
 return refundBalance(rpc,context,identity,assertActive,gasPrice);
}

export async function publishHosted({identity,chain,plan,files,execute,assertActive,onStage,onStep,rpc=rpcClient()}){
 const approved=approvedCalls(plan,files);
 if(!approved.size)throw new Error('当前发布计划没有待托管的交易');
 if(!same(identity.resolved.container,plan.container))throw new Error('发布计划不属于当前容器');
 const gasPrice=await quoteGas(rpc);
 let totalGas=42000n,maxGas=21000n,maxSize=256;
 for(const [data,gas] of approved){
  totalGas+=gas;
  if(gas>maxGas)maxGas=gas;
  maxSize=Math.max(maxSize,(data.length-2)/2+256);
 }
 const budget=totalGas*gasPrice+(await rollupFees(rpc,maxSize,maxGas))*BigInt(approved.size+1);
 const context=openJob(identity,plan.registry);
 const {job,wallet,save}=context;
 await settlePending(rpc,context,identity,assertActive,tx=>!tx.refund&&approved.has(tx.data));
 const [operator,expires,canEdit]=await Promise.all([
  ownerRead(chain,plan.registry,'operatorOf',[plan.container]),
  ownerRead(chain,plan.registry,'operatorUntil',[plan.container]),
  ownerRead(chain,plan.registry,'canEdit',[plan.container,wallet.address]),
 ]);
 const seconds=Number(expires)-Date.now()/1000;
 if(!same(operator,wallet.address)&&!same(operator,ZeroAddress)&&seconds>0){
  throw new Error('当前容器已有其他有效的网站操作员。可使用逐笔确认，或等现有授权到期后再托管发布');
 }
 async function ownerSend(tx){
  assertActive();
  await chain.send({...tx,onSubmitted:hash=>{job.ownerHash=hash;save();}});
  return settleOwnerTransaction(rpc,context);
 }
 if(!canEdit||seconds<120){
  onStage('authorize');
  const to=plan.registry,data=registryAbi.encodeFunctionData('setOperator',[plan.container,wallet.address,TTL]);
  await chain.call({to,data,from:identity.address});
  await ownerSend({to,data});
 }
 const balance=await rpc.getBalance(wallet.address);
 if(balance<budget){
  const value=budget-balance;
  onStage('fund',formatEther(value));
  const receipt=await ownerSend({to:wallet.address,value});
  if(await rpc.getBalance(wallet.address,receipt.blockNumber)<budget){
   throw new Error('转账已确认，但临时发布钱包没有收到足够的 OKB。请在主钱包核对这笔转账的收款地址和金额。');
  }
 }
 const publishingChain=confirmedPublishChain({
  call:(tx,blockTag)=>rpc.call({...tx,blockTag}),
  async send({to,data}){
   assertActive();
   if(!same(to,plan.registry)||!approved.has(data))throw new Error('链上文件状态已经变化，请重新生成发布计划');
   const estimate=await rpc.estimateGas({from:wallet.address,to,data});
   const gasLimit=estimate*115n/100n;
   if(gasLimit>approved.get(data))throw new Error('本次写入的 gas 超过托管预算，请重新生成发布计划');
   if(await rpc.getBalance(wallet.address)<gasLimit*gasPrice){
    throw new Error('临时发布钱包的 OKB 余额不足。重新生成计划并确认托管转入 OKB 后，可继续发布。');
   }
   const receipt=await sendTemporary(rpc,context,{to,data,gasPrice,gasLimit},assertActive);
   approved.delete(data);
   return receipt;
  },
 },{assertActive});
 await execute({chain:publishingChain,plan,files,onStep});
 return publishingChain;
}
