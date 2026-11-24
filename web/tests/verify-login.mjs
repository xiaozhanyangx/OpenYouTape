import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';
await mkdir('screenshots',{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 const connect=page.locator('[data-integrate=connect]'),select=page.locator('#circuit-input');
 const buttonBox=await connect.boundingBox(),selectBox=await select.boundingBox();
 assert.ok(buttonBox.y+buttonBox.height<selectBox.y,'Wallet connection precedes circuit selection');
 assert.equal(await select.isDisabled(),true);assert.equal(await page.locator('.login-brand svg').count(),1);
 await page.screenshot({path:'screenshots/login-studio-light.png',fullPage:true});
 await page.getByRole('button',{name:'切换到夜间模式'}).click();await page.screenshot({path:'screenshots/login-studio-dark.png',fullPage:true});
 await page.getByRole('button',{name:'切换到日间模式'}).click();
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.locator('.access-wall').evaluate(el=>el.scrollWidth<=el.clientWidth),'Login fits mobile viewport');
 await page.screenshot({path:'screenshots/login-studio-mobile.png',fullPage:true});
 await connect.click();await page.getByRole('alert').filter({hasText:'未检测到浏览器钱包'}).waitFor();
 assert.equal(await connect.isEnabled(),true,'Wallet error allows retry');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`export const createKernel=()=>({resolve:async()=>({holder:'0xowner'})});export const normalizeCircuitInput=s=>s;export const findCircuits=async()=>[{name:'123.2.0.tape'}];`}));
 // Reload to discard the real SDK imported by the missing-wallet attempt.
 await page.reload({waitUntil:'domcontentloaded'});await page.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});
 await connect.click();await select.selectOption('123.2.0.tape');
 await page.getByRole('button',{name:'验证所选电路并授权',exact:true}).waitFor();
 const reloadBox=await page.locator('[data-integrate=discover]').boundingBox(),loadedSelect=await select.boundingBox();assert.ok(reloadBox.y<loadedSelect.y);
 await page.screenshot({path:'screenshots/login-studio-selected-mobile.png',fullPage:true});

 const stalled=await browser.newPage();stalled.on('pageerror',error=>errors.push(error.message));
 await stalled.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`let tries=0;export const createKernel=()=>({resolve:async()=>({holder:'0xowner'})});export const normalizeCircuitInput=s=>s;export const findCircuits=async()=>++tries===1?new Promise(resolve=>globalThis.finishOldScan=resolve):[{name:'123.2.0.tape'}];`}));
 await stalled.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});await stalled.evaluate(()=>{window.ethereum={on(){},removeListener(){},request:async({method})=>method==='eth_chainId'?'0xc4':['0xowner']};});
 await stalled.locator('[data-integrate=connect]').click();await stalled.getByRole('alert').filter({hasText:'正在查询 X Layer'}).waitFor();assert.ok(!(await stalled.getByRole('alert').textContent()).includes('已锁定'));
 await stalled.locator('[data-integrate=cancel-login]').click();await stalled.getByRole('button',{name:'连接钱包并加载电路',exact:true}).waitFor();assert.equal(await stalled.locator('[data-integrate=connect]').isEnabled(),true);
 await stalled.evaluate(()=>finishOldScan([{name:'999.2.0.tape'}]));assert.equal(await stalled.locator('#circuit-input').isDisabled(),true,'Cancelled scan cannot write stale choices');
 await stalled.locator('[data-integrate=connect]').click();await stalled.locator('#circuit-input').selectOption('123.2.0.tape');await stalled.close();
 await page.locator('[data-integrate=offline]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);console.log('PASS: wallet-first layout, custom brand, day/night and mobile layouts, wallet retry, selected circuit step and offline access.');
}finally{await browser.close();}
