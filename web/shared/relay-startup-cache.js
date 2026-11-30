// One cache per origin. Each entry is at most one TapeRelay block.
const CACHE_NAME='youtape-video-startup-v1';
const MAX_ENTRIES=24;
const MAX_BYTES=1024*1024;
let writes=Promise.resolve();

const objectKey=hash=>new URL('/.youtape-cache/video/'+hash,location.origin).href;

async function openCache(){
 return globalThis.crypto?.subtle&&globalThis.caches?.open(CACHE_NAME);
}

export async function readStartupCache(hash,maxBytes=MAX_BYTES){
 try{
  const cache=await openCache();
  const key=cache&&objectKey(hash);
  const hit=await cache?.match(key);
  if(!hit)return;
  const bytes=new Uint8Array(await hit.arrayBuffer());
  const digest=bytes.length<=MAX_BYTES&&await crypto.subtle.digest('SHA-256',bytes);
  if(!digest||Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')!==hash){
   await cache.delete(key);
   return;
  }
  if(bytes.length<=maxBytes)return bytes;
 }catch{/* Startup can continue from TapeRelay if local storage is unavailable. */}
}

export function writeStartupCache(hash,bytes){
 if(!globalThis.caches||bytes.length>MAX_BYTES)return;
 const store=async()=>{
  const cache=await openCache();
  if(!cache)return;
  const key=objectKey(hash);
  if(await cache.match(key))return;
  const keys=await cache.keys();
  for(const old of keys.slice(0,Math.max(0,keys.length-MAX_ENTRIES+1)))await cache.delete(old);
  await cache.put(key,new Response(bytes));
 };
 writes=writes.then(()=>globalThis.navigator?.locks
  ? navigator.locks.request(CACHE_NAME,store)
  : store()).catch(()=>{});
}
