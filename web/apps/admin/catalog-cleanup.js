import {catalogPointerReader,requirePointer,CATALOG_POINTER,MAX_CATALOG_BYTES} from '../../shared/catalog-relay.js';
import {abortable} from '../../shared/abortable.js';
import {decodeFileKey,localFileKey} from '../../shared/file-keys.js';
import {createRelayObjectClient} from '../../shared/relay-read.js';
import {deviceKeyPair} from './private-keys.js';

const hashPattern=/^[a-f0-9]{64}$/;
const key=account=>'oyt-retired-catalogs:'+account;
const manifestLimit=65536;
const decode=new TextDecoder();

export function retiredCatalogs(account){
 try{
  const items=JSON.parse(localStorage.getItem(key(account))||'[]');
  return Array.isArray(items)?items.filter(hash=>typeof hash==='string'&&hashPattern.test(hash)):[];
 }catch{return [];}
}

export function recordRetiredCatalog(account,previous,active){
 const pending=new Set(retiredCatalogs(account));
 const changed=pending.delete(active);
 if(!changed&&!previous)return;
 if(previous)pending.add(previous);
 localStorage.setItem(key(account),JSON.stringify([...pending]));
}

async function ownedSmallObjects(client,server,auth,signal,owned){
 const found=[];
 for(let cursor,pages=0;;pages++){
  if(pages>=100)throw new Error('节点文件较多，无法完整核对版本引用');
  signal.throwIfAborted();
  const {items,next}=await abortable(client.list(server,auth,{cursor,limit:1000}),signal);
  if(!Array.isArray(items))throw new Error('无法核对节点的文件清单');
  for(const item of items){
   const size=Number(item?.size);
   if(!hashPattern.test(item?.sha256)||!Number.isSafeInteger(size)||size<1)throw new Error('节点返回了无法核对的文件记录');
   if(size<=manifestLimit)found.push(item.sha256);
   owned?.add(item.sha256);
  }
  if(!next)return found;
  if(next===cursor)throw new Error('节点文件清单分页异常');
  cursor=next;
 }
}

async function protectEncryptedFile(sdk,client,servers,hash,bytes,deviceKeys,protect){
 try{
  protect(await sdk.fileObjects(client,servers,'envelope',hash,deviceKeys?[deviceKeys]:[]));
  return;
 }catch(error){
  if(error.code!=='no-slot')throw error;
  const savedKey=localFileKey({envelope:hash});
  if(!savedKey)throw error;
  const fileKey=decodeFileKey(savedKey);
  try{
   const {manifest}=sdk.openEnvelopeWithKey(bytes,fileKey);
   const {n,levels,lower}=sdk.layoutOf(manifest.size,manifest.chunkSize);
   const readIndex=async (index,level,position,entries)=>{
    const raw=await sdk.readObject(client,servers,index);
    const hashes=sdk.openIndex(raw,level,position,entries,fileKey);
    return Array.from({length:entries},(_,i)=>sdk.hex(hashes.subarray(i*32,i*32+32)));
   };
   const top=await readIndex(manifest.index,0,0,levels===1?n:lower);
   protect([hash,manifest.index]);
   protect(top);
   if(levels===2){
    for(const [position,index] of top.entries()){
     protect(await readIndex(index,1,position,Math.min(sdk.FANOUT,n-position*sdk.FANOUT)));
    }
   }
  }finally{fileKey.fill(0);}
 }
}

function incompleteReferenceCheck(hash,error){
 const object=hash.slice(0,12)+'…';
 const detail=['no-slot','commitment-mismatch'].includes(error?.code)
  ? `旧加密文件 ${object} 缺少可用密钥。请在保存过该文件密钥的原浏览器重试。`
  : `核对对象 ${object} 失败${error?.server?'（'+error.server+'）':''}：${error?.code||error?.message||'未知错误'}。`;
 return new Error('无法完整核对其他文件是否共用旧版对象，旧版仍保留。'+detail,{cause:error});
}

async function protectSharedObjects({sdk,reader,allServers,candidates,account,signal,protect,allowUnknown=false}){
 const unknown=[];
 const magic=new TextEncoder().encode(sdk.C.envelopeMagic);
 let deviceKeys;
 try{deviceKeys=deviceKeyPair(sdk,account);}catch{/* Individual file keys can still be used. */}
 try{
  const batch=[...candidates];
  for(let offset=0;offset<batch.length;offset+=6){
   signal.throwIfAborted();
   const hashes=batch.slice(offset,offset+6);
   const results=await Promise.allSettled(hashes.map(async hash=>{
    const bytes=await sdk.readObject(reader,allServers,hash,{maxBytes:manifestLimit});
    const {manifest:file}=sdk.checkManifest(decode.decode(bytes));
    if(file?.type==='public')protect(await sdk.fileObjects(reader,allServers,'manifest',hash));
    else if(magic.every((byte,index)=>bytes[index]===byte))await protectEncryptedFile(sdk,reader,allServers,hash,bytes,deviceKeys,protect);
   }));
   signal.throwIfAborted();
   for(const [index,result] of results.entries()){
    if(result.status!=='rejected')continue;
    const {reason}=result;
    // 缺少密钥的旧加密文件无法枚举对象；由调用方决定是否跳过
    if(allowUnknown&&['no-slot','commitment-mismatch'].includes(reason?.code))unknown.push({hash:hashes[index],error:reason});
    else throw incompleteReferenceCheck(hashes[index],reason);
   }
  }
 }finally{deviceKeys?.secretKey.fill(0);}
 return unknown;
}

