import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {subtitleText,sourcesOf} from '../shared/media.js';
import {validateCatalog,publicCatalog} from '../shared/catalog.js';
import {uploadAsset} from '../shared/upload-asset.js';
import {removeAsset,checkAssets} from '../apps/admin/resources.js';
import {openRelayVideo,relayObjectFetch} from '../shared/relay-read.js';
import {planPublicFile,readObject,readFile,parseManifest} from '@taperelay/client';
import {createStoreClient} from '@tapestore/client';
const ref={manifest:'b'.repeat(64),account:'1.2.0.tape',servers:['relay1.taperelay.com:443']};
const srt='1\n00:00:00,000 --> 00:00:05,000\n你好 OpenYouTape\n';const vtt=subtitleText(srt);assert.match(vtt,/^WEBVTT/);assert.match(vtt,/00:00:05\.000/);assert.throws(()=>subtitleText('not subtitles'));
const film={id:'media-test',title:'多清晰度测试',type:'短片',year:2026,length:1,status:'published',video:'https://media.test/original.mp4',sources:[{id:'720p',label:'720p',video:'https://media.test/720.mp4'}],subtitles:[{lang:'zh-CN',label:'简体中文',relay:ref}]};
assert.equal(sourcesOf(film).length,2);assert.deepEqual(publicCatalog([film]).films[0].subtitles,film.subtitles);assert.throws(()=>validateCatalog([{...film,sources:[...film.sources,...film.sources]}]));assert.equal(removeAsset(film,'source:720p').sources.length,0);assert.equal(removeAsset(film,'subtitle:zh-CN').subtitles.length,0);
let uploaded;const controller={epoch:1,session:{},abort:new AbortController(),assert:async()=>ref};const sdk={createStoreClient:()=>({}),sessionAuth:()=>({}),createTapeStore:()=>({upload:async(file,options)=>{uploaded={name:file.name,text:await file.text(),options};return {manifest:ref.manifest,settled:Promise.resolve()};},check:async()=>({objects:1,servers:{'relay1.taperelay.com:443':{ok:true,missing:0}}})})};
await uploadAsset({sdk,controller,file:new File([srt],'zh.srt'),kind:'subtitle'});assert.equal(uploaded.name,'zh.vtt');assert.equal(uploaded.options.contentType,'text/vtt');assert.match(uploaded.text,/WEBVTT/);const replicas=await checkAssets({sdk,controller,film});assert.match(replicas.report,/简体中文/);assert.deepEqual(replicas.servers,ref.servers);
const incomplete=await checkAssets({sdk:{...sdk,createTapeStore:()=>({check:async()=>({objects:1,servers:{'relay1.taperelay.com:443':{ok:false,missing:1}}}),repair:async()=>({})})},controller,film});assert.equal(incomplete.servers,null,'Incomplete repairs must not replace known resource server lists');
const bytes=new Uint8Array(1024*1024+16);bytes[0]=1;bytes[bytes.length-1]=2;
const plan=await planPublicFile(bytes,{name:'fallback.mp4',contentType:'video/mp4',withManifest:true});
const objects=new Map([...plan.indexObjects,plan.manifestObject].map(o=>[o.sha256,o.bytes]));
const chunkSize=plan.manifest.chunkSize;
for(const [i,hash] of plan.chunkHashes.entries())objects.set(hash,bytes.slice(i*chunkSize,(i+1)*chunkSize));
const requests=[];
const relaySdk={readObject,readFile,parseManifest,createStoreClient:options=>createStoreClient({...options,fetch:async input=>{
 const url=new URL(input);const hash=url.pathname.split('/').at(-1);requests.push(url.host+url.pathname);
 if(url.hostname==='relay1.taperelay.com')return new Response('{"error":"not-found"}',{status:404,headers:{'Content-Type':'application/json'}});
 if(url.port==='4246')throw new TypeError('Simulated network failure');
 if(url.pathname==='/v1/info')return Response.json({});
 if(url.hostname==='relay4.taperelay.com'&&hash===plan.chunkHashes.at(-1))return new Response('{"error":"not-found"}',{status:404,headers:{'Content-Type':'application/json'}});
 if(url.hostname==='relay5.taperelay.com'&&hash===plan.chunkHashes.at(-1)){
  const corrupt=new Uint8Array(objects.get(hash));corrupt[0]^=1;
  return new Response(corrupt);
 }
 return new Response(objects.get(hash));
}})};
const reader=await openRelayVideo(relaySdk,{manifest:plan.manifestObject.sha256,servers:['relay1.taperelay.com:4246','relay4.taperelay.com:4246','relay5.taperelay.com:4246']});
assert.deepEqual(await reader.read(0,16),bytes.slice(0,16),'Playable bytes survive missing replica and alternate port failover');
assert.equal(requests.filter(url=>url.startsWith('relay4.taperelay.com:4246/v1/objects/')).length,1,'Successful fallback port is reused for data');
const objectReadsBeforeProbe=requests.filter(url=>url.includes('/v1/objects/')).length;
assert.deepEqual(await reader.read(8,16),bytes.slice(8,16));
assert.equal(requests.filter(url=>url.includes('/v1/objects/')).length,objectReadsBeforeProbe,'Repeated probes reuse verified blocks and indexes');
await assert.rejects(()=>reader.read(chunkSize,bytes.length),/hash-mismatch/,'Neither alternate ports nor replica fallback accept corrupt bytes');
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
 await page.route('https://media.test/**',route=>{const range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'');if(!range)return route.fulfill({contentType:'audio/wav',headers:{'Accept-Ranges':'bytes'},body:audio});const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),audio.length-1):audio.length-1;return route.fulfill({status:206,contentType:'audio/wav',headers:{'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${audio.length}`},body:audio.subarray(start,end+1)});});
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`const bytes=new TextEncoder().encode(${JSON.stringify(vtt)});export const createStoreClient=()=>({});export const readObject=async()=>new Uint8Array();export const parseManifest=()=>({size:bytes.length});export const readFile=async()=>bytes;`}));
 await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});await page.evaluate(f=>localStorage.setItem('oyt-catalog-v1',JSON.stringify([f])),film);
 await page.goto('http://127.0.0.1:5173/#/watch/media-test',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>document.querySelector('video')?.readyState>=1);
 await page.locator('video').evaluate(v=>{v.currentTime=4;v.playbackRate=1.5;});await page.locator('#quality-select').selectOption('720p');await page.waitForFunction(()=>document.querySelector('video').currentSrc.endsWith('/720.mp4')&&document.querySelector('video').readyState>=1&&document.querySelector('video').currentTime>=3.9,null,{timeout:10000}).catch(async e=>{console.log(await page.locator('video').evaluate(v=>({src:v.currentSrc,time:v.currentTime,duration:v.duration,ready:v.readyState,error:v.error?.message,status:document.querySelector('#player-status').textContent})));throw e;});assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),1.5);
 await page.locator('#subtitle-select').selectOption('0');await page.waitForFunction(()=>document.querySelector('track')?.readyState===2);assert.equal(await page.locator('video').evaluate(v=>v.textTracks[0].mode),'showing');await page.locator('#subtitle-select').selectOption('-1');assert.equal(await page.locator('video').evaluate(v=>v.textTracks[0].mode),'disabled');
 await page.goto('http://127.0.0.1:5173/admin.html#films',{waitUntil:'domcontentloaded'});await page.locator('[data-integrate=offline]').click();await page.locator('[data-edit=media-test]').click();await page.locator('[name=title]').fill('新片名');await page.locator('#film-form button[type=submit]').click();const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[0]);assert.equal(stored.sources.length,1);assert.equal(stored.subtitles.length,1);
 await page.goto('http://127.0.0.1:5173/admin.html#resources',{waitUntil:'domcontentloaded'});await page.locator('[data-edit=media-test]').click();await page.locator('[data-editor-tab=video]').click();await page.locator('[data-remove-resource="source:720p"]').click();assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('oyt-catalog-v1'))[0])).sources.length,0);
 assert.deepEqual(errors,[]);console.log('PASS: SRT conversion/upload, source schema, replica checks, real media quality switch with position/rate restore, subtitle display/off, resource preservation and removal.');
}finally{await browser.close();}
