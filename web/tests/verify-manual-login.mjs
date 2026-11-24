import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
const owner='0x'+'1'.repeat(40),container='0x'+'2'.repeat(40);
try{
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`
 export const createKernel=()=>({resolve:async()=>({status:globalThis.testStatus||'ok',chainId:196,cpu:0,tokenId:123,holder:globalThis.testHolder||'${owner}',container:'${container}'})});
 export const normalizeCircuitInput=s=>s.startsWith('0x')?null:s.endsWith('.tape')?s:s+'.tape';export const circuitOfResolved=r=>r.tokenId+'.2.'+r.cpu+'.tape';
 export const findCircuits=async()=>{throw new Error('Unexpected scan');};
 export const eip1193Wallet=()=>({});export const readDiscovery=async()=>({status:'ok',primaryNames:['a.example.com:443'],serverNames:['a.example.com:443']});
 export const authorizeSession=async()=>{globalThis.signatures=(globalThis.signatures||0)+1;return {privateKey:new Uint8Array([9]),delegation:{},expires:Date.now()/1000+3600};};export const delegationSigner=()=>'${owner}';`}));
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(owner=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':[owner]};},owner);
 await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-manual]').click();await page.getByLabel('电路编号 / 容器地址',{exact:true}).fill('123.2.0');await page.locator('[data-integrate=manual-connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>signatures),1);
 await page.locator('[data-integrate=lock]').click();await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-manual]').click();await page.locator('#manual-circuit').fill(container);await page.locator('[data-integrate=manual-connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>localStorage.getItem('oyt-circuit')),'123.2.0.tape');
 await page.locator('[data-integrate=lock]').click();await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-manual]').click();await page.locator('#manual-circuit').fill('0x123');await page.locator('[data-integrate=manual-connect]').click();await page.getByRole('alert').filter({hasText:'请输入'}).waitFor();assert.equal(await page.evaluate(()=>signatures),2);
 await page.evaluate(()=>window.testHolder='0x'+'3'.repeat(40));await page.locator('#manual-circuit').fill(container);await page.locator('[data-integrate=manual-connect]').click();await page.getByRole('alert').filter({hasText:'不是此电路持有人'}).waitFor();assert.equal(await page.evaluate(()=>signatures),2);
 await page.evaluate(owner=>{window.testHolder=owner;window.testStatus='unpaid';},owner);await page.locator('[data-integrate=manual-connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>signatures),3);assert.match(await page.locator('#integration-status').textContent(),/网站访问费尚未生效/);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.locator('.access-wall').evaluate(el=>el.scrollWidth<=el.clientWidth));assert.deepEqual(errors,[]);
 console.log('PASS: direct ID/container login skips scanning, preserves canonical identity, rejects invalid input/non-owner and fits mobile.');
}finally{await browser.close();}
