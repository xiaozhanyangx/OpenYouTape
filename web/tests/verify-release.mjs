import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const relayMock=`
 export {zipSync} from './sdk.bundle.js?zip';
 export const createKernel=()=>({resolve:async()=>({status:'ok',holder:'0xowner'})});
 export const normalizeCircuitInput=s=>s;
 export const findCircuits=async()=>[{name:'123.2.0.tape'}];
 export const readDiscovery=async()=>{if(localStorage.getItem('test-relay-offline'))throw new Error('offline');return {status:'ok',serverNames:['a.example.com:443']};};
 export const createStoreClient=()=>({});
 export const readPointer=async()=>{
  if(localStorage.getItem('test-relay-wait'))await new Promise(resolve=>globalThis.resumeRelay=resolve);
  const version=Number(localStorage.getItem('test-relay-version')??8);
  globalThis.relayVersionRead=version;
  return {ok:true,conflict:false,signedBy:'holder',pointer:{kind:'manifest',version,target:'0x'+'a'.repeat(64)}};
 };
 const bytes=new TextEncoder().encode(JSON.stringify({version:1,films:[{id:'relay-film',title:'来自 TapeRelay 的影片',type:'短片',year:2026,length:12,status:'published'}]}));
 export const readObject=async()=>new Uint8Array();
 export const parseManifest=()=>({size:bytes.length});
 export const readFile=async()=>{globalThis.relayCatalogDownloaded=true;return bytes;};
`;
try{
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 await page.locator('[data-integrate=wallet-connect]').click();await page.getByRole('alert').filter({hasText:'未检测到浏览器钱包'}).waitFor();
 assert.equal(await page.locator('[data-integrate=wallet-connect]').isEnabled(),true,'Wallet failure retry');
 await page.locator('[data-integrate=offline]').click();await page.goto('http://127.0.0.1:5173/admin.html#publish',{waitUntil:'domcontentloaded'});if(await page.locator('[data-integrate=offline]').isVisible())await page.locator('[data-integrate=offline]').click();
 assert.equal(await page.locator('[data-integrate=zip]').count(),0);
 assert.equal(await page.getByRole('button',{name:'拉取已发布片库',exact:true}).isDisabled(),true);
 await page.locator('[data-tab=website]').click();
 await page.getByRole('heading',{name:'网站发布',exact:true}).waitFor();
 assert.equal(await page.locator('[data-integrate=plan]').isDisabled(),true);
 await page.getByRole('heading',{name:'静态网站部署',exact:true}).waitFor();
 assert.equal(await page.locator('[data-integrate=zip]').isVisible(),true);
 assert.equal(await page.getByRole('checkbox',{name:'包含管理后台'}).isChecked(),false);
 assert.equal(await page.getByLabel('API Token',{exact:true}).count(),0);
 const formerDeploymentEndpoint='/api/cloudflare/pages/deploy';
 assert.equal((await page.request.get('http://127.0.0.1:5173'+formerDeploymentEndpoint)).status(),404);
 assert.equal((await page.request.post('http://127.0.0.1:5173'+formerDeploymentEndpoint,{data:{}})).status(),405);
 await page.route('**/sdk.bundle.js',route=>route.request().resourceType()==='script'
  ?route.fulfill({contentType:'text/javascript',body:relayMock})
  :route.continue());
 await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});
 await page.reload({waitUntil:'domcontentloaded'});await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-load]').click();await page.locator('[data-integrate=discover]').click();await page.locator('#circuit-input').selectOption('123.2.0.tape');await page.locator('[data-integrate=offline]').click();
 await page.locator('#public-circuit').selectOption('123.2.0.tape');
 const fallbackPath='**/release-template/style.css';
 const fallback=route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><title>Hosting fallback</title></html>'});
 const downloads=[];
 const recordDownload=download=>downloads.push(download);
 page.on('download',recordDownload);
 await page.route(fallbackPath,fallback);
 await page.locator('[data-integrate=zip]').click();
 await page.locator('[data-release-feedback=zip]').getByText(/站点模板文件不完整/).waitFor();
 assert.equal(downloads.length,0,'An HTML fallback response never becomes an exported CSS file');
 page.off('download',recordDownload);
 await page.unroute(fallbackPath,fallback);
 const promise=page.waitForEvent('download',{timeout:15000});await page.locator('[data-integrate=zip]').click();const download=await promise;const bytes=await readFile(await download.path());const files=unzipSync(bytes);assert.deepEqual(Object.keys(files).sort(),['app.js','site-config.json','catalog.json','index.html','sdk.bundle.js','style.css'].sort());assert.ok(!new TextDecoder().decode(files['index.html']).includes('admin.html'));
 const config=JSON.parse(new TextDecoder().decode(files['site-config.json']));assert.deepEqual(config,{version:1,circuit:'123.2.0.tape',pointer:'catalog'});
 const snapshot=JSON.parse(new TextDecoder().decode(files['catalog.json']));
 assert.equal(snapshot.circuit,config.circuit);
 assert.equal(snapshot.relayVersion,8);
 assert.deepEqual(snapshot.films.map(film=>film.id),['relay-film']);
 for(const filename of Object.keys(files))assert.ok(!new TextDecoder().decode(files[filename]).includes('PRIVATE-DRAFT'));
 await page.evaluate(()=>localStorage.setItem('oyt-catalog-v1',JSON.stringify([{id:'private',title:'PRIVATE-DRAFT'}])));

 await page.getByRole('checkbox',{name:'包含管理后台'}).check();
 const combinedDownload=page.waitForEvent('download',{timeout:15000});
 await page.getByRole('button',{name:'下载含管理后台 ZIP'}).click();
 const combined=await combinedDownload;
 assert.equal(combined.suggestedFilename(),'YouTape-with-admin.zip');
 const packaged=unzipSync(await readFile(await combined.path()));
 const publicNames=Object.keys(files);
 const adminNames=['admin.html','admin.css','admin.js','index.html','app.js','style.css','sdk.bundle.js'];
 assert.deepEqual(Object.keys(packaged).sort(),[
  ...publicNames.map(name=>'viewer/'+name),
  ...adminNames.map(name=>'admin/'+name),
  ...publicNames.map(name=>'admin/release-template/'+name),
 ].sort());
 for(const path of publicNames){
  assert.deepEqual(packaged['viewer/'+path],files[path]);
  assert.deepEqual(packaged['admin/release-template/'+path],files[path]);
 }
 for(const bytes of Object.values(packaged))assert.ok(!new TextDecoder().decode(bytes).includes('PRIVATE-DRAFT'));

 const adminPage=await browser.newPage();
 try{
  const adminErrors=[];adminPage.on('pageerror',error=>adminErrors.push(error.message));
  await adminPage.route('https://youtape-admin.test/**',route=>{
   const path=new URL(route.request().url()).pathname.slice(1);
   const contentType=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.json')?'application/json':'text/javascript';
   const bytes=packaged['admin/'+path];
   return bytes?route.fulfill({contentType,body:Buffer.from(bytes)}):route.fulfill({status:404});
  });
  await adminPage.goto('https://youtape-admin.test/admin.html#website',{waitUntil:'domcontentloaded'});
  await adminPage.getByRole('button',{name:'连接钱包',exact:true}).waitFor();
  await adminPage.locator('[data-integrate=offline]').click();
  await adminPage.getByRole('heading',{name:'网站发布',exact:true}).waitFor();
  assert.equal(await adminPage.getByRole('checkbox',{name:'包含管理后台'}).isChecked(),false);
  const template=await adminPage.evaluate(()=>fetch('./release-template/site-config.json').then(response=>response.json()));
  assert.deepEqual(template,config);
  assert.deepEqual(adminErrors,[]);
 }finally{await adminPage.close();}

 await page.goto('http://127.0.0.1:5173/release-template/index.html',{waitUntil:'domcontentloaded'});await page.getByText(/尚未配置网站电路/).waitFor();assert.ok(!(await page.locator('main').textContent()).includes('PRIVATE-DRAFT'));
 await page.route('**/site-config.json',route=>route.fulfill({json:{version:1,circuit:'123.2.0.tape',pointer:'catalog'}}));
 await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'来自 TapeRelay 的影片',exact:true}).first().waitFor();assert.ok(!(await page.locator('main').textContent()).includes('PRIVATE-DRAFT'));
 await page.route('**/catalog.json',route=>route.fulfill({json:{...snapshot,relayVersion:9,films:[{...snapshot.films[0],title:'随网站发布的影片'}]}}));
 const embedded=page.getByRole('heading',{name:'随网站发布的影片',exact:true}).first();
 await page.evaluate(()=>localStorage.setItem('test-relay-wait','1'));
 await page.reload({waitUntil:'domcontentloaded'});
 await embedded.waitFor();
 await page.waitForFunction(()=>typeof globalThis.resumeRelay==='function');
 await page.evaluate(()=>globalThis.resumeRelay());
 await page.waitForFunction(()=>globalThis.relayVersionRead===8);
 assert.ok(await embedded.isVisible());
 assert.equal(await page.evaluate(()=>!!globalThis.relayCatalogDownloaded),false,'An older pointer does not download or replace the catalog');
 await page.evaluate(()=>{
  localStorage.removeItem('test-relay-wait');
  localStorage.setItem('test-relay-version','9');
 });
 await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>globalThis.relayVersionRead===9);
 assert.ok(await embedded.isVisible());
 assert.equal(await page.evaluate(()=>!!globalThis.relayCatalogDownloaded),false,'An equal version also keeps the shipped catalog');
 await page.evaluate(()=>localStorage.setItem('test-relay-version','10'));
 await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'来自 TapeRelay 的影片',exact:true}).first().waitFor();
 await page.evaluate(()=>localStorage.setItem('test-relay-offline','1'));
 await page.reload({waitUntil:'domcontentloaded'});await embedded.waitFor();
 await page.route('**/catalog.json',route=>route.fulfill({json:{...snapshot,relayVersion:9,films:[{...snapshot.films[0],id:'embedded-only'}]}}));
 const sharedUrl='http://127.0.0.1:5173/release-template/index.html#/film/relay-film';
 await page.evaluate(()=>{localStorage.removeItem('test-relay-offline');localStorage.setItem('test-relay-wait','1');});
 await page.goto(sharedUrl,{waitUntil:'domcontentloaded'});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'正在查找影片',exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'这个故事还未上架'}).count(),0);
 await page.waitForFunction(()=>typeof globalThis.resumeRelay==='function');
 await page.evaluate(()=>globalThis.resumeRelay());
 await page.getByRole('heading',{name:'来自 TapeRelay 的影片',exact:true}).waitFor();
 await page.goto('http://127.0.0.1:5173/release-template/index.html#/film/really-missing?check=1',{waitUntil:'domcontentloaded'});
 await page.evaluate(()=>{localStorage.removeItem('test-relay-wait');localStorage.setItem('test-relay-offline','1');});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'暂时无法确认影片',exact:true}).waitFor();
 await page.evaluate(()=>localStorage.removeItem('test-relay-offline'));
 await page.getByRole('button',{name:'重试查找'}).click();
 await page.getByRole('heading',{name:'这个故事还未上架',exact:true}).waitFor();
 assert.equal((await page.request.get('http://127.0.0.1:5173/server.mjs')).status(),404);assert.equal((await page.request.get('http://127.0.0.1:5173/node_modules/fflate/package.json')).status(),404);assert.deepEqual(errors,[]);console.log('PASS: wallet gate, public-only default ZIP, opt-in admin archive, standalone admin startup, and public catalog isolation.');
}finally{await browser.close();}
