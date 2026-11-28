export function imageType(bytes){
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
 throw new Error('海报仅支持 JPEG、PNG 或 WebP 图片');
}
const cache=new Map(),pending=new Map();
const CACHE_BUDGET=32*1024*1024;
const POSTER_CACHE='youtape-posters-v1';
const MAX_STORED_POSTERS=32;
const MAX_STORED_POSTER_BYTES=4*1024*1024;
let cacheBytes=0;
let diskWrites=Promise.resolve();
function rememberPoster(key,blob){
 if(blob.size>CACHE_BUDGET)return blob;
 cacheBytes-=cache.get(key)?.size??0;
 cache.delete(key);cache.set(key,blob);cacheBytes+=blob.size;
 for(const [oldKey,oldBlob] of cache){
  if(cacheBytes<=CACHE_BUDGET)break;
  cache.delete(oldKey);cacheBytes-=oldBlob.size;
 }
 return blob;
}
const storageKey=manifest=>location.origin+'/.youtape-cache/posters/'+manifest;
async function cachedPoster(manifest){
 try{
  const storage=await globalThis.caches?.open(POSTER_CACHE);
  const response=await storage?.match(storageKey(manifest));
  if(response)return await response.blob();
 }catch{/* CacheStorage can be unavailable in private or embedded browsers. */}
}
function storePoster(manifest,blob){
 if(blob.size>MAX_STORED_POSTER_BYTES)return;
 diskWrites=diskWrites.then(async()=>{
  const storage=await globalThis.caches?.open(POSTER_CACHE);
  if(!storage)return;
  await storage.put(storageKey(manifest),new Response(blob,{headers:{'Content-Type':blob.type}}));
  const keys=await storage.keys();
  await Promise.all(keys.slice(0,Math.max(0,keys.length-MAX_STORED_POSTERS)).map(key=>storage.delete(key)));
 }).catch(()=>{});
}
// 节点读偶发失败（unreachable / 超时）时重试，避免一次抖动就让海报显示失败
async function retry(task){
 for(let attempt=0; ;attempt++){
  try{return await task();}
  catch(error){
   if(attempt===2)throw error;
   await new Promise(resolve=>setTimeout(resolve,600*(attempt+1)));
  }
 }
}
export async function readRelayPoster(sdk,ref,maxBytes,client=sdk.createStoreClient({mirrors:'auto'})){
 const manifestBytes=await retry(()=>sdk.readObject(client,ref.servers,ref.manifest,{maxBytes:16384}));
 const manifest=sdk.parseManifest(new TextDecoder().decode(manifestBytes));
 if(!Number.isSafeInteger(manifest.size)||manifest.size<=0||manifest.size>maxBytes)throw new Error('图片大小无效');
 const bytes=await retry(()=>sdk.readFile(client,ref.servers,manifest));
 if(bytes.length!==manifest.size)throw new Error('图片长度不符');
 return new Blob([bytes],{type:imageType(bytes)});
}
function posterBlob(ref,maxBytes){
 const manifest=ref.manifest;
 const hit=cache.get(manifest);
 if(hit){
  if(hit.size>maxBytes)return Promise.reject(new Error('图片大小无效'));
  cache.delete(manifest);cache.set(manifest,hit);
  return Promise.resolve(hit);
 }
 const key=JSON.stringify([manifest,maxBytes]);
 if(pending.has(key))return pending.get(key);
 const task=(async()=>{
  const stored=await cachedPoster(manifest);
  if(stored){
   if(stored.size>maxBytes)throw new Error('图片大小无效');
   return rememberPoster(manifest,stored);
  }
  const sdk=await import('./sdk.bundle.js');
  const blob=await readRelayPoster(sdk,ref,maxBytes);
  storePoster(manifest,blob);
  return rememberPoster(manifest,blob);
 })();
 pending.set(key,task);
 task.then(()=>pending.delete(key),()=>pending.delete(key));
 return task;
}
// 海报读取完成前统一展示的占位图，避免出现空白区域
const placeholderSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3026"/><stop offset="1" stop-color="#14170f"/></linearGradient></defs><rect width="300" height="400" fill="url(#p)"/><g fill="none" stroke="#5a6452" stroke-width="2" stroke-linejoin="round"><rect x="108" y="164" width="84" height="72" rx="6"/><path d="M108 184h84M126 164v20M174 164v20"/><path d="M141 204l20 12-20 12z" fill="#5a6452" stroke="none"/></g></svg>';
export const posterPlaceholder='data:image/svg+xml,'+encodeURIComponent(placeholderSvg);
export const posterSource=film=>film.posterRelay?posterPlaceholder:film.image;
export const posterMarker=film=>film?.posterRelay?`data-relay-poster="${film.id}"`:'';
export function attachPoster(element,ref,{maxBytes=Number.MAX_SAFE_INTEGER}={}){
 if(ref.envelope){element.dataset.posterState='locked';element.title='海报等待发布公开版本';return ()=>{};}
 const request=new AbortController(),{signal}=request;
 element.dataset.posterState='loading';let url;
 const failed=error=>{
  if(signal.aborted||!element.isConnected)return;
  element.dataset.posterState='error';
  const message=error?.message?'海报加载失败：'+error.message:'海报暂时无法加载，请稍后重试';
  element.title=message;
  element.dispatchEvent(new CustomEvent('postererror',{bubbles:true,detail:{message}}));
 };
 posterBlob(ref,maxBytes).then(blob=>{
  if(!element.isConnected||signal.aborted)return;
  url=URL.createObjectURL(blob);
  if(element.tagName==='IMG'){element.addEventListener('error',failed,{once:true});element.src=url;}
  else if(element.tagName==='VIDEO')element.poster=url;
  else if(element.style.getPropertyValue('--editorial-image'))element.style.setProperty('--editorial-image',`url("${url}")`);
  else element.style.backgroundImage=element.style.backgroundImage.replace(/url\([^)]*\)/g,`url("${url}")`);
  element.dataset.posterState='ready';
  element.removeAttribute('title');
 }).catch(failed);
 return ()=>{request.abort();element.removeEventListener('error',failed);if(url)URL.revokeObjectURL(url);};
}
export function hydratePosters(root,films){
 const cleanups=[],refs=new Map(films.map(film=>[film.id,film.posterRelay]));
 const start=element=>{
  const ref=refs.get(element.dataset.relayPoster);
  if(!ref)return;
  const loadRelay=()=>cleanups.push(attachPoster(element,ref));
  if(!element.hasAttribute('data-static-poster')){loadRelay();return;}
  const done=()=>{element.dataset.posterState='ready';};
  const failed=()=>{
   listeners.abort();
   element.src=posterPlaceholder;
   loadRelay();
  };
  const listeners=new AbortController();
  cleanups.push(()=>listeners.abort());
  if(element.complete){
   if(element.naturalWidth>0)done();
   else failed();
  }else{
   element.addEventListener('load',done,{signal:listeners.signal,once:true});
   element.addEventListener('error',failed,{signal:listeners.signal,once:true});
  }
 };
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);start(entry.target);}
 },{rootMargin:'250px'}):null;
 for(const element of root.querySelectorAll('[data-relay-poster]')){
  if(observer&&element.tagName==='IMG'&&element.loading==='lazy')observer.observe(element);
  else start(element);
 }
 return ()=>{observer?.disconnect();cleanups.forEach(cleanup=>cleanup());};
}
