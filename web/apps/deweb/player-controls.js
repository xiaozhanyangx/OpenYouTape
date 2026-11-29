import {startRelayPlayback} from '../../shared/relay-playback.js';
import {sourcesOf,verifiedFile,subtitleText,MAX_SUBTITLE_BYTES} from '../../shared/media.js';
import {sampleVideo} from '../../shared/catalog.js';
export const playbackRates=[0.5,0.75,1,1.25,1.5,1.75,2];

export function setupPlayback(film,media,status,{captionChoice,rememberCaption,prepared,playbackRate=1,rememberRate}={}){
 const speed=document.querySelector('#playback-rate');
 speed.value=String(playbackRate);
 media.defaultPlaybackRate=playbackRate;
 media.playbackRate=playbackRate;
 const onSpeed=()=>{
  const rate=Number(speed.value);
  if(restore)restore.rate=rate;
  media.defaultPlaybackRate=rate;
  media.playbackRate=rate;
  rememberRate?.(rate);
 };
 const onRateChange=()=>{
  const rate=media.playbackRate;
  if(restore||!playbackRates.includes(rate))return;
  speed.value=String(rate);
  media.defaultPlaybackRate=rate;
  rememberRate?.(rate);
 };
 speed.addEventListener('change',onSpeed);
 media.addEventListener('ratechange',onRateChange);
 let closed=false,stopSource,activeId,restore=null;const urls=new Set(),tracks=[];const sources=sourcesOf(film),select=document.querySelector('#quality-select'),captions=document.querySelector('#subtitle-select'),retry=document.querySelector('#retry-playback');
 const onMetadata=()=>{if(!restore)return;const state=restore;restore=null;if(Number.isFinite(media.duration))media.currentTime=Math.min(state.time,Math.max(0,media.duration-.1));media.playbackRate=state.rate;if(!state.paused)media.play().catch(()=>{});};media.addEventListener('loadedmetadata',onMetadata);
 const onStatus=text=>{if(status.textContent!==text)status.textContent=text;};
 const rememberPosition=()=>{
  if(media.readyState>=1)restore??={time:media.currentTime,paused:media.paused,rate:media.playbackRate};
 };
 const onError=error=>{rememberPosition();onStatus('视频暂时无法播放：'+error.message);retry.hidden=false;};
 function resetSource(){
  stopSource?.();
  stopSource=null;
  media.pause();
  if(media.srcObject)media.srcObject=null;
  media.removeAttribute('src');
  media.load();
 }
 function change(id,keepTime=true){
  const source=sources.find(item=>item.id===id);
  if(!source)return;
  activeId=id;
  if(keepTime)rememberPosition();
  resetSource();
  retry.hidden=true;
  if(source.relay){
   if(source.relay.envelope){onStatus('此片源等待发布公开版本。');return;}
   const warmup=prepared;
   prepared=null;
   stopSource=startRelayPlayback(media,source.relay,{onStatus,onError,prepared:warmup});
  }else{
   const onNativeError=()=>onError(new Error('请检查网络或选择其他清晰度'));
   media.addEventListener('error',onNativeError);
   stopSource=()=>media.removeEventListener('error',onNativeError);
   media.preload='metadata';
   media.src=source.video||sampleVideo;
   media.load();
   onStatus(source.video?'当前片源：'+source.label:'Big Buck Bunny 演示视频 · 非正片');
  }
 }
 const onQuality=()=>change(select.value);select?.addEventListener('change',onQuality);if(sources.length)change(sources[0].id,false);else status.textContent='影片尚未配置片源';
 const onRetry=()=>change(activeId);retry.addEventListener('click',onRetry);
 const subtitles=film.subtitles??[],captionStatus=document.querySelector('#caption-status');
 let captionRequest=0;
 async function onCaption(event){
  const request=++captionRequest,index=Number(captions.value),subtitle=subtitles[index];
  for(const track of media.textTracks)track.mode='disabled';
  captionStatus.textContent='';
  if(event)rememberCaption?.(subtitle?.lang??null);
  if(!subtitle)return;
  if(subtitle.relay.envelope){
   captions.value='-1';
   captionStatus.textContent='这条字幕等待发布公开版本。';
   return;
  }
  try{
   let track=tracks[index];
   if(!track){
    const bytes=await verifiedFile(subtitle.relay,MAX_SUBTITLE_BYTES);
    if(closed||request!==captionRequest)return;
    const text=subtitleText(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const url=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));
    urls.add(url);
    track=document.createElement('track');
    track.kind='subtitles';
    track.label=subtitle.label;
    track.srclang=subtitle.lang;
    track.src=url;
    media.append(track);
    tracks[index]=track;
   }
   track.track.mode='showing';
  }catch(error){
   if(closed||request!==captionRequest)return;
   captions.value='-1';
   captionStatus.textContent='字幕加载失败：'+error.message;
  }
 }
 captions?.addEventListener('change',onCaption);
 const loadDefaultCaption=()=>{if(!captionRequest)void onCaption();};
 if(captions){
  const preferred=subtitles.findIndex(subtitle=>subtitle.lang===captionChoice&&!subtitle.relay.envelope);
  const first=subtitles.findIndex(subtitle=>!subtitle.relay.envelope);
  captions.value=String(captionChoice===null?-1:preferred>=0?preferred:first);
  if(captions.value!=='-1'&&sources[0]?.relay&&!sources[0].relay.envelope){
   // Default subtitles should not compete with the first video fragment.
   media.addEventListener('loadeddata',loadDefaultCaption,{once:true});
  }else void onCaption();
 }
 return ()=>{closed=true;speed.removeEventListener('change',onSpeed);media.removeEventListener('ratechange',onRateChange);resetSource();media.removeEventListener('loadedmetadata',onMetadata);media.removeEventListener('loadeddata',loadDefaultCaption);retry.removeEventListener('click',onRetry);select?.removeEventListener('change',onQuality);captions?.removeEventListener('change',onCaption);tracks.forEach(t=>t.remove());urls.forEach(url=>URL.revokeObjectURL(url));};
}