export async function releaseRetiredCatalog({sdk,controller,manifest,confirm,confirmUnverified,onProgress}){
 if(!hashPattern.test(manifest))throw new Error('旧版片库编号无效');
 const {account,address,servers,resolved}=await controller.assert();
 const signal=controller.abort.signal;
 const discovery=await abortable(sdk.readDiscovery(controller.kernel,resolved,account),signal);
 if(discovery.status!=='ok'||JSON.stringify(discovery.primaryNames)!==JSON.stringify(servers))throw new Error('节点配置已变化，请重新登录');
 const readPointer=catalogPointerReader(sdk,discovery);
 let current;
 async function verifyCurrent(){
  signal.throwIfAborted();
  await controller.assert();
  const state=await abortable(readPointer({account,name:CATALOG_POINTER,holder:address}),signal);
  const pointer=requirePointer(state);
  if(state.errors?.length||state.rejected?.length||state.behind?.length)throw new Error('请先让所有节点同步到新版片库，再释放旧版');
  if(pointer.target==='0x'+manifest)throw new Error('此版本目前仍在使用');
  if(current&&(pointer.target!==current.target||pointer.version!==current.version))throw new Error('线上片库在核对期间发生变化，请重新检查');
  current=pointer;
 }
 await verifyCurrent();
 const auth=sdk.sessionAuth(controller.session),client=sdk.createStoreClient({timeoutMs:10000});
 const {servers:copies}=await abortable(sdk.createTapeStore({account,servers,auth,client}).check(current.target.slice(2)),signal);
 if(!servers.every(server=>copies[server]?.ok&&copies[server].missing===0))throw new Error('新版片库副本未齐全，旧版仍保留');
 const allServers=discovery.serverNames;
 const reader=createRelayObjectClient(sdk,{signal});
 const old=await sdk.readObject(reader,allServers,manifest,{maxBytes:sdk.MAX_MANIFEST});
 const {manifest:oldFile}=sdk.checkManifest(decode.decode(old));
 if(oldFile?.type!=='public'||oldFile.name!=='catalog.json'||oldFile.contentType!=='application/json'||oldFile.size>MAX_CATALOG_BYTES)throw new Error('此文件无法确认为旧版片库');
 const data=JSON.parse(decode.decode(await sdk.readFile(reader,allServers,oldFile)));
 if(data?.version!==1||!Array.isArray(data.films))throw new Error('此文件无法确认为旧版片库');
 const objects=new Set(await sdk.fileObjects(reader,allServers,'manifest',manifest));
 const protect=refs=>{for(const hash of refs)objects.delete(hash);};

 onProgress('正在核对节点文件，保留其他资源使用的对象…');
 const listings=await Promise.all(servers.map(server=>ownedSmallObjects(client,server,auth,signal)));
 const inventory=new Set(listings.flat()),candidates=new Set(inventory);
 candidates.delete(manifest);
 candidates.add(current.target.slice(2));
 const unknown=await protectSharedObjects({sdk,reader,allServers,candidates,account,signal,protect,allowUnknown:true});
 if(!objects.size)return {released:[],failed:[],kept:true};
 if(unknown.length){
  if(!confirmUnverified)throw incompleteReferenceCheck(unknown[0].hash,unknown[0].error);
  onProgress(`有 ${unknown.length} 个旧加密文件缺少可用密钥，等待确认…`);
  if(!await confirmUnverified({files:unknown}))return null;
 }
 await verifyCurrent();
 if(!await confirm({objects:objects.size,servers:servers.length}))return null;

 const signer=sdk.eip1193Wallet(controller.provider,address);
 const released=[],failed=[];
 for(const server of servers){
  try{
   await verifyCurrent();
   const wallet=sdk.walletAuth({...signer,async signTypedData(payload){
    const signature=await signer.signTypedData(payload);
    const live=await ownedSmallObjects(client,server,auth,signal);
    if(live.some(hash=>!inventory.has(hash)))throw new Error('节点文件在核对期间发生变化');
    await verifyCurrent();
    return signature;
   }},account);
   onProgress('请在钱包确认释放旧片库 · '+server);
   await client.release(server,wallet,[...objects]);
   released.push(server);
  }catch(error){
   if(signal.aborted||error.code===4001){failed.push(...servers.slice(released.length+failed.length));break;}
   failed.push(server);
  }
 }
 return {released,failed,kept:!objects.has(manifest)};
}

