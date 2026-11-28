import {canRetryRelayRead} from './relay-read.js';
import {validateSiteSettings} from './site-settings.js';

export const CATALOG_POINTER='catalog';
export const MAX_CATALOG_BYTES=8*1024*1024;
const POINTER_TIMEOUT_MS=8000;

export function siteConfig(circuit=''){
 const account=String(circuit).trim().replace(/\.tape$/,'');
 if(account&&!/^\d+\.2\.\d+$/.test(account))throw new Error('请填写 X Layer 网站电路编号，例如 123.2.0');
 return {version:1,circuit:account?account+'.tape':'',pointer:CATALOG_POINTER};
}

export function requirePointer(result){
 if(!result.ok){
  if(result.reason==='not-found'&&!result.errors?.length&&!result.rejected?.length){
   throw Object.assign(new Error('尚未发布片库，请在管理后台点击“更新片库”。'),{code:'catalog-not-found'});
  }
  throw new Error('无法验证片库入口，请检查节点或稍后重试。');
 }
 if(result.conflict||!['holder','session'].includes(result.signedBy)||result.pointer.kind!=='manifest')throw new Error('片库入口存在冲突或签名无效，请维护者重新发布。');
 return result.pointer;
}

export function catalogPointerReader(sdk,discovery){
 const client=sdk.createStoreClient({timeoutMs:POINTER_TIMEOUT_MS});
 const servers=discovery.primaryNames??discovery.serverNames;
 const fallbacks=discovery.fallbackOf??{};
 const preferred=new Map();
 const reader={async getPointer(server,account,name){
  const endpoint=preferred.get(server)??server;
  const alternate=endpoint===server?fallbacks[server]:server;
  try{return await client.getPointer(endpoint,account,name);}
  catch(error){
   if(!alternate||!canRetryRelayRead(error))throw error;
   try{
    const pointer=await client.getPointer(alternate,account,name);
    preferred.set(server,alternate);
    return pointer;
   }catch(failure){
    // A protocol 404 is a successful read: this node has no catalog yet.
    if(failure.code==='not-found')preferred.set(server,alternate);
    throw failure;
   }
  }
 }};
 return options=>sdk.readPointer(reader,servers,options);
}

function preflightError(result,discovery){
 const problems=[
  ...(result.errors??[]).map(({server,code})=>{
   const fallback=discovery.fallbackOf?.[server];
   const detail=canRetryRelayRead({code})?'连接失败':`返回错误 ${code}`;
   return `${server}${fallback?`（备用 ${fallback}）`:''} ${detail}`;
  }),
  ...(result.rejected??[]).map(({server})=>`${server} 的片库入口签名核验未通过`),
 ];
 return new Error('无法完整核验当前片库入口，未更新。'+(problems.length?problems.join('；')+'。':''));
}

async function fileBytes(sdk,client,servers,hash){
 const manifest=sdk.parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(await sdk.readObject(client,servers,hash,{maxBytes:16384})));
 if(!Number.isSafeInteger(manifest.size)||manifest.size<1||manifest.size>MAX_CATALOG_BYTES)throw new Error('公开片库大小必须在 1 字节至 8 MiB 之间');
 const bytes=await sdk.readFile(client,servers,manifest);
 if(bytes.length!==manifest.size)throw new Error('公开片库长度不符');
 return bytes;
}

function decodeCatalog(bytes){
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(data?.version!==1||!Array.isArray(data.films))throw new Error('公开片库格式无效');
 return data;
}

const sameBytes=(first,second)=>first.length===second.length&&first.every((byte,index)=>byte===second[index]);

export async function loadRelayCatalogRevision({sdk,config,kernel,resolved,afterVersion=-1}){
 if(config?.version!==1||config.pointer!==CATALOG_POINTER)throw new Error('网站入口配置无效');
 const {circuit}=siteConfig(config.circuit);
 if(!circuit)throw new Error('尚未配置网站电路，请通过管理后台导出或发布公开站点。');
 kernel??=sdk.createKernel();
 resolved??=await kernel.resolve(circuit,{chainId:196});
 if(!['ok','unpaid'].includes(resolved.status)||!resolved.holder)throw new Error('无法读取网站电路持有人');
 const discovery=await sdk.readDiscovery(kernel,resolved,circuit);
 if(discovery.status!=='ok'||!discovery.serverNames?.length)throw new Error('网站节点配置不可用');
 const client=sdk.createStoreClient({mirrors:'auto'}),servers=discovery.serverNames;
 const readPointer=catalogPointerReader(sdk,discovery);
 const pointer=requirePointer(await readPointer({account:circuit,name:CATALOG_POINTER,holder:resolved.holder}));
 if(!Number.isSafeInteger(pointer.version)||pointer.version<1)throw new Error('片库版本无效');
 if(pointer.version<=afterVersion)return null;
 return {relayVersion:pointer.version,catalog:decodeCatalog(await fileBytes(sdk,client,servers,pointer.target.slice(2)))};
}

