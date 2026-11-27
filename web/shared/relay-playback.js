import {openRelayVideo} from './relay-read.js';

const messages = {
 loading: '正在读取 TapeRelay 视频清单…',
 preparing: '正在读取视频索引和首段…',
 ready: '边下边播 · 可拖动进度条跳转',
 seeking: '正在加载跳转位置…',
 buffering: '正在缓冲…',
};
const STARTUP_IDLE_MS = 25000;

export function startRelayPlayback(media, ref, {onStatus,onError}) {
 const abort = new AbortController();
 const {signal} = abort;
 let stream,reader,startupTimer,lastUpdate=0,ready=false;
 const report = state => {
  if (!signal.aborted) onStatus(messages[state]);
 };
 const closeStream = () => {
  reader?.close?.();
  if (stream) { stream.close(); return; }
  // The SDK may have attached a MediaSource while it is still waiting for sourceopen.
  const url=media.getAttribute('src');
  if (!media.srcObject && !url?.startsWith('blob:')) return;
  if (url) URL.revokeObjectURL(url);
  media.srcObject=null;
  media.removeAttribute('src');
  media.load();
 };
 const fail = error => {
  if (signal.aborted) return;
  clearTimeout(startupTimer);
  abort.abort();
  // Closing MediaSource can shrink the duration and move the playhead.
  onError(error);
  closeStream();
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
 (async()=>{
  const sdk = await import('./sdk.bundle.js');
  signal.throwIfAborted();
  reader = await openRelayVideo(sdk,ref,{signal,onProgress,onObjectRead:noteStartupActivity});
  if(signal.aborted)reader.close?.();
  signal.throwIfAborted();
  report('preparing');
  const handle = await sdk.streamMedia(media,reader,{ahead:12,behind:10,onError:fail});
  if (signal.aborted) handle.close();
  else stream=handle;
 })().catch(fail);
 return ()=>{
  clearTimeout(startupTimer);
  abort.abort();
  closeStream();
 };
}
