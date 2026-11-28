import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from '@playwright/test';
import {generateKeyPair,planEncryptedFile,uploadToServers} from '@taperelay/client';
import {imageType} from '../shared/relay-posters.js';
import {uploadAsset} from '../shared/upload-asset.js';
import {validateCatalog,publicCatalog,catalogKey,defaults} from '../shared/catalog.js';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=';
const ref={manifest:'a'.repeat(64),account:'1.2.0.tape',servers:['relay1.taperelay.com:443']};
const legacyPair=generateKeyPair();
const legacyPlan=await planEncryptedFile(Buffer.from(png,'base64'),{name:'legacy.png',contentType:'image/png',from:ref.account,selfKey:legacyPair.publicKey});
const legacyRef={envelope:legacyPlan.envelope.sha256,account:ref.account,servers:ref.servers};
const transferKey=Buffer.from(legacyPlan.fileKey).toString('base64url');
const nodeObjects=[];
try{
 const relay={
  claim:async(server,auth,hashes)=>({claimed:[],missing:hashes}),
  upload:async(server,auth,bytes)=>{
   const sha256=createHash('sha256').update(bytes).digest('hex');
   nodeObjects.push(['test-relay-object:'+sha256,Buffer.from(bytes).toString('base64')]);
   return {sha256};
  },
 };
 await (await uploadToServers(relay,ref.servers,{},null,{plan:legacyPlan})).settled;
}finally{legacyPlan.dispose();legacyPair.secretKey.fill(0);}
assert.equal(imageType(Buffer.from(png,'base64')),'image/png');assert.throws(()=>imageType(new TextEncoder().encode('<svg/>')));
let uploaded;const controller={epoch:1,session:{},abort:new AbortController(),assert:async()=>ref};
const sdk={sessionAuth:()=>({}),createTapeStore:()=>({upload:async(file,options)=>{uploaded=options;return {manifest:ref.manifest,settled:Promise.resolve()};},check:async()=>({servers:{ok:true}})})};
await uploadAsset({sdk,controller,file:new File([Buffer.from(png,'base64')],'poster.png'),kind:'poster'});assert.equal(uploaded.contentType,'image/png');
await assert.rejects(()=>uploadAsset({sdk,controller,file:new File(['<svg/>'],'poster.svg'),kind:'poster'}));
assert.throws(()=>validateCatalog([{id:'x',title:'x',type:'短片',year:2026,length:10,posterRelay:{...ref,manifest:'bad'}}]));
const film={id:'poster-film',title:'海报测试',type:'旅行',year:2026,length:10,status:'published',featured:true,image:'',posterRelay:ref};assert.deepEqual(publicCatalog([film]).films[0].posterRelay,ref);
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const owner='0x'+'1'.repeat(40);
const key=catalogKey(ref.account),preview=`http://127.0.0.1:5173/?circuit=${ref.account}`;
try{
 await page.context().route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
 await page.addInitScript(({owner,key,films})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(films));window.ethereum={on(){},removeListener(){},async request({method}){if(method==='eth_chainId')return '0xc4';if(method==='eth_accounts'||method==='eth_requestAccounts')return [owner];throw new Error(method);}};},{owner,key,films:defaults.map((film,index)=>({...film,status:'published',featured:index===0,demo:true}))});
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`
 export {openEncryptedFileWithKey} from './sdk.bundle.js?real-encryption';
 import {readObject as readEncryptedObject} from './sdk.bundle.js?real-encryption';
 const bytes=Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0));
 const catalogHash='b'.repeat(64);
 const catalogBytes=()=>new TextEncoder().encode(localStorage.getItem('test-published-catalog'));
 export const createKernel=()=>({resolve:async()=>({status:'ok',holder:'${owner}',container:'${owner}'})});
 export const findCircuits=async()=>[{name:'1.2.0.tape'},{name:'123.2.0.tape'}];
 export const normalizeCircuitInput=s=>s.endsWith('.tape')?s:s+'.tape';
 export const readDiscovery=async()=>({status:'ok',primaryNames:['relay1.taperelay.com:443'],serverNames:['relay1.taperelay.com:443']});
 export const eip1193Wallet=()=>({});
 export const authorizeSession=async({account})=>({account,privateKey:new Uint8Array([9]),delegation:{},expires:Date.now()/1000+3600});
 export const delegationSigner=()=>'${owner}';
 export const sessionAuth=()=>({});
 export const createTapeStore=()=>({
  async upload(file,{onProgress,signal}={}){
   globalThis.testUploadCalls=(globalThis.testUploadCalls||0)+1;
   if(globalThis.testHoldUpload){
    onProgress({server:'relay2.taperelay.com:4246',done:6,total:30});
    onProgress({server:'relay1.taperelay.com:443',done:10,total:30});
    await new Promise(resolve=>globalThis.finishTestUpload=resolve);
    globalThis.testHoldUpload=false;
    onProgress({server:'relay2.taperelay.com:4246',done:30,total:30});
   }
   if(globalThis.testFailUpload){
    globalThis.testFailUpload=false;
    throw Object.assign(new Error('节点暂时无法上传'),{settled:new Promise(resolve=>globalThis.finishFailedUpload=resolve)});
   }
   if(globalThis.testCancelUpload){
    globalThis.testCancelUpload=false;
    onProgress({server:'relay2.taperelay.com:4246',done:15,total:30});
    await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
   }
   localStorage.setItem('test-public-bytes',btoa(Array.from(new Uint8Array(await file.arrayBuffer()),char=>String.fromCharCode(char)).join('')));
   return {manifest:'${ref.manifest}',settled:Promise.resolve()};
  },
  async check(){
   if(globalThis.testHoldCheck){
    await new Promise(resolve=>globalThis.finishTestCheck=resolve);
    globalThis.testHoldCheck=false;
   }
   return {servers:{'relay1.taperelay.com:443':{ok:true,missing:0}}};
  },
 });
 export const createStoreClient=()=>({
  claim:async(_server,_auth,hashes)=>({claimed:[],missing:hashes}),
  async upload(_server,_auth,data){
   const digest=await crypto.subtle.digest('SHA-256',data);
   const sha256=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   localStorage.setItem('test-relay-object:'+sha256,btoa(Array.from(data,byte=>String.fromCharCode(byte)).join('')));
   return {sha256};
  },
  async getObject(_server,sha256){
   const data=localStorage.getItem('test-relay-object:'+sha256);
   if(!data)throw new Error('Missing test object');
   return Uint8Array.from(atob(data),char=>char.charCodeAt(0));
  },
 });
 export const readObject=async(client,servers,hash,options)=>{
  if(hash==='${ref.manifest}'){
   globalThis.testPosterReads=(globalThis.testPosterReads||0)+1;
   return new TextEncoder().encode(hash);
  }
  return hash===catalogHash?new TextEncoder().encode(hash):readEncryptedObject(client,servers,hash,options);
 };
 export const parseManifest=text=>text===catalogHash?{size:catalogBytes().length,catalog:true}:{size:bytes.length};
 export const readFile=async(_client,_servers,manifest)=>manifest.catalog?catalogBytes():bytes;
 export const readPointer=async()=>({ok:true,conflict:false,signedBy:'holder',pointer:{kind:'manifest',version:1,target:'0x'+catalogHash}});
 `}));
 await page.goto(preview,{waitUntil:'domcontentloaded'});
 const initialCatalog=await page.evaluate(({key,film})=>{
  const previous=localStorage.getItem(key);
  localStorage.setItem(key,JSON.stringify([film]));
  return previous;
 },{key,film});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('.hero-image')?.naturalWidth===1);
 assert.equal(await page.evaluate(()=>globalThis.testPosterReads),1);
 await page.waitForFunction(async manifest=>!!await (await caches.open('youtape-posters-v1')).match('/.youtape-cache/posters/'+manifest),ref.manifest);
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('.hero-image')?.naturalWidth===1);
 assert.equal(await page.evaluate(()=>globalThis.testPosterReads||0),0,'Reloads use the stored poster without reading the node');
 await page.evaluate(({key,initialCatalog})=>localStorage.setItem(key,initialCatalog),{key,initialCatalog});
 console.log('PASS: viewer posters persist across reloads.');
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-load]').click();await page.locator('[data-integrate=discover]').click();await page.locator('#circuit-input').selectOption('1.2.0.tape');await page.locator('[data-integrate=connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 const posterFile={name:'poster.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 await page.goto('http://127.0.0.1:5173/admin.html#films',{waitUntil:'domcontentloaded'});
 await page.locator('[data-action=new]').click();
 await page.locator('#resource-video-quality').selectOption('720p');
 await page.locator('#resource-video-file').setInputFiles({name:'fixture.mp4',mimeType:'video/mp4',buffer:Buffer.from('video fixture')});
 await page.locator('#resource-poster-file').setInputFiles(posterFile);
 await page.locator('[data-upload-resource=poster]').click();
 await page.waitForFunction(()=>document.activeElement?.name==='title');
 assert.match(page.url(),/#films\/new$/);
 await page.locator('[name=title]').fill('连续编辑测试');
 await page.locator('[name=id]').fill('create-with-media');
 assert.equal(await page.locator('#resource-poster-file').evaluate(input=>input.files[0]?.name),posterFile.name);
 await page.locator('[data-upload-resource=poster]').click();
 await page.locator('#poster-resource-status').filter({hasText:'上传完成'}).waitFor();
 assert.match(page.url(),/#films\/edit\/create-with-media$/);
 assert.equal(await page.locator('#resource-video-file').evaluate(input=>input.files[0]?.name),'fixture.mp4');
 const videoUpload=page.locator('[data-upload-resource=video]');
 const videoProgress=page.locator('#video-resource-progress');
 const callsBefore=await page.evaluate(()=>{window.testHoldUpload=true;window.testHoldCheck=true;return window.testUploadCalls;});
 await videoUpload.click();
 await videoProgress.getByText('20% · 6/30',{exact:true}).waitFor();
 const relay2=videoProgress.getByRole('progressbar',{name:'relay2.taperelay.com:4246 上传进度'});
 assert.equal(await relay2.getAttribute('value'),'6');
 assert.equal(await relay2.getAttribute('max'),'30');
 assert.equal(await videoProgress.getByRole('progressbar').count(),2);
 assert.equal(await page.locator('[data-upload-resource]:enabled').count(),0);
 await videoUpload.dispatchEvent('click');
 assert.equal(await page.evaluate(()=>window.testUploadCalls),callsBefore+1);
 await page.getByRole('button',{name:'返回影片列表',exact:true}).click();
 await page.locator('[data-edit=create-with-media]').click();
 await videoProgress.getByText('20% · 6/30',{exact:true}).waitFor();
 assert.equal(await videoUpload.isDisabled(),true);
 await page.evaluate(()=>window.finishTestUpload());
 await page.locator('#video-resource-status').filter({hasText:'正在核对节点副本'}).waitFor();
 assert.equal(await videoUpload.isDisabled(),true,'Upload stays disabled until replica checks finish');
 await page.waitForFunction(()=>typeof window.finishTestCheck==='function');
 await page.evaluate(()=>window.finishTestCheck());
 await page.locator('#video-resource-status').filter({hasText:'上传完成'}).waitFor();
 assert.equal(await videoUpload.isEnabled(),true);
 assert.equal(await videoProgress.isVisible(),false);
 await page.locator('#resource-video-file').setInputFiles({name:'retry.mp4',mimeType:'video/mp4',buffer:Buffer.from('retry fixture')});
 await page.evaluate(()=>window.testFailUpload=true);
 await videoUpload.click();
 await page.waitForFunction(()=>typeof window.finishFailedUpload==='function');
 assert.equal(await videoUpload.isDisabled(),true,'Pending SDK retries must settle before enabling upload');
 await page.evaluate(()=>window.finishFailedUpload());
 await page.locator('#video-resource-status').filter({hasText:'节点暂时无法上传'}).waitFor();
 assert.equal(await videoUpload.isEnabled(),true);
 await page.evaluate(()=>window.testCancelUpload=true);
 await videoUpload.click();
 await videoProgress.getByText('50% · 15/30',{exact:true}).waitFor();
 await videoProgress.getByRole('button',{name:'取消上传',exact:true}).click();
 await page.locator('#video-resource-status').filter({hasText:'已取消上传'}).waitFor();
 assert.equal(await videoUpload.isEnabled(),true);
 assert.equal(await page.locator('#resource-video-file').evaluate(input=>input.files[0]?.name),'retry.mp4');
 await page.locator('#resource-subtitle-file').setInputFiles({name:'fixture.srt',mimeType:'text/plain',buffer:Buffer.from('1\n00:00:00,000 --> 00:00:02,000\n字幕\n')});
 await page.locator('[data-upload-resource=subtitle]').click();
 await page.locator('#subtitle-resource-status').filter({hasText:'上传完成'}).waitFor();
 const draft=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).find(f=>f.id==='create-with-media'),key);
 assert.equal(draft.status,'draft');
 assert.deepEqual(draft.posterRelay,ref);
 assert.deepEqual(draft.sources[0].relay,ref);
 assert.deepEqual(draft.subtitles[0].relay,ref);
 await page.getByRole('button',{name:'返回影片列表',exact:true}).click();
 await page.locator('[data-edit=mountains]').click();
 assert.ok((await page.locator('#resource-poster-file').getAttribute('accept')).includes('image/png'));
 assert.equal(await page.locator('[data-upload-resource=poster]').isDisabled(),true);
 await page.locator('#resource-poster-file').setInputFiles(posterFile);
 await page.getByRole('heading',{name:'待上传预览'}).waitFor();
 await page.waitForFunction(()=>document.querySelector('#poster-preview img')?.naturalWidth===1);
 await page.getByRole('button',{name:'取消选择'}).click();
 await page.getByRole('heading',{name:'当前海报'}).waitFor();
 assert.equal(await page.locator('[data-upload-resource=poster]').isDisabled(),true);
 await page.locator('#resource-poster-file').setInputFiles(posterFile);
 await page.locator('[data-upload-resource=poster]').click();await page.waitForFunction(()=>document.querySelector('#poster-resource-status').textContent.includes('上传完成'));
 const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);assert.deepEqual(saved.find(f=>f.id==='mountains').posterRelay,ref);
 await page.locator('#poster-preview img[data-poster-state=ready]').waitFor();await page.locator('[name=title]').fill('新标题');await page.locator('#film-form button[type=submit]').click();assert.ok((await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).find(f=>f.id==='mountains').posterRelay);
 await page.goto(preview,{waitUntil:'domcontentloaded'});await page.locator('.hero-image[data-poster-state=ready]').waitFor();assert.match(await page.locator('.hero-image').getAttribute('src'),/^blob:/);assert.ok(await page.locator('.hero-image').evaluate(img=>img.complete&&img.naturalWidth>0));
 await page.goto(preview+'#/library',{waitUntil:'domcontentloaded'});await page.locator('[data-relay-poster=mountains][data-poster-state=ready]').waitFor();
 await page.goto(preview+'#/film/mountains',{waitUntil:'domcontentloaded'});await page.locator('.detail-hero[data-poster-state=ready]').waitFor();assert.ok((await page.locator('.detail-hero').getAttribute('style')).includes('blob:'));
 await page.goto(preview+'#/watch/mountains',{waitUntil:'domcontentloaded'});await page.locator('video[data-poster-state=ready]').waitFor();assert.match(await page.locator('video').getAttribute('poster'),/^blob:/);
 const encryptedFilm={...saved.find(f=>f.id==='mountains'),posterRelay:legacyRef};
 const release='http://127.0.0.1:5173/release-template/index.html';
 const transferLink=`tape://${ref.account}/#/watch/mountains?k=${legacyRef.envelope}.${transferKey}`;
 await page.evaluate(catalog=>localStorage.setItem('test-published-catalog',JSON.stringify(catalog)),publicCatalog([encryptedFilm]));
 await page.route('**/site-config.json',route=>route.fulfill({json:{version:1,circuit:ref.account,pointer:'catalog'}}));
 await page.goto(release+'#/film/mountains',{waitUntil:'domcontentloaded'});
 await page.getByText('海报等待发布公开版本。',{exact:true}).waitFor();
 await page.locator('.detail-hero[data-poster-state=locked]').waitFor();
 await page.goto(release+new URL(transferLink).hash,{waitUntil:'domcontentloaded'});
 await page.locator('video[data-poster-state=locked]').waitFor();

 await page.addInitScript(({nodeObjects,key,encryptedFilm})=>{
  if(location.hostname!=='localhost')return;
  if(!localStorage.getItem('test-legacy-fixture')){
   localStorage.setItem(key,JSON.stringify([encryptedFilm]));
   localStorage.setItem('test-legacy-fixture','1');
  }
  for(const [name,value] of nodeObjects)localStorage.setItem(name,value);
 },{nodeObjects,key,encryptedFilm});
 await page.goto('http://localhost:5173/admin.html#films',{waitUntil:'domcontentloaded'});
 await page.locator('[data-integrate=wallet-connect]').click();
 await page.locator('[data-integrate=mode-manual]').click();
 await page.locator('#manual-circuit').fill(ref.account);
 await page.locator('[data-integrate=manual-connect]').click();
 await page.locator('.access-wall').waitFor({state:'hidden'});
 await page.locator('[data-integrate=catalog]').click();
 await page.locator('[data-release-feedback=catalog]').filter({hasText:'请先转为公开或下架'}).waitFor();
 await page.locator('[data-edit=mountains]').click();
 await page.getByText('这张旧版海报待转为公开',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-encrypt-resource], [data-copy-private-film]').count(),0);
 await page.getByRole('button',{name:'查看公开转换',exact:true}).click();
 const input=page.locator('#legacy-media-url'),convert=page.getByRole('button',{name:'转为公开',exact:true});
 const dialog=page.getByRole('dialog');
 await input.fill(transferLink.replace(transferKey,'A'.repeat(43)));
 await convert.click();
 await dialog.getByRole('button',{name:'确认公开',exact:true}).click();
 await page.locator('#legacy-media-status').filter({hasText:'密钥与文件不匹配'}).waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('test-public-bytes')),null);
 await input.fill(transferLink);
 await convert.click();
 await dialog.getByRole('button',{name:'确认公开',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#poster-preview img')?.naturalWidth===1);
 assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0].posterRelay,key),ref);
 assert.equal(await page.evaluate(()=>localStorage.getItem('test-public-bytes')),png,'The public replacement contains the original poster bytes');
 assert.equal(await input.inputValue(),'');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#poster-preview img')?.naturalWidth===1);
 assert.equal(await page.getByText('旧版资源待转公开',{exact:true}).isVisible(),false);
 await page.evaluate(catalog=>localStorage.setItem('test-published-catalog',JSON.stringify(catalog)),publicCatalog([{...encryptedFilm,posterRelay:ref}]));
 await page.goto('http://localhost:5173/release-template/index.html#/film/mountains',{waitUntil:'domcontentloaded'});
 await page.locator('.detail-hero[data-poster-state=ready]').waitFor();
 await page.goto('http://127.0.0.1:5173/admin.html#films/edit/mountains',{waitUntil:'domcontentloaded'});
 await page.locator('#film-duration').waitFor();
 // A single VP8 frame in a WebM container with a duration of 10.2 seconds.
 const webm='GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZ0CJFUmpZqAq17GDD0JARImIQMPsAAAAAABNgIRUZXN0V0GEVGVzdBZUrmubrpnXgQFzxYEBg4EBhoVWX1ZQOOCGsIEguoEgH0O2db/ngQCjuoEAAIAQAwCdASogACAAPtFiqk+oJaOiKAgBABoJZQDM0BanFAAA/uQBds19hiT9eqWuUWS14CAAAAA=';
 const videoFile={name:'duration.webm',mimeType:'video/webm',buffer:Buffer.from(webm,'base64')};
 await page.locator('#duration-video-file').setInputFiles(videoFile);
 await page.locator('#film-duration-status').filter({hasText:'0.2 分钟'}).waitFor();
 assert.equal(await page.locator('#film-duration').inputValue(),'0.2');

 await page.locator('#resource-video-quality').selectOption('720p');
 await page.locator('#resource-video-file').setInputFiles(videoFile);
 await page.locator('[data-upload-resource=video]').click();
 await page.locator('#video-resource-status').filter({hasText:'上传完成'}).waitFor();
 const storedLength=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).find(f=>f.id==='mountains').length,key);
 assert.equal(await storedLength(),encryptedFilm.length,'Alternate quality leaves the film duration intact');
 await page.locator('#resource-video-quality').selectOption('original');
 await page.locator('#resource-video-file').setInputFiles(videoFile);
 await page.locator('#resource-video-duration').filter({hasText:'检测到 0.2 分钟'}).waitFor();
 await page.locator('[data-upload-resource=video]').click();
 await page.locator('#video-resource-status').filter({hasText:'已保存时长 0.2 分钟'}).waitFor();
 assert.equal(await storedLength(),0.2);
 await page.locator('#editor-poster-heading').scrollIntoViewIfNeeded();
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Poster editor fits a mobile viewport');
 await page.screenshot({path:'screenshots/poster-editor-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1000});
 await page.screenshot({path:'screenshots/poster-editor-desktop.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS: public-only uploads, legacy poster conversion, playback without keys and real WebM duration detection.');
}finally{await browser.close();}
