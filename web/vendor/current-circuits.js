import {STARTERS} from '@taperelay/client/src/starter.mjs';
import {selectorOf} from '@taperelay/client/src/core.mjs';
import {encodeCall,decodeResult} from '@taperelay/client/vendor/tapekit-kernel/abi.js';
import {MULTICALL3,encodeAggregate3,decodeAggregate3} from '@taperelay/client/src/multicall.mjs';
import {createRpc} from '@taperelay/client/vendor/tapekit-kernel/rpc.js';
import {circuitName} from '@taperelay/client/src/circuit.mjs';
import {abortable} from '../shared/abortable.js';

const RETRIES=3,BACKOFF_MS=800;

// Read present ownership on the official processor; transfer age does not matter.
// 先按法定人数读；某些公共节点不可达（例如只剩 OKX）时，改逐家单节点读。
// 单节点结果只作候选：控制台随后仍逐个读链核对持有人，才允许进入工作台。
export async function findCurrentCircuits(kernel,owner,{signal,onProgress=()=>{},maxIds=5000}={}){
 const starter=STARTERS[196],net=kernel.networks.find(net=>net.chainId===196),rpc=kernel.rpc.forChain(196);
 const wait=value=>abortable(value,signal);signal?.throwIfAborted();
 // 每个运营方挑一个节点：同一运营方的多个域名只算一个退路
 const singles=[],operators=new Set();
 for(const url of rpc.urls??[]){
  const operator=rpc.operatorOf?.(url)??url;
  if(operators.has(operator))continue;
  operators.add(operator);
  try{singles.push(createRpc({urls:[url],quorum:1}));}catch{signal?.throwIfAborted();}
 }
 let quorumUp=true;                                                    // 法定人数读不成一次后，本次查询不再重试
 const many=async requests=>{
  signal?.throwIfAborted();
  if(quorumUp){
   for(let attempt=0;attempt<RETRIES;attempt++){
    try{const results=await wait(rpc.many(requests));if(results.every(result=>result?.ok))return results;}catch{signal?.throwIfAborted();}
    if(attempt<RETRIES-1)await wait(new Promise(done=>setTimeout(done,BACKOFF_MS*2**attempt)));
   }
   quorumUp=false;
  }
  for(const node of singles){
   signal?.throwIfAborted();
   try{const results=await wait(node.many(requests));if(results.every(result=>result?.ok))return results;}catch{signal?.throwIfAborted();}
  }
  return null;
 };
 // 钉块：法定人数读不到就用单家节点里最低的最新块；候选都会再核验，单家高度只作线索
 let pin;
 try{pin=await wait(rpc.pinBlock());}catch{
  signal?.throwIfAborted();quorumUp=false;
  const heads=[];
  for(const node of singles){
   try{const [head]=await wait(node.many([{method:'eth_blockNumber',params:[]}]));if(head?.ok&&/^0x[0-9a-f]+$/i.test(head.value))heads.push(BigInt(head.value));}catch{signal?.throwIfAborted();}
  }
  if(!heads.length)throw new Error('无法读取 X Layer 区块高度，请检查网络后重试');
  pin='0x'+(heads.reduce((a,b)=>a<b?a:b)-2n).toString(16);
 }
 const call=(to,signature,types=[],values=[])=>({method:'eth_call',params:[{to,data:encodeCall(selectorOf(signature),types,values)},pin]});
 const read=async requests=>{const results=await many(requests);if(!results)throw new Error('无法读取当前持有电路，请检查网络后重试');return results;};
 const address=value=>{try{return decodeResult(['address'],value)[0].toLowerCase();}catch{return '';}};
 const [cpu]=await read([call(net.factory,'cpuAt(uint256)',['uint256'],[BigInt(starter.cpuIndex)])]);
 if(address(cpu?.value)!==starter.cpu.toLowerCase())throw new Error('官方处理器地址核验失败');
 const [balance,counter]=await read([call(starter.cpu,'balanceOf(address)',['address'],[owner]),call(starter.cpu,'nextId()')]);
 if(!balance?.ok||!counter?.ok)throw new Error('无法读取当前持有电路');
 const wanted=BigInt(balance.value),last=BigInt(counter.value),found=[];
 if(wanted===0n)return {circuits:[],complete:true,checked:0};
 let checked=0;
 for(let high=last;high>=1n&&checked<maxIds;){
  signal?.throwIfAborted();
  const count=Number(high<200n?high:200n),size=Math.min(count,maxIds-checked);
  const ids=Array.from({length:size},(_,index)=>high-BigInt(index));
  const calls=ids.map(id=>({to:starter.cpu,data:encodeCall(selectorOf('ownerOf(uint256)'),['uint256'],[id])}));
  const [reply]=await read([{method:'eth_call',params:[{to:MULTICALL3,data:encodeAggregate3(calls)},pin]}]);
  if(!reply?.ok)throw new Error('批量核验持有人失败');
  const results=decodeAggregate3(reply.value,size);
  results.forEach((result,index)=>{if(result.ok&&address(result.data)===owner.toLowerCase())found.push({name:circuitName({chainId:196,processor:starter.cpuIndex,id:ids[index]})});});
  checked+=size;onProgress({checked,found:found.length});
  if(BigInt(found.length)===wanted)return {circuits:found,complete:true,checked};
  high-=BigInt(size);
 }
 return {circuits:found,complete:BigInt(found.length)===wanted,checked};
}