export async function loadRelayCatalog(options){
 const {catalog}=await loadRelayCatalogRevision(options);
 return catalog;
}

// The session signs the catalog pointer and authenticates the node writes.
export async function publishRelayCatalog({sdk,controller,catalog,onProgress,onStage,expectedVersion}){
 const identity=await controller.assert(),epoch=controller.epoch;
 const guard=async()=>{await controller.assert();if(controller.epoch!==epoch)throw new Error('发布期间授权变化，请重新登录检查片库');};
 const client=sdk.createStoreClient({mirrors:'auto'});
 const discovery=await sdk.readDiscovery(controller.kernel,identity.resolved,identity.account);
 if(discovery.status!=='ok'||JSON.stringify(discovery.primaryNames)!==JSON.stringify(identity.servers))throw new Error('节点配置已变化，请重新登录');
 const options={account:identity.account,name:CATALOG_POINTER,holder:identity.address};
 const readPointer=catalogPointerReader(sdk,discovery);
 const before=await readPointer(options);
 if(before.errors?.length||before.rejected?.length||(!before.ok&&before.reason!=='not-found'))throw preflightError(before,discovery);
 const previous=before.ok?requirePointer(before):null;
 if(expectedVersion!==undefined&&(previous?.version??null)!==expectedVersion)throw new Error('线上片库已变化，请重试。');
 const previousManifest=previous?.target.slice(2);
 let previousBytes;
 let site=catalog.site;
 if(previous){
  try{previousBytes=await fileBytes(sdk,client,discovery.serverNames,previousManifest);}
  catch(error){if(site===undefined)throw error;}
  if(site===undefined)site=decodeCatalog(previousBytes).site;
 }
 const published=site===undefined?catalog:{...catalog,site:validateSiteSettings(site)};
 const bytes=new TextEncoder().encode(JSON.stringify(published));
 if(bytes.length>MAX_CATALOG_BYTES)throw new Error('公开片库超过 8 MiB');
 await guard();
 const auth=sdk.sessionAuth(controller.session);
 const store=sdk.createTapeStore({account:identity.account,servers:identity.servers,auth});
 async function copiesComplete(manifest){
  const {servers}=await store.check(manifest);
  return identity.servers.every(name=>servers[name]?.ok&&servers[name].missing===0);
 }
 if(previousBytes&&sameBytes(previousBytes,bytes)&&!before.behind?.length){
  const complete=await copiesComplete(previousManifest);
  await guard();
  if(complete)return {manifest:previousManifest,version:previous.version,stored:identity.servers,failed:[],newer:[],site:published.site,complete:true,unchanged:true};
 }
 const uploaded=await store.upload(bytes,{name:'catalog.json',contentType:'application/json',signal:controller.abort.signal,onProgress});
 await uploaded.settled;await guard();
 if(!await copiesComplete(uploaded.manifest))throw new Error('片库副本尚未完整，未更新入口；请检查节点后重试');
 const verified=await fileBytes(sdk,client,identity.servers,uploaded.manifest);
 if(!sameBytes(verified,bytes))throw new Error('片库上传读回不符，未更新入口');
 await guard();
 const pointer=sdk.makePointer({...options,target:uploaded.manifest,previous:previous?.version??0,now:Math.floor(Date.now()/1000)});
 onStage?.('signature');
 const signed=await sdk.signPointer(auth,pointer);
 if(!sdk.verifyPointer(JSON.parse(signed.body),options).ok)throw new Error('片库入口会话签名核验失败，请重新登录后再试');
 await guard();
 onStage?.('verification');
 // Check authorization before every node write, including after an account switch mid-request.
 const stored=[],failed=[],newer=[];
 for(const server of identity.servers){await guard();const result=await sdk.publishPointer(client,[server],auth,signed);stored.push(...result.stored);failed.push(...result.failed);newer.push(...result.newer);}
 await guard();
 const readback=await readPointer(options);
 await guard();
 const actual=requirePointer(readback);
 if(actual.target!==pointer.target||actual.version!==pointer.version)throw new Error('片库入口被其他更新替换，请刷新检查；部分节点可能已写入');
 const superseded=previousManifest!==uploaded.manifest?previousManifest:undefined;
 return {manifest:uploaded.manifest,version:pointer.version,stored,failed,newer,site:published.site,superseded,complete:stored.length===identity.servers.length&&!readback.errors?.length&&!readback.rejected?.length&&!readback.behind?.length};
}
