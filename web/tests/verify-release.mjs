import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 await page.locator('[data-integrate=wallet-connect]').click();await page.getByRole('alert').filter({hasText:'未检测到浏览器钱包'}).waitFor();
 assert.equal(await page.locator('[data-integrate=wallet-connect]').isEnabled(),true,'Wallet failure retry');
 await page.locator('[data-integrate=offline]').click();await page.goto('http://127.0.0.1:5173/admin.html#publish',{waitUntil:'domcontentloaded'});if(await page.locator('[data-integrate=offline]').isVisible())await page.locator('[data-integrate=offline]').click();
 await page.locator('[data-integrate=plan]').click();await page.waitForFunction(()=>/先重新登录|授权已失效/.test(document.querySelector('#integration-status').textContent));if(await page.locator('[data-integrate=offline]').isVisible())await page.locator('[data-integrate=offline]').click();
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`export {zipSync} from './sdk.bundle.js?zip';export const createKernel=()=>({resolve:async()=>({status:'ok',holder:'0xowner'})});export const normalizeCircuitInput=s=>s;export const findCircuits=async()=>[{name:'123.2.0.tape'}];`}));
 await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});
 await page.reload({waitUntil:'domcontentloaded'});await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-load]').click();await page.locator('[data-integrate=discover]').click();await page.locator('#circuit-input').selectOption('123.2.0.tape');await page.locator('[data-integrate=offline]').click();
 await page.locator('#public-circuit').selectOption('123.2.0.tape');
 const promise=page.waitForEvent('download',{timeout:15000});await page.locator('[data-integrate=zip]').click();const download=await promise;const bytes=await readFile(await download.path());const files=unzipSync(bytes);assert.deepEqual(Object.keys(files).sort(),['app.js','site-config.json','index.html','sdk.bundle.js','style.css'].sort());assert.ok(!new TextDecoder().decode(files['index.html']).includes('admin.html'));
 const config=JSON.parse(new TextDecoder().decode(files['site-config.json']));assert.deepEqual(config,{version:1,circuit:'123.2.0.tape',pointer:'catalog'});
 for(const filename of Object.keys(files))assert.ok(!new TextDecoder().decode(files[filename]).includes('PRIVATE-DRAFT'));
 await page.evaluate(()=>localStorage.setItem('oyt-catalog-v1',JSON.stringify([{id:'private',title:'PRIVATE-DRAFT'}])));
 await page.goto('http://127.0.0.1:5173/release-template/index.html',{waitUntil:'domcontentloaded'});await page.getByText(/尚未配置网站电路/).waitFor();assert.ok(!(await page.locator('main').textContent()).includes('PRIVATE-DRAFT'));
 await page.route('**/site-config.json',route=>route.fulfill({json:{version:1,circuit:'123.2.0.tape',pointer:'catalog'}}));
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`const bytes=new TextEncoder().encode(JSON.stringify({version:1,films:[{id:'relay-film',title:'来自 TapeRelay 的影片',type:'短片',year:2026,length:12,status:'published'}]}));export const createKernel=()=>({resolve:async()=>({status:'ok',holder:'0xowner'})});export const readDiscovery=async()=>({status:'ok',serverNames:['a.example.com:443']});export const createStoreClient=()=>({});export const readPointer=async()=>({ok:true,conflict:false,signedBy:'holder',pointer:{kind:'manifest',target:'0x'+'a'.repeat(64)}});export const readObject=async()=>new Uint8Array();export const parseManifest=()=>({size:bytes.length});export const readFile=async()=>bytes;`}));
 await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'来自 TapeRelay 的影片',exact:true}).first().waitFor();assert.ok(!(await page.locator('main').textContent()).includes('PRIVATE-DRAFT'));
 assert.equal((await page.request.get('http://127.0.0.1:5173/server.mjs')).status(),404);assert.equal((await page.request.get('http://127.0.0.1:5173/node_modules/fflate/package.json')).status(),404);assert.deepEqual(errors,[]);console.log('PASS: missing-wallet retry, remote operation gated, ZIP allowlist, no admin or draft release, public catalog isolation, local static file allowlist.');
}finally{await browser.close();}
