import {STARTERS} from '@taperelay/client/src/starter.mjs';
import {selectorOf} from '@taperelay/client/src/core.mjs';
import {encodeCall,decodeResult} from '@taperelay/client/vendor/tapekit-kernel/abi.js';
import {MULTICALL3,encodeAggregate3,decodeAggregate3} from '@taperelay/client/src/multicall.mjs';
import {circuitName} from '@taperelay/client/src/circuit.mjs';
import {abortable} from '../shared/abortable.js';

// Read present ownership on the official processor; transfer age does not matter.
// All reads use one quorum-pinned block. Every candidate is resolved again by the controller.
export async function findCurrentCircuits(kernel,owner,{signal,onProgress=()=>{},maxIds=5000}={}){
 const starter=STARTERS[196],net=kernel.networks.find(net=>net.chainId===196),rpc=kernel.rpc.forChain(196);
 const wait=value=>abortable(value,signal);signal?.throwIfAborted();
 const pin=await wait(rpc.pinBlock());
 const call=(to,signature,types=[],values=[])=>({method:'eth_call',params:[{to,data:encodeCall(selectorOf(signature),types,values)},pin]});
 const read=async requests=>{signal?.throwIfAborted();return wait(rpc.many(requests));};
 const [cpu]=await read([call(net.factory,'cpuAt(uint256)',['uint256'],[BigInt(starter.cpuIndex)])]);
 if(!cpu?.ok||decodeResult(['address'],cpu.value)[0].toLowerCase()!==starter.cpu.toLowerCase())throw new Error('官方处理器地址核验失败');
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
  results.forEach((result,index)=>{if(result.ok&&decodeResult(['address'],result.data)[0].toLowerCase()===owner.toLowerCase())found.push({name:circuitName({chainId:196,processor:starter.cpuIndex,id:ids[index]})});});
  checked+=size;onProgress({checked,found:found.length});
  if(BigInt(found.length)===wanted)return {circuits:found,complete:true,checked};
  high-=BigInt(size);
 }
 return {circuits:found,complete:BigInt(found.length)===wanted,checked};
}
