import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';
await mkdir('screenshots',{recursive:true});const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`export const createKernel=()=>({resolve:async()=>({holder:'0xowner'})});export const normalizeCircuitInput=s=>s;export const findCircuits=async()=>{globalThis.scans=(globalThis.scans||0)+1;if(globalThis.stall)return new Promise(resolve=>globalThis.finish=resolve);return [{name:'123.2.0.tape'}];};`}));
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 assert.equal(await page.locator('[data-integrate=mode-manual]').isDisabled(),true);assert.equal(await page.locator('[data-integrate=mode-load]').isDisabled(),true);
 await page.locator('[data-integrate=wallet-connect]').click();await page.getByRole('alert').filter({hasText:'未检测到浏览器钱包'}).waitFor();
 await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});
 await page.locator('[data-integrate=wallet-connect]').click();await page.locator('.connected-dot').waitFor();assert.equal(await page.evaluate(()=>window.scans||0),0,'Wallet connection does not scan');
 await page.locator('[data-integrate=mode-manual]').click();await page.locator('#manual-circuit').fill('123.2.0');assert.equal(await page.evaluate(()=>window.scans||0),0,'Manual method never scans');
 await page.locator('[data-integrate=mode-load]').click();assert.equal(await page.evaluate(()=>window.scans||0),0,'Switching tab never starts loading');await page.locator('[data-integrate=discover]').click();await page.locator('#circuit-input').selectOption('123.2.0.tape');assert.equal(await page.evaluate(()=>scans),1);
 await page.screenshot({path:'screenshots/login-studio-light.png',fullPage:true});await page.getByRole('button',{name:'切换到夜间模式'}).click();await page.screenshot({path:'screenshots/login-studio-dark.png',fullPage:true});await page.getByRole('button',{name:'切换到日间模式'}).click();
 await page.setViewportSize({width:390,height:844});assert.ok(await page.locator('.access-wall').evaluate(el=>el.scrollWidth<=el.clientWidth));await page.screenshot({path:'screenshots/login-studio-mobile.png',fullPage:true});
 await page.evaluate(()=>window.stall=true);await page.locator('[data-integrate=discover]').click();await page.getByRole('alert').filter({hasText:'正在查询 X Layer'}).waitFor();await page.locator('[data-integrate=cancel-login]').click();await page.getByRole('alert').filter({hasText:'取消'}).waitFor();
 await page.locator('[data-integrate=mode-manual]').click();assert.equal(await page.locator('#manual-circuit').inputValue(),'123.2.0');await page.evaluate(()=>finish([{name:'999.2.0.tape'}]));
 await page.locator('[data-integrate=offline]').click();await page.locator('.access-wall').waitFor({state:'hidden'});assert.deepEqual(errors,[]);console.log('PASS: wallet-only first step, explicit container load, parallel manual entry, retained input, cancellation, themes and mobile.');
}finally{await browser.close();}
