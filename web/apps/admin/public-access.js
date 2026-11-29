import {Interface,formatEther,keccak256,toUtf8Bytes,toQuantity} from 'ethers';
import {confirmedPublishChain} from './publish-chain.js';

export const PUBLIC_ACCESS_MONTHS=12;
const abi=new Interface([
 'function monthlyFee() view returns(uint256)',
 'function bind(string name,address container,uint256 months) payable',
 'function paidUntil(bytes32 nameHash,address container) view returns(uint40)',
]);
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const expiry=value=>new Intl.DateTimeFormat('zh-CN',{dateStyle:'long'}).format(Number(value)*1000);

async function readAccess(session){
 const identity=await session.assert();
 const {account:name,address:holder}=identity;
 const resolved=await session.kernel.resolve(name,{chainId:196});
 if(!/^\d+\.2\.\d+\.tape$/.test(name)||Number(resolved.chainId)!==196||
    !same(resolved.container,identity.resolved.container)||!same(resolved.holder,holder)){
  throw new Error('当前电路或持有人已变化，请重新登录');
 }
 if(resolved.status==='ok'&&resolved.paidUntil>0n)return {view:{status:'open',until:expiry(resolved.paidUntil)}};
 if(resolved.status!=='unpaid')throw new Error('无法确认公开访问状态，请检查电路后重试');
 const {paths}=await session.kernel.manifest(resolved);
 if(!paths.includes('index.html'))return {view:{status:'unpublished'}};
 const binding=session.kernel.networks.find(net=>net.chainId===196)?.binding;
 if(!/^0x[0-9a-f]{40}$/i.test(binding??''))throw new Error('当前网络未配置公开访问合约');
 const chain=await session.chain();
 const result=await chain.call({to:binding,data:abi.encodeFunctionData('monthlyFee')});
 const value=abi.decodeFunctionResult('monthlyFee',result)[0]*BigInt(PUBLIC_ACCESS_MONTHS);
 const estimate=Math.floor(Date.now()/1000)+PUBLIC_ACCESS_MONTHS*30*86400;
 return {chain,binding,holder,name,container:resolved.container,value,view:{
  status:'unpaid',name,fee:value===0n?'0 OKB（另付 gas）':formatEther(value)+' OKB（另付 gas）',
  feeWei:String(value),estimatedUntil:expiry(estimate),
 }};
}

export async function inspectPublicAccess(session){
 return (await readAccess(session)).view;
}

export async function enablePublicAccess(session,previous){
 const access=await readAccess(session);
 if(access.view.status==='open')return access.view;
 if(access.view.status!=='unpaid')throw new Error('请先完成链上网站发布');
 if(previous?.status!=='unpaid'||previous.name!==access.name||previous.feeWei!==access.view.feeWei){
  return {...access.view,quoteChanged:true};
 }
 const {chain,binding:nameBinding,name,container,holder,value}=access;
 const data=abi.encodeFunctionData('bind',[name,container,PUBLIC_ACCESS_MONTHS]);
 await chain.call({to:nameBinding,from:holder,data,value:toQuantity(value)});
 const confirmed=confirmedPublishChain(chain,{assertActive:()=>session.abort.signal.throwIfAborted()});
 await confirmed.send({to:nameBinding,data,value});
 const result=await confirmed.call({to:nameBinding,data:abi.encodeFunctionData('paidUntil',[keccak256(toUtf8Bytes(name)),container])});
 const until=abi.decodeFunctionResult('paidUntil',result)[0];
 if(until<=BigInt(Math.floor(Date.now()/1000)))throw new Error('交易已确认，暂未核对到有效期。请先检查公开访问状态');
 return {status:'open',until:expiry(until)};
}
