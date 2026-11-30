import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mock} from 'node:test';
import {chromium} from '@playwright/test';
import {subtitleText,sourcesOf} from '../shared/media.js';
import {validateCatalog,publicCatalog} from '../shared/catalog.js';
import {uploadAsset} from '../shared/upload-asset.js';
import {adaptiveNodeUploads} from '../shared/upload-concurrency.js';
import {removeAsset,resourceEntries,checkAssets} from '../apps/admin/resources.js';
import {openRelayVideo,openRelayFileWithKey,relayObjectFetch} from '../shared/relay-read.js';
import {writeStartupCache} from '../shared/relay-startup-cache.js';
import {planPublicFile,readObject,readFile,parseManifest,generateKeyPair,planEncryptedFile,openEncryptedFileWithKey,uploadToServers} from '@taperelay/client';
import {createStoreClient} from '@tapestore/client';
const ref={manifest:'b'.repeat(64),account:'1.2.0.tape',servers:['relay1.taperelay.com:443']};
const srt='1\n00:00:00,000 --> 00:00:05,000\n你好 OpenYouTape\n';const vtt=subtitleText(srt);assert.match(vtt,/^WEBVTT/);assert.match(vtt,/00:00:05\.000/);assert.throws(()=>subtitleText('not subtitles'));
const film={id:'media-test',title:'多清晰度测试',type:'短片',year:2026,length:1,status:'published',video:'https://media.test/original.mp4',sources:[{id:'720p',label:'720p',video:'https://media.test/720.mp4'}],subtitles:[{lang:'zh-CN',label:'简体中文',relay:ref}]};
assert.equal(sourcesOf(film).length,2);assert.deepEqual(publicCatalog([film]).films[0].subtitles,film.subtitles);assert.throws(()=>validateCatalog([{...film,sources:[...film.sources,...film.sources]}]));assert.equal(removeAsset(film,'source:720p').sources.length,0);assert.equal(removeAsset(film,'subtitle:zh-CN').subtitles.length,0);
assert.equal(removeAsset({...film,image:'https://media.test/poster.png',posterRelay:ref},'poster').image,'');
assert.ok(!resourceEntries(removeAsset({...film,demo:true},'original')).some(entry=>entry.key==='original'));
let uploaded;const controller={epoch:1,session:{},abort:new AbortController(),assert:async()=>ref};const sdk={createStoreClient:()=>({}),sessionAuth:()=>({}),createTapeStore:()=>({upload:async(file,options)=>{uploaded={name:file.name,text:await file.text(),options};return {manifest:ref.manifest,settled:Promise.resolve()};},check:async()=>({objects:1,servers:{'relay1.taperelay.com:443':{ok:true,missing:0}}})})};
await uploadAsset({sdk,controller,file:new File([srt],'zh.srt'),kind:'subtitle'});assert.equal(uploaded.name,'zh.vtt');assert.equal(uploaded.options.contentType,'text/vtt');assert.match(uploaded.text,/WEBVTT/);const replicas=await checkAssets({sdk,controller,film});assert.match(replicas.report,/简体中文/);assert.deepEqual(replicas.servers,ref.servers);
const stalledNode='relay2.taperelay.com:4246',healthyNodes=['relay1.taperelay.com:443','relay3.taperelay.com:443'];
const configuredController={...controller,assert:async()=>({...ref,servers:[...healthyNodes,stalledNode]})};
const onlySelected=await uploadAsset({sdk,controller:configuredController,file:new File(['video'],'movie.mp4'),kind:'video',selectServers:()=>healthyNodes});
assert.deepEqual(onlySelected.ref.servers,healthyNodes);
function stallFixture(hasEnoughCopies){
 const servers=hasEnoughCopies?[stalledNode,...healthyNodes]:[stalledNode];
 const stalled=[],checked=[];
 let transferStarted,transport,advance;
 const started=new Promise(resolve=>{transferStarted=resolve;});
 const fixtureSdk={...sdk,createTapeStore:()=>({
  async upload(_file,{signal,onProgress}){
   transport=signal;
   advance=done=>onProgress({server:stalledNode,done,total:30});
   advance(15);
   const settled=new Promise(resolve=>signal.addEventListener('abort',()=>resolve({ok:hasEnoughCopies?healthyNodes:[]}),{once:true}));
   transferStarted();
   if(hasEnoughCopies)return {manifest:ref.manifest,pending:[{server:stalledNode}],settled};
   await settled;
   throw new Error('Relay timed out');
  },
  async check(manifest){checked.push(manifest);return {servers:{[stalledNode]:{ok:false,missing:15}}};},
 })};
 return {started,stalled,checked,aborted:()=>transport.aborted,advance:done=>advance(done),run:()=>uploadAsset({
  sdk:fixtureSdk,controller:{...controller,assert:async()=>({...ref,servers})},
  file:new File(['video'],'movie.mp4'),kind:'video',onStalled:names=>stalled.push(names),
 })};
}
mock.timers.enable({apis:['setTimeout']});
try{
 const waiting=stallFixture(false);
 const failedUpload=assert.rejects(waiting.run(),/relay2\.taperelay\.com:4246.*未返回进度/);
 await waiting.started;
 mock.timers.tick(74000);assert.equal(waiting.aborted(),false);
 waiting.advance(16);
 mock.timers.tick(74000);assert.equal(waiting.aborted(),false,'New chunk progress extends the deadline');
 mock.timers.tick(1000);
 await failedUpload;
 assert.deepEqual(waiting.checked,[]);
 const redundant=stallFixture(true);
 const completedUpload=redundant.run();
 await redundant.started;
 await new Promise(setImmediate);
 mock.timers.tick(35000);
 assert.deepEqual((await completedUpload).checks.servers[stalledNode],{ok:false,missing:15});
 assert.deepEqual(redundant.stalled,[stalledNode]);
 assert.deepEqual(redundant.checked,[ref.manifest],'The finished copies can be verified and saved after optional replicas stop');
}finally{mock.timers.reset();}
mock.timers.enable({apis:['setTimeout','Date']});
try{
 const abort=new AbortController(),modes=[],started=[];
 const scheduler=adaptiveNodeUploads({
  upload(server){return new Promise(resolve=>started.push({server,resolve}));},
 },abort.signal,mode=>modes.push(mode));
 const chunk=new Uint8Array(1024*1024);
 const upload=server=>scheduler.client.upload(server,{},chunk);
 const first=upload('node-a'),second=upload('node-b');
 assert.deepEqual(started.map(job=>job.server),['node-a','node-b']);
 mock.timers.tick(11999);assert.deepEqual(modes,[]);
 mock.timers.tick(1);assert.deepEqual(modes,[1]);
 started[0].resolve();await first;
 const next=upload('node-a');
 assert.equal(started.length,2,'An in-flight chunk finishes before a queued chunk starts in serial mode');
 started[1].resolve();await second;
 assert.equal(started[2].server,'node-a');
 const serial=[next,upload('node-b'),upload('node-a'),upload('node-b')];
 const recovery=[upload('node-a'),upload('node-b')];
 for(let index=0;index<serial.length;index++){
  assert.equal(started.length,index+3,'Only one queued chunk is dispatched during serial mode');
  mock.timers.tick(3000);
  started[index+2].resolve();await serial[index];
 }
 assert.deepEqual(modes,[1,2]);
 assert.equal(started.length,8,'Two queued chunks can run in parallel after recovery');
 const cancelled=assert.rejects(upload('node-a'),/manual cancel/);
 abort.abort(new Error('manual cancel'));
 await cancelled;
 assert.equal(started.length,8,'A cancelled queued chunk never reaches the client');
 started[6].resolve();started[7].resolve();await Promise.all(recovery);
 scheduler.close();
}finally{mock.timers.reset();}
const encryptionObjects=new Map();
const encryptionClient={
 claim:async(server,auth,hashes)=>({claimed:[],missing:hashes}),
 async upload(server,auth,bytes){const sha256=createHash('sha256').update(bytes).digest('hex');encryptionObjects.set(sha256,bytes);return {sha256};},
 getObject:async(server,hash)=>encryptionObjects.get(hash),
};
const encryptionSdk={...sdk,readObject,openEncryptedFileWithKey,createStoreClient:()=>encryptionClient};
const pair=generateKeyPair(),plain=new TextEncoder().encode('private test media');
const legacy=await planEncryptedFile(plain,{name:'test.mp4',contentType:'video/mp4',from:ref.account,selfKey:pair.publicKey});
const encrypted={ref:{envelope:legacy.envelope.sha256,account:ref.account,servers:ref.servers}};
const fileKey=Buffer.from(legacy.fileKey).toString('base64url');
try{await (await uploadToServers(encryptionClient,ref.servers,{},null,{plan:legacy})).settled;}
finally{legacy.dispose();pair.secretKey.fill(0);}
assert.ok([...encryptionObjects.values()].every(bytes=>!Buffer.from(bytes).includes(plain)));
assert.deepEqual(publicCatalog([{...film,video:'',relay:{...encrypted.ref,fileKey}}]).films[0].relay,encrypted.ref);
const privateReader=await openRelayFileWithKey(encryptionSdk,encrypted.ref,fileKey);
try{assert.deepEqual(await privateReader.read(0,plain.length),plain);}finally{privateReader.close();}
await assert.rejects(()=>openRelayFileWithKey(encryptionSdk,encrypted.ref,'A'.repeat(43)),/密钥与文件不匹配/);
await assert.rejects(()=>openRelayVideo(encryptionSdk,encrypted.ref),/公开版本/);
const incomplete=await checkAssets({sdk:{...sdk,createTapeStore:()=>({check:async()=>({objects:1,servers:{'relay1.taperelay.com:443':{ok:false,missing:1}}}),repair:async()=>({})})},controller,film});assert.equal(incomplete.servers,null,'Incomplete repairs must not replace known resource server lists');
const bytes=new Uint8Array(1024*1024+16);bytes[0]=1;bytes[bytes.length-1]=2;
const plan=await planPublicFile(bytes,{name:'fallback.mp4',contentType:'video/mp4',withManifest:true});
const objects=new Map([...plan.indexObjects,plan.manifestObject].map(o=>[o.sha256,o.bytes]));
const chunkSize=plan.manifest.chunkSize;
for(const [i,hash] of plan.chunkHashes.entries())objects.set(hash,bytes.slice(i*chunkSize,(i+1)*chunkSize));
const requests=[];
const parallelReads=[];
let stalledRequestAborted=false;
const mockRelayFetch=async (input,{signal})=>{
 const url=new URL(input);const hash=url.pathname.split('/').at(-1);requests.push(url.host+url.pathname);
 if(url.hostname==='relay3.taperelay.com')return new Promise((_,reject)=>{
  signal.addEventListener('abort',()=>{stalledRequestAborted=true;reject(signal.reason);},{once:true});
 });
 if(url.hostname==='relay1.taperelay.com')return new Response('{"error":"not-found"}',{status:404,headers:{'Content-Type':'application/json'}});
 if(url.port==='4246')throw new TypeError('Simulated network failure');
 if(url.pathname==='/v1/info')return Response.json({});
 if(url.hostname==='relay2.taperelay.com'&&plan.chunkHashes.includes(hash)){
  parallelReads.push('request');
  await new Promise(resolve=>setTimeout(resolve,20));
  parallelReads.push('response');
 }
 if(url.hostname==='relay4.taperelay.com'&&hash===plan.chunkHashes.at(-1))return new Response('{"error":"not-found"}',{status:404,headers:{'Content-Type':'application/json'}});
 if(url.hostname==='relay5.taperelay.com'&&hash===plan.chunkHashes.at(-1)){
  const corrupt=new Uint8Array(objects.get(hash));corrupt[0]^=1;
  return new Response(corrupt);
 }
 return new Response(objects.get(hash));
};
const relaySdk={readObject,readFile,parseManifest,createStoreClient:options=>createStoreClient({...options,fetch:mockRelayFetch})};
const reader=await openRelayVideo(relaySdk,{manifest:plan.manifestObject.sha256,servers:['relay1.taperelay.com:4246','relay4.taperelay.com:4246','relay5.taperelay.com:4246']});
assert.deepEqual(await reader.read(0,16),bytes.slice(0,16),'Playable bytes survive missing replica and alternate port failover');
assert.equal(requests.filter(url=>url.startsWith('relay4.taperelay.com:4246/v1/objects/')).length,1,'Successful fallback port is reused for data');
const objectReadsBeforeProbe=requests.filter(url=>url.includes('/v1/objects/')).length;
assert.deepEqual(await reader.read(8,16),bytes.slice(8,16));
assert.equal(requests.filter(url=>url.includes('/v1/objects/')).length,objectReadsBeforeProbe,'Repeated probes reuse verified blocks and indexes');
await assert.rejects(()=>reader.read(chunkSize,bytes.length),/hash-mismatch/,'Neither alternate ports nor replica fallback accept corrupt bytes');
const parallelReader=await openRelayVideo(relaySdk,{manifest:plan.manifestObject.sha256,servers:['relay2.taperelay.com:443']});
assert.deepEqual(await parallelReader.read(chunkSize-16,chunkSize+16),bytes.slice(chunkSize-16,chunkSize+16));
assert.deepEqual(parallelReads,['request','request','response','response'],'A fragment spanning objects reads its blocks concurrently');
await assert.rejects(()=>parallelReader.read(-1,0),/范围/);
const originalFetch=globalThis.fetch;
try {
 globalThis.fetch=mockRelayFetch;
 const hedgedReader=await openRelayVideo({readObject,readFile,parseManifest,createStoreClient},{manifest:plan.manifestObject.sha256,servers:['relay3.taperelay.com:443','relay2.taperelay.com:443']});
 assert.equal(stalledRequestAborted,true,'A validated backup replica cancels a stalled startup request');
 assert.deepEqual(await hedgedReader.read(0,16),bytes.slice(0,16));
} finally { globalThis.fetch=originalFetch; }
const remembered=new Map();
const historyStorage={getItem:key=>remembered.get(key),setItem:(key,value)=>remembered.set(key,value)};
Object.defineProperty(globalThis,'sessionStorage',{value:historyStorage,configurable:true});
try{
 globalThis.fetch=mockRelayFetch;
 const measuredSdk={readObject,readFile,parseManifest,createStoreClient};
 const ref={manifest:plan.manifestObject.sha256,servers:['relay3.taperelay.com:443','relay2.taperelay.com:4246']};
 stalledRequestAborted=false;
 await openRelayVideo(measuredSdk,ref);
 assert.equal(stalledRequestAborted,true);
 requests.length=0;
 await openRelayVideo(measuredSdk,ref);
 assert.match(requests[0],/^relay2\.taperelay\.com\/v1\/objects\//,'The next reader starts with the fast node and its working HTTPS port');
 assert.ok(!requests.some(request=>request.startsWith('relay3.')),'A fast response avoids a second request');
}finally{globalThis.fetch=originalFetch;delete globalThis.sessionStorage;}

const cachedObjects=new Map();
const fakeCache={
 match:async key=>cachedObjects.has(key)?new Response(cachedObjects.get(key)):undefined,
 keys:async()=>[...cachedObjects.keys()],
 put:async(key,response)=>{cachedObjects.set(key,await response.arrayBuffer());},
 delete:async key=>cachedObjects.delete(key),
};
globalThis.caches={open:async()=>fakeCache};
globalThis.location=new URL('https://viewer.test/');
try{
 const ref={manifest:plan.manifestObject.sha256,servers:['relay2.taperelay.com:443']};
 const firstReader=await openRelayVideo(relaySdk,ref);
 assert.deepEqual(await firstReader.read(0,16),bytes.slice(0,16));
 for(let attempt=0;cachedObjects.size<3&&attempt<50;attempt++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(cachedObjects.size,3,'Startup persists the verified manifest, index and first block');
 requests.length=0;
 const replay=await openRelayVideo(relaySdk,ref);
 assert.deepEqual(await replay.read(0,16),bytes.slice(0,16));
 assert.deepEqual(requests,[],'Reopening a video reuses verified startup objects');
 const firstKey=[...cachedObjects.keys()].find(key=>key.endsWith(plan.chunkHashes[0]));
 cachedObjects.set(firstKey,new Uint8Array([255]).buffer);
 const corruptedReplay=await openRelayVideo(relaySdk,ref);
 assert.deepEqual(await corruptedReplay.read(0,16),bytes.slice(0,16));
 assert.equal(requests.filter(url=>url.endsWith(plan.chunkHashes[0])).length,1,'A corrupt cached block is fetched again from the relay');
 corruptedReplay.finishStartup();
 await corruptedReplay.read(chunkSize,bytes.length);
 assert.ok(![...cachedObjects.keys()].some(key=>key.endsWith(plan.chunkHashes.at(-1))),'Later blocks are excluded from startup caching');
 const hashes=Array.from({length:30},(_,index)=>index.toString(16).padStart(64,'0'));
 for(const hash of hashes)writeStartupCache(hash,new Uint8Array(1));
 for(let attempt=0;!cachedObjects.has('https://viewer.test/.youtape-cache/video/'+hashes.at(-1))&&attempt<50;attempt++){
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.equal(cachedObjects.size,24,'The persistent startup cache has a fixed entry cap');
 assert.ok(!cachedObjects.has(firstKey),'Older entries are evicted as new objects arrive');
}finally{delete globalThis.caches;delete globalThis.location;}
const progress=[];
const timedRead=relayObjectFetch(async (url,{signal})=>new Response(new ReadableStream({
 async pull(stream){
  await new Promise(resolve=>setTimeout(resolve,60));
  signal.throwIfAborted();
  stream.enqueue(new Uint8Array(128*1024));
  if(progress.length>=2)stream.close();
 },
}),{headers:{'content-length':String(384*1024)}}),{idleMs:140,onProgress:state=>progress.push(state.received)});
const slow=await timedRead('https://relay4.taperelay.com/v1/objects/'+plan.chunkHashes[0],{method:'GET'});
assert.equal((await slow.arrayBuffer()).byteLength,384*1024,'A progressing read may take longer than its idle deadline');
assert.deepEqual(progress,[131072,262144,393216]);
const failedRepair=await checkAssets({sdk:{...relaySdk,sessionAuth:()=>({}),createTapeStore:({client})=>({
 check:async()=>({objects:3,servers:{'relay1.taperelay.com:443':{ok:false,missing:1}}}),
 repair:async()=>{assert.deepEqual(await client.getObject('relay4.taperelay.com:4246',plan.manifestObject.sha256),plan.manifestObject.bytes);return {'relay1.taperelay.com:443':{repaired:0,failed:[plan.chunkHashes[0]],code:'quota-exceeded'}};},
})},controller,film});
assert.match(failedRepair.report,/缺 1.*失败 1.*quota-exceeded/);
const audio=Buffer.alloc(44+8000*8*2);audio.write('RIFF',0);audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(audio.length-44,40);
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.context().route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
 await page.route('https://media.test/**',route=>{const range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'');if(!range)return route.fulfill({contentType:'audio/wav',headers:{'Accept-Ranges':'bytes'},body:audio});const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),audio.length-1):audio.length-1;return route.fulfill({status:206,contentType:'audio/wav',headers:{'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${audio.length}`},body:audio.subarray(start,end+1)});});
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`const bytes=new TextEncoder().encode(${JSON.stringify(vtt)});window.testRelayReads=[];window.testVideoRanges=[];export const createStoreClient=()=>({});export const readObject=async(_client,_servers,hash)=>{window.testRelayReads.push(hash);return new Uint8Array();};export const parseManifest=()=>({size:bytes.length,chunkSize:65536});export const readFile=async(_client,_servers,_manifest,range)=>{if(!range)return bytes;window.testVideoRanges.push(range);return bytes.slice(range.start,range.end);};export const streamMedia=()=>{if(window.testManagedAttempts!==undefined&&++window.testManagedAttempts===1)throw new DOMException('The object is in an invalid state','InvalidStateError');return new Promise(()=>{});};`}));
 const privateFilm={...film,id:'encrypted-entry',title:'加密片源测试',video:'',relay:encrypted.ref,sources:[],subtitles:[]};
 await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});await page.evaluate(f=>localStorage.setItem('oyt-catalog-v1',JSON.stringify(f)),[{...film,image:'https://media.test/poster.png'},privateFilm]);
 await page.goto('http://127.0.0.1:5173/#/watch/media-test',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>document.querySelector('video')?.readyState>=1);
 await page.waitForFunction(()=>document.querySelector('track')?.readyState===2);
 assert.equal(await page.locator('#subtitle-select').inputValue(),'0');
 assert.equal(await page.locator('video').evaluate(v=>v.textTracks[0].mode),'showing');
 const rate=page.getByRole('combobox',{name:'播放倍速'});
 assert.equal(await rate.inputValue(),'1');
 await rate.selectOption('1.5');
 assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),1.5);
 assert.equal(await page.locator('video').evaluate(v=>v.textTracks[0].mode),'showing');
 await page.locator('video').evaluate(v=>{v.currentTime=4;});await page.locator('#quality-select').selectOption('720p');await page.waitForFunction(()=>document.querySelector('video').currentSrc.endsWith('/720.mp4')&&document.querySelector('video').readyState>=1&&document.querySelector('video').currentTime>=3.9,null,{timeout:10000}).catch(async e=>{console.log(await page.locator('video').evaluate(v=>({src:v.currentSrc,time:v.currentTime,duration:v.duration,ready:v.readyState,error:v.error?.message,status:document.querySelector('#player-status').textContent})));throw e;});assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),1.5);
 await page.locator('#subtitle-select').selectOption('-1');assert.equal(await page.locator('video').evaluate(v=>v.textTracks[0].mode),'disabled');
 await page.evaluate(()=>document.dispatchEvent(new Event('oyt-public-catalog')));
 assert.equal(await page.locator('#subtitle-select').inputValue(),'-1','Refreshing the catalog preserves a viewer’s manual caption choice');
 assert.equal(await rate.inputValue(),'1.5','Refreshing the catalog preserves the playback rate');
 await rate.selectOption('1');
 assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),1);
 assert.equal(await page.locator('video').evaluate(video=>video.textTracks[0].mode),'disabled');
 await page.goto('http://127.0.0.1:5173/admin.html#films',{waitUntil:'domcontentloaded'});await page.locator('[data-integrate=offline]').click();await page.locator('[data-edit=media-test]').click();await page.locator('[name=title]').fill('新片名');await page.locator('#film-form button[type=submit]').click();const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[0]);assert.equal(stored.sources.length,1);assert.equal(stored.subtitles.length,1);
 await page.goto('http://127.0.0.1:5173/admin.html#resources',{waitUntil:'domcontentloaded'});
 assert.equal(await page.locator('[data-tab=resources]').count(),0);
 await page.getByRole('heading',{name:'影片管理',exact:true}).waitFor();
 for(const id of ['media-test','encrypted-entry']){
  const toggle=page.locator('[data-film-resources='+id+']');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 }
 const listing=page.locator('[data-resource-card=media-test]'),encryptedListing=page.locator('[data-resource-card=encrypted-entry]');
 const dialog=page.locator('#confirm-dialog');
 await encryptedListing.locator('[data-remove-resource=original]').click();
 await dialog.getByRole('button',{name:'移除资源'}).click();
 await encryptedListing.getByText('暂无影片资源',{exact:true}).waitFor();
 assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[1])).relay,undefined);
 await listing.locator('[data-remove-resource=poster]').click();
 await page.keyboard.press('Escape');
 assert.equal(await listing.locator('[data-remove-resource=poster]').count(),1,'Escape must cancel even after a previous confirmed removal');
 for(const key of ['poster','subtitle:zh-CN']){
  const item=listing.locator('[data-remove-resource="'+key+'"]');
  await item.click();await dialog.getByRole('button',{name:'移除资源'}).click();await item.waitFor({state:'detached'});
 }
 const remaining=await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[0]);
 assert.equal(remaining.image,'');assert.deepEqual(remaining.subtitles,[]);assert.equal(remaining.video,film.video);
 await listing.locator('[data-manage-film-resources=media-test]').click();
 await page.waitForFunction(()=>document.activeElement.id==='editor-video-heading');
 const variant=page.locator('[data-remove-resource="source:720p"]');
 await variant.click();await dialog.getByRole('button',{name:'移除资源'}).click();await variant.waitFor({state:'detached'});
 assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[0])).sources.length,0);
 await page.clock.install();
 await page.evaluate(f=>localStorage.setItem('oyt-catalog-v1',JSON.stringify([f])),{...film,relay:ref});
 await page.goto('http://127.0.0.1:5173/#/film/media-test',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.testVideoRanges?.length);
 assert.deepEqual(await page.evaluate(()=>window.testVideoRanges),[{start:0,end:1}],'The detail page preloads the initial video object before the viewer clicks');
 await page.getByRole('link',{name:/立即观看|继续观看/}).click();
 await page.waitForFunction(()=>document.querySelector('#player-status')?.textContent.includes('索引和首段'));
 assert.deepEqual(await page.evaluate(()=>window.testRelayReads),[ref.manifest],'The watch page reuses the warmed manifest and leaves subtitles until the first frame');
 assert.equal(await page.locator('#player').evaluate(video=>{
  document.dispatchEvent(new Event('oyt-public-catalog'));
  return document.querySelector('#player')===video;
 }),true,'An unchanged catalog refresh keeps the current player');
 await page.clock.fastForward(26000);
 await page.locator('#retry-playback').waitFor({state:'visible'});
 assert.match(await page.locator('#player-status').textContent(),/首段准备超时/);
 await page.locator('#retry-playback').click();
 await page.waitForFunction(()=>document.querySelector('#player-status')?.textContent.includes('索引和首段'));
 assert.equal(await page.locator('#retry-playback').isVisible(),false);
 await page.evaluate(()=>{
  window.ManagedMediaSource=class {};
  window.testManagedAttempts=0;
  location.hash='/film/media-test';
 });
 await page.getByRole('link',{name:/立即观看|继续观看/}).click();
 await page.waitForFunction(()=>window.testManagedAttempts===2);
 assert.equal(await page.locator('#retry-playback').isVisible(),false,'A transient ManagedMediaSource error retries once without showing a playback error');
 assert.deepEqual(errors,[]);console.log('PASS: SRT conversion/upload, source schema, replica checks, media quality switch, subtitle display, resource management, stalled player retry.');
}finally{await browser.close();}
