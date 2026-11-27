import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
const owner='0x'+'1'.repeat(40),container='0x'+'2'.repeat(40);
const sessionToggle=page.locator('.admin-top #admin-session summary');
const sessionPanel=page.locator('#admin-session .admin-session-panel');
const recentLogins=page.getByRole('group',{name:'最近登录'});
async function lock(){
 await sessionToggle.click();
 await sessionPanel.getByRole('button',{name:'锁定并断开'}).click();
}
try{
 await page.addInitScript(owner=>{
  window.attachTestWallet=()=>{
   window.ethereum={on(){},removeListener(){},async request({method}){
    if(method==='eth_chainId')return '0xc4';
    if(method==='eth_requestAccounts')sessionStorage.setItem('test-wallet-prompt',String(Number(sessionStorage.getItem('test-wallet-prompt'))+1));
    return [sessionStorage.getItem('test-wallet-owner')||owner];
   }};
  };
  if(sessionStorage.getItem('test-wallet-delay')){
   window.testResolveFailures=1;
   setTimeout(window.attachTestWallet,1250);
  }else if(!sessionStorage.getItem('test-wallet-missing'))window.attachTestWallet();
 },owner);
 await page.route('**/sdk.bundle.js',route=>route.fulfill({contentType:'text/javascript',body:`
 export const createKernel=()=>({resolve:async account=>{if(globalThis.testResolveFailures>0){globalThis.testResolveFailures--;throw new Error('Temporary X Layer RPC error');}return {status:globalThis.testStatus||'ok',chainId:196,cpu:0,tokenId:123,holder:globalThis.testHolder||(account==='999.2.0.tape'?'${container}':'${owner}'),container:'${container}'};}});
 export const normalizeCircuitInput=s=>s.startsWith('0x')?null:s.endsWith('.tape')?s:s+'.tape';export const circuitOfResolved=r=>r.tokenId+'.2.'+r.cpu+'.tape';
 export const findCircuits=async()=>{throw new Error('Unexpected scan');};
 export const eip1193Wallet=()=>({});export const readDiscovery=async()=>({status:'ok',primaryNames:['a.example.com:443'],serverNames:['a.example.com:443']});
 export const authorizeSession=async({account})=>{globalThis.signatures=(globalThis.signatures||0)+1;return {account,privateKey:new Uint8Array([9]),delegation:{},expires:Date.now()/1000+3600};};export const delegationSigner=()=>'${owner}';`}));
 await page.goto('http://127.0.0.1:5173/admin.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(()=>localStorage.setItem('oyt-circuits',JSON.stringify(['321.2.0.tape','999.2.0.tape'])));
 assert.equal(await recentLogins.count(),0);
 await page.locator('[data-integrate=wallet-connect]').click();
 await recentLogins.getByRole('button',{name:'321.2.0'}).waitFor();
 assert.equal(await recentLogins.getByRole('button').count(),1,'Legacy history only restores containers held by the connected wallet');
 await page.locator('[data-integrate=mode-manual]').click();await page.getByLabel('电路编号 / 容器地址',{exact:true}).fill('123.2.0');await page.locator('[data-integrate=manual-connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>signatures),1);
 assert.equal(await sessionToggle.innerText(),'123.2.0.tape');
 assert.equal(await sessionPanel.getByText(owner,{exact:true}).isVisible(),false);
 await sessionToggle.focus();await page.keyboard.press('Enter');
 assert.equal(await sessionPanel.getByText(owner,{exact:true}).isVisible(),true);
 assert.equal(await sessionPanel.getByText('授权到期',{exact:true}).isVisible(),true);
 assert.equal(await sessionPanel.getByText('objects / pointers',{exact:true}).isVisible(),true);
 await page.keyboard.press('Escape');
 assert.equal(await sessionPanel.getByText(owner,{exact:true}).isVisible(),false);
 assert.equal(await sessionToggle.evaluate(element=>element===document.activeElement),true);
 await lock();await page.locator('[data-integrate=wallet-connect]').click();
 await recentLogins.getByRole('button',{name:'123.2.0'}).waitFor();
 assert.deepEqual(await recentLogins.getByRole('button').evaluateAll(buttons=>buttons.map(button=>button.textContent.trim())),['123.2.0','321.2.0']);
 await page.locator('[data-integrate=mode-manual]').click();await page.locator('#manual-circuit').fill(container);await page.locator('[data-integrate=manual-connect]').click();await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>localStorage.getItem('oyt-circuit')),'123.2.0.tape');
 await lock();await page.locator('[data-integrate=wallet-connect]').click();await page.locator('[data-integrate=mode-manual]').click();await page.locator('#manual-circuit').fill('0x123');await page.locator('[data-integrate=manual-connect]').click();await page.getByRole('alert').filter({hasText:'请输入'}).waitFor();assert.equal(await page.evaluate(()=>signatures),2);
 await page.evaluate(()=>window.testHolder='0x'+'3'.repeat(40));await page.locator('#manual-circuit').fill(container);await page.locator('[data-integrate=manual-connect]').click();await page.getByRole('alert').filter({hasText:'不是此电路持有人'}).waitFor();assert.equal(await page.evaluate(()=>signatures),2);
 await recentLogins.getByRole('button',{name:'123.2.0'}).click();
 await page.getByRole('alert').filter({hasText:'不是此电路持有人'}).waitFor();
 assert.equal(await page.evaluate(()=>signatures),2,'Recent login validates the current holder before signing');
 await page.evaluate(owner=>{window.testHolder=owner;window.testStatus='unpaid';},owner);
 await recentLogins.getByRole('button',{name:'123.2.0'}).click();
 await page.locator('.access-wall').waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>signatures),3);assert.match(await page.locator('#integration-status').textContent(),/身份和签名已验证/);
 const snapshot=await page.evaluate(()=>sessionStorage.getItem('oyt-session'));
 await page.evaluate(()=>sessionStorage.setItem('test-wallet-delay','1'));
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('#login-heading[role=status]').filter({hasText:'正在恢复管理会话'}).waitFor();
 assert.equal(await page.locator('[data-integrate=wallet-connect]').count(),0);
 await page.locator('.access-wall').waitFor({state:'hidden'});
 assert.equal(await sessionToggle.innerText(),'123.2.0.tape');
 assert.equal(await sessionPanel.getByText(owner,{exact:true}).isVisible(),false,'Restored sessions start collapsed');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('oyt-session')),snapshot,'Refresh preserves the original authorization and expiration');
 assert.equal(await page.evaluate(()=>window.signatures??0),0,'Refresh does not prompt to sign');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('test-wallet-prompt')),'3','Refresh does not prompt to connect');

 await page.evaluate(()=>{sessionStorage.removeItem('test-wallet-delay');sessionStorage.setItem('test-wallet-missing','1');});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'重试恢复会话'}).waitFor();
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('oyt-session')),snapshot);
 await page.evaluate(()=>window.attachTestWallet());
 await page.getByRole('button',{name:'重试恢复会话'}).click();
 await page.locator('.access-wall').waitFor({state:'hidden'});

 await page.evaluate(()=>{sessionStorage.removeItem('test-wallet-missing');sessionStorage.setItem('test-wallet-owner','0x'+'3'.repeat(40));});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('alert').filter({hasText:'已变化'}).waitFor();
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('oyt-session')),null);
 await page.locator('[data-integrate=wallet-connect]').click();
 await page.locator('[data-integrate=mode-manual]:enabled').waitFor();
 assert.equal(await recentLogins.count(),0,'Another wallet does not see the previous wallet’s history');
 await page.evaluate(()=>sessionStorage.removeItem('test-wallet-owner'));
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('[data-integrate=wallet-connect]').click();
 await recentLogins.getByRole('button',{name:'123.2.0'}).waitFor();
 await page.setViewportSize({width:390,height:844});assert.ok(await page.locator('.access-wall').evaluate(el=>el.scrollWidth<=el.clientWidth));assert.deepEqual(errors,[]);
 console.log('PASS: direct and recent login, wallet-scoped history, silent refresh, manual recovery, account change and mobile fit.');
}finally{await browser.close();}
