import {imageType} from './relay-posters.js';
import {subtitleText,MAX_SUBTITLE_BYTES} from './media.js';
import {adaptiveNodeUploads} from './upload-concurrency.js';

const UPLOAD_IDLE_MS=75000;
const EXTRA_REPLICA_IDLE_MS=35000;
const REPLICA_CHECK_TIMEOUT_MS=15000;

function fetchWithSignal(url,options,signal){
 signal.throwIfAborted();
 return globalThis.fetch(url,{...options,signal:options?.signal?AbortSignal.any([signal,options.signal]):signal});
}

async function transmitAsset({sdk,account,servers,auth,file,kind,contentType,signal,onProgress,onStalled,onModeChange}){
 const stop=new AbortController();
 const transferSignal=AbortSignal.any([signal,stop.signal]);
 const progress=new Map();
 let idleMs=UPLOAD_IDLE_MS,timer,reason,pending;
 function resetDeadline(){
  clearTimeout(timer);
  if(transferSignal.aborted)return;
  timer=setTimeout(()=>{
   if(transferSignal.aborted)return;
   const waiting=(pending??servers).filter(server=>progress.get(server)!==true);
   const names=(waiting.length?waiting:pending??servers).join('、');
   reason=new Error(`上传超时，${names} 长时间未返回进度。重试时会复用节点已保存的分片。`);
   stop.abort(reason);
   onStalled?.(names);
  },idleMs);
 }
 const fetch=(url,options)=>{
  if(timer===undefined)resetDeadline();
  return fetchWithSignal(url,options,transferSignal);
 };
 const client=kind==='video'&&servers.length===2?sdk.createStoreClient?.({fetch,mirrors:'auto'}):null;
 const adaptive=typeof client?.upload==='function'?adaptiveNodeUploads(client,transferSignal,onModeChange):null;
 try{
  const store=sdk.createTapeStore({account,servers,auth,fetch,...(adaptive?{client:adaptive.client}:{})});
  let result,error;
  try{
   result=await store.upload(file,{name:file.name,contentType,signal:transferSignal,onProgress:update=>{
    if(transferSignal.aborted)return;
    progress.set(update.server,update.done===update.total);
    resetDeadline();
    onProgress?.(update);
   }});
  }catch(failure){error=failure;}
  const returned=result??error;
  if(returned?.pending?.length){
   pending=returned.pending.map(item=>item.server);
   if(result){
    idleMs=EXTRA_REPLICA_IDLE_MS;
    resetDeadline();
   }
  }
  const settled=await returned?.settled;
  signal.throwIfAborted();
  // TapeStore can report an initial failure while its remaining replicas are retrying.
  if(error&&!(error.code==='not-stored'&&settled?.ok?.length>=Math.min(2,servers.length)))throw reason??error;
  return returned.manifest;
 }finally{adaptive?.close();clearTimeout(timer);}
}

// Checks a file for its kind and returns it ready to store (subtitles become VTT) with its content type.
// Shared by the SDK route below and the optional Spool route (spool-route.js).
export async function prepareAsset(file,kind){
 if(!file)throw new Error('请先选择文件');if(!['poster','video','subtitle'].includes(kind))throw new Error('资源类型无效');
 let contentType;
 if(kind==='poster'){if(file.size<=0)throw new Error('海报不能为空');contentType=imageType(new Uint8Array(await file.slice(0,16).arrayBuffer()));}
 else if(kind==='subtitle'){if(!/\.(vtt|srt)$/i.test(file.name)||file.size<1||file.size>MAX_SUBTITLE_BYTES)throw new Error('请选择不超过 2 MiB 的 UTF-8 VTT / SRT 字幕');const text=subtitleText(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));file=new File([text],file.name.replace(/\.(srt|vtt)$/i,'.vtt'),{type:'text/vtt'});if(file.size>MAX_SUBTITLE_BYTES)throw new Error('转换后的字幕超过 2 MiB');contentType='text/vtt';}
 else{if(!/\.(mp4|webm)$/i.test(file.name))throw new Error('请选择 MP4 或 WebM 文件');contentType=/\.webm$/i.test(file.name)?'video/webm':'video/mp4';}
 return {file,contentType};
}

export async function uploadAsset({sdk,controller,file,kind,signal,onProgress,onChecking,onStalled,onModeChange,selectServers}){
 let contentType;
 ({file,contentType}=await prepareAsset(file,kind));
 const identity=await controller.assert(),epoch=controller.epoch;
 const active=signal?AbortSignal.any([signal,controller.abort.signal]):controller.abort.signal;
 const {account}=identity;
 const requested=selectServers?.(identity)??identity.servers;
 const servers=identity.servers.filter(server=>requested.includes(server));
 if(!servers.length)throw new Error('请至少选择一个上传节点');
 const auth=sdk.sessionAuth(controller.session);
 active.throwIfAborted();
 const manifest=await transmitAsset({sdk,account,servers,auth,file,kind,contentType,signal:active,onProgress,onStalled,onModeChange});
 if(controller.epoch!==epoch)throw new Error('上传过程中授权变化，未更新片库，请重新登录检查远程对象');
 active.throwIfAborted();
 onChecking?.();
 await controller.assert();
 const fetch=(url,options)=>fetchWithSignal(url,options,active);
 const client=sdk.createStoreClient?.({timeoutMs:REPLICA_CHECK_TIMEOUT_MS,mirrors:'auto',fetch});
 const checks=await sdk.createTapeStore({account,servers,auth,client,fetch}).check(manifest);
 active.throwIfAborted();
 return {ref:{manifest,account,servers},checks};
}
