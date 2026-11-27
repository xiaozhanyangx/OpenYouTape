import {selectorOf} from '@taperelay/client/src/core.mjs';
import {encodeCall,decodeResult} from '@taperelay/client/vendor/tapekit-kernel/abi.js';
import {MULTICALL3,encodeAggregate3,decodeAggregate3} from '@taperelay/client/src/multicall.mjs';
import {createRpc} from '@taperelay/client/vendor/tapekit-kernel/rpc.js';
import {circuitName} from '@taperelay/client/src/circuit.mjs';
import {abortable} from '../shared/abortable.js';

const RETRIES=3,BACKOFF_MS=800;
const BATCH=200;

// Read present ownership across the registry; transfer age does not matter.
// 先按法定人数读；某些公共节点不可达（例如只剩 OKX）时，改逐家单节点读。
// 单节点结果只作候选：控制台随后仍逐个读链核对持有人，才允许进入工作台。
export async function findCurrentCircuits(kernel,owner,{signal,onProgress=()=>{},maxIds=5000,maxProcessors=4096}={}){
 const net=kernel.networks.find(net=>net.chainId===196),rpc=kernel.rpc.forChain(196);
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
 const number=result=>result?.ok&&/^0x[0-9a-f]{64}$/i.test(result.data)?BigInt(result.data):null;
 const aggregate=async calls=>{
  const results=[];
  for(let offset=0;offset<calls.length;offset+=BATCH*3){
   const parts=[];
   for(let cursor=offset;cursor<Math.min(calls.length,offset+BATCH*3);cursor+=BATCH)parts.push(calls.slice(cursor,cursor+BATCH));
   const replies=await read(parts.map(items=>({method:'eth_call',params:[{to:MULTICALL3,data:encodeAggregate3(items.map(item=>item.params[0]))},pin]})));
   replies.forEach((reply,index)=>results.push(...decodeAggregate3(reply.value,parts[index].length)));
  }
  return results;
 };
 const [countResult]=await read([call(net.factory,'cpuCount()')]);
 const count=number({ok:countResult.ok,data:countResult.value});
 if(count===null)throw new Error('无法读取 X Layer 处理器数量');
 const scope=Number(count>BigInt(maxProcessors)?BigInt(maxProcessors):count);
 const registry=await aggregate(Array.from({length:scope},(_,index)=>call(net.factory,'cpuAt(uint256)',['uint256'],[BigInt(index)])));
 let complete=BigInt(scope)===count;
 const processors=[];
 for(const [index,result] of registry.entries()){
  const cpu=result.ok?address(result.data):'';
  if(cpu&&!/^0x0{40}$/.test(cpu))processors.push({cpu,index});
  else complete=false;
 }
 const balances=await aggregate(processors.map(({cpu})=>call(cpu,'balanceOf(address)',['address'],[owner])));
 const holdings=[];
 for(const [index,result] of balances.entries()){
  const balance=number(result);
  if(balance===null)complete=false;
  else if(balance>0n)holdings.push({...processors[index],balance});
 }
 const counters=await aggregate(holdings.map(({cpu})=>call(cpu,'nextId()')));
 const found=[];
 let checked=0;
 for(const [position,{cpu,index,balance}] of holdings.entries()){
  const ids=new Set();
  const last=number(counters[position]);
  try{
   if(last===null){
    // Some processors optionally implement ERC-721 owner enumeration.
    const limit=Number(balance>BigInt(maxIds)?BigInt(maxIds):balance);
    const replies=await aggregate(Array.from({length:limit},(_,i)=>call(cpu,'tokenOfOwnerByIndex(address,uint256)',['address','uint256'],[owner,BigInt(i)])));
    for(const reply of replies){const id=number(reply);if(id!==null)ids.add(id);}
    checked+=limit;
   }else{
    let high=last;
    for(let scanned=0;high>=1n&&scanned<maxIds&&BigInt(ids.size)<balance;){
     signal?.throwIfAborted();
     const size=Math.min(Number(high<BigInt(BATCH)?high:BigInt(BATCH)),maxIds-scanned);
     const range=Array.from({length:size},(_,offset)=>high-BigInt(offset));
     const replies=await aggregate(range.map(id=>call(cpu,'ownerOf(uint256)',['uint256'],[id])));
     replies.forEach((reply,offset)=>{if(reply.ok&&address(reply.data)===owner.toLowerCase())ids.add(range[offset]);});
     scanned+=size;checked+=size;high-=BigInt(size);
     onProgress({checked,found:found.length+ids.size});
    }
   }
  }catch{signal?.throwIfAborted();}
  for(const id of ids)found.push({name:circuitName({chainId:196,processor:index,id})});
  if(BigInt(ids.size)!==balance)complete=false;
 }
 return {circuits:found,complete,checked};
}