export async function releaseFilmAssets({sdk,controller,filmId,refs,retainedRefs,discovery,verify,onReady,onProgress}){
 const {account,address,servers}=await controller.assert();
 const signal=controller.abort.signal;
 const auth=sdk.sessionAuth(controller.session);
 const client=sdk.createStoreClient({timeoutMs:10000,fetch:(url,options)=>fetch(url,{...options,signal:options.signal?AbortSignal.any([signal,options.signal]):signal})});
 const allServers=discovery.serverNames;
 const root=ref=>ref.manifest??ref.envelope;
 const hosts=new Set(allServers.map(server=>server.split(':')[0]));
 if(refs.some(ref=>ref.servers.some(server=>!hosts.has(server.split(':')[0]))))throw new Error('影片引用了已移出配置的节点，请先恢复节点配置再删除。');
 const retained=new Set(retainedRefs.map(root));
 const cacheKey='oyt-delete-film:'+account+':'+filmId;
 let cached={};
 try{cached=JSON.parse(localStorage.getItem(cacheKey)||'{}');}catch{/* Rebuild object lists. */}
 const targets=new Map(refs.map(ref=>[root(ref),ref]));
 for(const [hash,value] of Object.entries(cached??{})){
  if(hashPattern.test(hash)&&value?.ref?.account===account&&root(value.ref)===hash)targets.set(hash,value.ref);
 }
 for(const hash of retained)targets.delete(hash);
 if(!targets.size){await onReady();localStorage.removeItem(cacheKey);return {released:0,kept:refs.length>0};}
 onProgress('正在核对 TapeRelay 文件和共用对象…');
 const listings=await Promise.all(servers.map(server=>ownedSmallObjects(client,server,auth,signal)));
 const inventory=new Set(listings.flat()),candidates=new Set(inventory);
 const reader=createRelayObjectClient(sdk,{signal});
 const objects=new Set();
 const graph={};
 let deviceKeys;
 try{deviceKeys=deviceKeyPair(sdk,account);}catch{/* A saved individual key may still be available. */}
 try{
  for(const [hash,ref] of targets){
   if(!inventory.has(hash))continue;
   let values=cached?.[hash]?.objects;
   if(!Array.isArray(values)||!values.includes(hash)||values.some(value=>!hashPattern.test(value))){
    values=[];
    if(ref.envelope){
     const bytes=await sdk.readObject(reader,allServers,hash,{maxBytes:manifestLimit});
     await protectEncryptedFile(sdk,reader,allServers,hash,bytes,deviceKeys,list=>values.push(...list));
    }else values=await sdk.fileObjects(reader,allServers,'manifest',hash);
   }
   graph[hash]={ref,objects:values};
   for(const value of values)objects.add(value);
   candidates.delete(hash);
  }
 }finally{deviceKeys?.secretKey.fill(0);}
 const count=objects.size;
 if(count){
  for(const hash of retained)if(inventory.has(hash))candidates.add(hash);
  await protectSharedObjects({sdk,reader,allServers,candidates,account,signal,protect:values=>{for(const value of values)objects.delete(value);}});
 }
 localStorage.setItem(cacheKey,JSON.stringify(graph));
 const newManifest=await onReady();
 if(newManifest&&objects.size){
  for(const hash of await sdk.fileObjects(reader,allServers,'manifest',newManifest)){
   inventory.add(hash);
   objects.delete(hash);
  }
 }
 if(!objects.size){localStorage.removeItem(cacheKey);return {released:0,kept:count>0||refs.some(ref=>retained.has(root(ref)))};}

 const signer=sdk.eip1193Wallet(controller.provider,address);
 const wallet=sdk.walletAuth({...signer,async signTypedData(payload){
  const signature=await signer.signTypedData(payload);
  await verify();
  const live=await Promise.all(servers.map(server=>ownedSmallObjects(client,server,auth,signal)));
  if(live.flat().some(hash=>!inventory.has(hash)))throw new Error('节点文件在核对期间发生变化，请重试删除。');
  return signature;
 }},account);
 // Release manifests last on each node; the cached graph also lets a retry resume after a partial release.
 const ordered=[...[...objects].filter(hash=>!targets.has(hash)),...[...objects].filter(hash=>targets.has(hash))];
 for(const server of servers){
  await verify();
  const owned=new Set();
  await ownedSmallObjects(client,server,auth,signal,owned);
  const hashes=ordered.filter(hash=>owned.has(hash));
  for(let offset=0;offset<hashes.length;offset+=1000){
   onProgress('请在钱包确认释放影片资源 · '+server);
   await client.release(server,wallet,hashes.slice(offset,offset+1000));
  }
 }
 localStorage.removeItem(cacheKey);
 return {released:objects.size,kept:objects.size<count||refs.some(ref=>retained.has(root(ref)))};
}
