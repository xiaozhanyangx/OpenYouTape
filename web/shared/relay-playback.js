import {openRelayVideo} from './relay-read.js';

const messages = {
 loading: '正在读取 TapeRelay 视频清单…',
 preparing: '正在读取视频索引和首段…',
 ready: '边下边播 · 可拖动进度条跳转',
 seeking: '正在加载跳转位置…',
 buffering: '正在缓冲…',
};
const STARTUP_IDLE_MS = 25000;

export function prepareRelayPlayback(ref, {prebuffer=false}={}) {
 const abort = new AbortController();
 const {signal} = abort;
 let callbacks, failed=false;
 const opening=(async()=>{
  const sdk=await import('./sdk.bundle.js');
  signal.throwIfAborted();
  const reader=await openRelayVideo(sdk,ref,{
   signal,
   onProgress: progress=>callbacks?.onProgress(progress),
   onObjectRead: ()=>callbacks?.onObjectRead(),
  });
  if(prebuffer&&reader.size>0){
   // A one-byte range fetches and verifies its containing object. The player
   // shares this reader, including the cached object or its pending request.
   void reader.read(0,1).catch(()=>{});
  }
  return {sdk,reader};
 })();
 void opening.catch(()=>{failed=true;});
 return {
  signal,
  get failed(){return failed;},
  close:()=>abort.abort(),
  open(handlers){callbacks=handlers;return opening;},
 };
}

export function startRelayPlayback(media, ref, {onStatus,onError,prepared}) {
 const preparation=prepared??prepareRelayPlayback(ref);
 const {signal}=preparation;
 let stream,reader,startupTimer,lastUpdate=0,ready=false,attachment=0;
 const report = state => {
  if (!signal.aborted) onStatus(messages[state]);
 };
 const detachStream = () => {
  stream?.close();
  stream=null;
  // The SDK may have attached a MediaSource while it is still waiting for sourceopen.
  const url=media.getAttribute('src');
  if (!media.srcObject && !url?.startsWith('blob:')) return;
  if (url) URL.revokeObjectURL(url);
  if(media.srcObject)media.srcObject=null;
  media.removeAttribute('src');
  media.load();
 };
 const fail = error => {
  if (signal.aborted) return;
  clearTimeout(startupTimer);
  preparation.close();
  // Closing MediaSource can shrink the duration and move the playhead.
  onError(error);
  reader?.close?.();
  detachStream();
 };
 const onReady = () => {
  if (media.seeking) return;
  ready=true;
  clearTimeout(startupTimer);
  reader?.finishStartup?.();
  report('ready');
 };
 const noteStartupActivity = () => {
  if (ready || signal.aborted) return;
  clearTimeout(startupTimer);
  startupTimer=setTimeout(()=>fail(new Error('首段准备超时，请重试或选择其他清晰度')),STARTUP_IDLE_MS);
 };
 const onProgress = ({received,size}) => {
  if (ready || signal.aborted) return;
  noteStartupActivity();
  const now=performance.now();
  if (now-lastUpdate<500 && received!==size) return;
  lastUpdate=now;
  const amount=Math.floor(received/1024);
  onStatus(`正在读取首段数据块… ${amount}${size>0?' / '+Math.ceil(size/1024):''} KiB`);
 };
 const events = {
  loadeddata: onReady,
  canplay: onReady,
  playing: onReady,
  seeking: ()=>report('seeking'),
  seeked: ()=>media.readyState >= 2 && onReady(),
  waiting: ()=>{if(ready)report(media.seeking?'seeking':'buffering');},
  error: ()=>fail(new Error('浏览器无法解码此视频')),
 };
 media.preload='auto';
 for (const [event,listener] of Object.entries(events)) media.addEventListener(event,listener,{signal});
 report('loading');
 noteStartupActivity();
 async function attachStream(sdk,retry=true){
  const current=++attachment;
  const onStreamError=error=>{
   if(signal.aborted||current!==attachment)return;
   const invalidState=error?.name==='InvalidStateError'||/the object is in an invalid state/i.test(error?.message??'');
   if(retry&&!ready&&globalThis.ManagedMediaSource&&invalidState){
    detachStream();
    report('preparing');
    noteStartupActivity();
    void attachStream(sdk,false);
   }else fail(error);
  };
  try{
   const handle=await sdk.streamMedia(media,reader,{ahead:12,behind:10,onError:onStreamError});
   if(signal.aborted||current!==attachment)handle.close();
   else stream=handle;
  }catch(error){onStreamError(error);}
 }
 (async()=>{
  const opened=await preparation.open({onProgress,onObjectRead:noteStartupActivity});
  reader=opened.reader;
  if(signal.aborted)reader.close?.();
  signal.throwIfAborted();
  report('preparing');
  await attachStream(opened.sdk);
 })().catch(fail);
 return ()=>{
  clearTimeout(startupTimer);
  preparation.close();
  reader?.close?.();
  detachStream();
 };
}
