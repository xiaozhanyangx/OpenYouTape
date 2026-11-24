export function imageType(bytes){
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
 throw new Error('海报仅支持 JPEG、PNG 或 WebP 图片');
}
const cache=new Map();
// 节点读偶发失败（unreachable / 超时）时重试，避免一次抖动就让海报显示失败
async function retry(task,attempts=3){let last;for(let i=0;i<attempts;i++){try{return await task();}catch(error){last=error;if(i<attempts-1)await new Promise(resolve=>setTimeout(resolve,600*(i+1)));}}throw last;}
async function readPoster(ref){
 const key=JSON.stringify([ref.manifest,ref.servers]);
 if(cache.has(key))return cache.get(key);
 const promise=(async()=>{const sdk=await import('./sdk.bundle.js');const client=sdk.createStoreClient({mirrors:'auto'});const manifest=sdk.parseManifest(new TextDecoder().decode(await retry(()=>sdk.readObject(client,ref.servers,ref.manifest,{maxBytes:16384}))));if(!Number.isSafeInteger(manifest.size)||manifest.size<=0)throw new Error('海报大小无效');const bytes=await retry(()=>sdk.readFile(client,ref.servers,manifest));if(bytes.length!==manifest.size)throw new Error('海报长度不符');return new Blob([bytes],{type:imageType(bytes)});})();
 cache.set(key,promise);promise.catch(()=>cache.delete(key));if(cache.size>8)cache.delete(cache.keys().next().value);return promise;
}
export const posterSource=film=>film.posterRelay?'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7':film.image;
export const posterMarker=film=>film?.posterRelay?`data-relay-poster="${film.id}"`:'';
export function attachPoster(element,ref){
 const generation=Symbol();element._posterGeneration=generation;element.dataset.posterState='loading';let url;
 const release=()=>{if(url)URL.revokeObjectURL(url);url=null;};
 const failed=()=>{element.dataset.posterState='error';element.title='海报暂时无法加载，请稍后重试';element.dispatchEvent(new Event('postererror'));};
 readPoster(ref).then(blob=>{if(!element.isConnected||element._posterGeneration!==generation)return;url=URL.createObjectURL(blob);if(element.tagName==='IMG'){element.addEventListener('error',failed,{once:true});element.src=url;}else if(element.tagName==='VIDEO'){element.poster=url;}else if(element.style.getPropertyValue('--editorial-image')){element.style.setProperty('--editorial-image',`url("${url}")`);}else{element.style.backgroundImage=element.style.backgroundImage.replace(/url\([^)]*\)/g,`url("${url}")`);}element.dataset.posterState='ready';element.removeAttribute('title');}).catch(()=>{if(element.isConnected&&element._posterGeneration===generation)failed();});
 return ()=>{element._posterGeneration=null;element.removeEventListener('error',failed);release();};
}
export function hydratePosters(root,films){const cleanups=[];const refs=new Map(films.map(f=>[f.id,f.posterRelay]));const start=element=>{const ref=refs.get(element.dataset.relayPoster);if(ref)cleanups.push(attachPoster(element,ref));};const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);start(entry.target);}},{rootMargin:'250px'}):null;for(const element of root.querySelectorAll('[data-relay-poster]')){if(observer&&element.tagName==='IMG'&&element.loading==='lazy')observer.observe(element);else start(element);}return ()=>{observer?.disconnect();cleanups.forEach(cleanup=>cleanup());};}
