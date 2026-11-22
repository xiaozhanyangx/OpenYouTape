import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 await page.locator('#circuit-input').fill('1.2.0');await page.locator('[data-integrate=connect]').click();await page.getByRole('alert').filter({hasText:'钱包'}).waitFor();
 assert.equal(await page.locator('[data-integrate=connect]').isEnabled(),true,'Wallet failure retry');
 await page.locator('[data-integrate=offline]').click();await page.goto('http://127.0.0.1:5173/admin.html#publish',{waitUntil:'domcontentloaded'});if(await page.locator('[data-integrate=offline]').isVisible())await page.locator('[data-integrate=offline]').click();
 await page.locator('[data-integrate=plan]').click();await page.waitForFunction(()=>/先重新登录|授权已失效/.test(document.querySelector('#integration-status').textContent));if(await page.locator('[data-integrate=offline]').isVisible())await page.locator('[data-integrate=offline]').click();
 const promise=page.waitForEvent('download');await page.locator('[data-integrate=zip]').click();const download=await promise;const bytes=await readFile(await download.path());const files=unzipSync(bytes);assert.deepEqual(Object.keys(files).sort(),['app.js','catalog.json','index.html','sdk.bundle.js','style.css'].sort());assert.ok(!new TextDecoder().decode(files['index.html']).includes('admin.html'));
 const catalog=JSON.parse(new TextDecoder().decode(files['catalog.json']));assert.ok(catalog.films.every(f=>f.status==='published'));assert.equal(catalog.films.length,8);
 await page.evaluate(()=>localStorage.setItem('oyt-catalog-v1',JSON.stringify([{id:'private',title:'PRIVATE-DRAFT'}])));
 await page.goto('http://127.0.0.1:5173/release-template/index.html',{waitUntil:'domcontentloaded'});await page.getByText('暂无上架影片，请稍后再来。').waitFor();assert.ok(!(await page.locator('main').textContent()).includes('PRIVATE-DRAFT'));
 assert.equal((await page.request.get('http://127.0.0.1:5173/server.mjs')).status(),404);assert.equal((await page.request.get('http://127.0.0.1:5173/node_modules/fflate/package.json')).status(),404);assert.deepEqual(errors,[]);console.log('PASS: missing-wallet retry, remote operation gated, ZIP allowlist, no admin or draft release, public catalog isolation, local static file allowlist.');
}finally{await browser.close();}
