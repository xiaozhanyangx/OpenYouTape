import {openRelayVideo} from '../../shared/relay-read.js';
import {sourcesOf,verifiedFile,subtitleText,MAX_SUBTITLE_BYTES} from '../../shared/media.js';
import {sampleVideo} from '../../shared/catalog.js';
export function setupPlayback(film,media,status){
 let closed=false,generation=0,handle,readAbort,restore=null;const urls=new Set(),tracks=[];const sources=sourcesOf(film),select=document.querySelector('#quality-select'),captions=document.querySelector('#subtitle-select');
 const onMetadata=()=>{if(!restore)return;const state=restore;restore=null;if(Number.isFinite(media.duration))media.currentTime=Math.min(state.time,Math.max(0,media.duration-.1));media.playbackRate=state.rate;if(!state.paused)media.play().catch(()=>{});};media.addEventListener('loadedmetadata',onMetadata);
 async function change(id,keepTime=true){
  const source=sources.find(item=>item.id===id);
  if(!source)return;
  if(select)select.disabled=true;
  const token=++generation;
  restore=keepTime?{time:media.currentTime,paused:media.paused,rate:media.playbackRate}:null;
  readAbort?.abort();
  readAbort=new AbortController();
  const signal=readAbort.signal;
  const active=()=>!closed&&generation===token;
  handle?.close();handle=null;
  media.pause();media.removeAttribute('src');media.load();
  status.textContent='正在加载 '+source.label+'…';
  try{
   if(source.relay){
    const sdk=await import('./sdk.bundle.js');
    let ready=false;
    const reader=await openRelayVideo(sdk,source.relay,{signal,onProgress:({received,size})=>{
     if(active()&&!ready)status.textContent='正在读取视频数据… '+Math.floor(received/size*100)+'%';
    }});
    if(!active())return;
    const current=await sdk.streamMedia(media,reader,{onError:error=>{
     if(active())status.textContent='播放失败：'+error.message;
    }});
    if(!active()){current.close();return;}
    handle=current;
    ready=true;
    status.textContent='TapeRelay · '+source.label+' · 分块校验播放';
   }else{
    media.src=source.video||sampleVideo;media.load();
    status.textContent=source.video?'当前片源：'+source.label:'Big Buck Bunny 演示视频 · 非正片';
   }
  }catch(error){
   if(active())status.textContent='片源加载失败：'+error.message;
  }finally{
   if(active()&&select)select.disabled=false;
  }
 }
 const onQuality=()=>change(select.value);select?.addEventListener('change',onQuality);if(sources.length)change(sources[0].id,false);else status.textContent='影片尚未配置片源';
 const onError=()=>{if(!closed&&sources.length)status.textContent='视频无法播放，请重试、选择其他清晰度，或检查网络与编码';};media.addEventListener('error',onError);
 const onCaption=async()=>{for(const t of media.textTracks)t.mode='disabled';const index=Number(captions.value);if(index<0)return;const subtitle=film.subtitles?.[index];if(!subtitle)return;captions.disabled=true;try{let track=tracks[index];if(!track){const bytes=await verifiedFile(subtitle.relay,MAX_SUBTITLE_BYTES);const text=subtitleText(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(closed)return;const url=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));urls.add(url);track=document.createElement('track');track.kind='subtitles';track.label=subtitle.label;track.srclang=subtitle.lang;track.src=url;media.append(track);tracks[index]=track;}if(!closed&&Number(captions.value)===index)track.track.mode='showing';}catch(e){if(!closed){captions.value='-1';status.textContent='字幕加载失败：'+e.message;}}finally{if(!closed)captions.disabled=false;}};
 captions?.addEventListener('change',onCaption);
 return ()=>{closed=true;generation++;readAbort?.abort();handle?.close();media.pause();media.removeEventListener('loadedmetadata',onMetadata);media.removeEventListener('error',onError);select?.removeEventListener('change',onQuality);captions?.removeEventListener('change',onCaption);tracks.forEach(t=>t.remove());urls.forEach(url=>URL.revokeObjectURL(url));};
}
