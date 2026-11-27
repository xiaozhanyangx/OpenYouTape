const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const paths={wallet:'M4 6h14a2 2 0 0 1 2 2v10H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12v2M20 11h-6v4h6M16 13h.01',arrow:'M5 12h14m-6-6 6 6-6 6',shield:'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Zm-4 9 3 3 5-6',check:'m5 12 4 4L19 6',file:'M14 2H6v20h12V6l-4-4Zm0 0v5h5M9 12h6m-6 4h6',lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v10H5V10Z'};
Object.assign(paths,{
 overview:'M4 4h6v6H4Zm10 0h6v6h-6ZM4 14h6v6H4Zm10 0h6v6h-6Z',
 categories:'M4 5h8l8 8-7 7-9-9V5Zm4 3.5h.01',
 storage:'M4 5h16v6H4Zm0 8h16v6H4ZM8 8h.01M8 16h.01m4-8h5m-5 8h5',
 publishSite:'M12 16V4m-4 4 4-4 4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5',
 external:'M13 5h6v6m0-6-9 9m7-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5',
 library:'M5 4v16M9 4v16M13 4v16M17 5l4 14M3 20h18',
 globe:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm0 0h18m-9-9c2 2 3 5 3 9s-1 7-3 9c-2-2-3-5-3-9s1-7 3-9Z',
 layers:'m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
 plus:'M12 5v14M5 12h14',
 search:'M21 21l-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
 download:'M12 3v12m-4-4 4 4 4-4M5 17v3h14v-3',
 video:'M4 5h16v14H4Zm6 4 5 3-5 3V9Z',
 image:'M4 5h16v14H4Zm1 11 4-4 3 3 3-2 4 4m-4-8h.01',
 captions:'M4 6h16v12H4Zm3 7h4m2 0h4m-10 2h2m2 0h6',
 trash:'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13m-7 4v5m4-5v5',
});
export const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"></path></svg>`;
export const mark=`<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><rect x="5" y="5" width="38" height="38" rx="12" fill="currentColor"/><path d="m20 16 13 8-13 8V16Z" fill="#fff"/><path d="M11 16v16" stroke="#fff" stroke-opacity=".45" stroke-width="2" stroke-linecap="round"/></svg>`;
export function loginView({busy,choices,options,scanNote,message,manualCircuit='',walletAddress='',inputMode='load',restoring=false,retryRestore=false,recentCircuits=[]}){
 const connected=!!walletAddress;
 return `<div class="studio-login">
 <header class="login-masthead"><a class="login-brand" href="index.html" aria-label="YouTape 观众网站">${mark}<span>You<span>Tape</span><small>CREATOR STUDIO</small></span></a><span class="login-edition">独立影像 · 自由放映</span></header>
 <div class="login-layout"><section class="login-story"><span class="login-kicker"><i></i> YOUR CINEMA. YOUR RULES.</span><h1>好故事，<br>从<span>这里</span>开始。</h1><p class="login-intro">为值得被看见的影像，<br>留一处属于你的放映空间。</p>
 <div class="cinema-art" aria-hidden="true"><div class="art-orbit orbit-one"></div><div class="art-orbit orbit-two"></div><div class="art-grid"></div><div class="film-frame frame-back"><span>YOUTAPE ORIGINALS</span></div><div class="film-frame frame-front"><div class="frame-perfs"></div><div class="art-play">${mark}</div><span>EVERY STORY MATTERS.</span><div class="frame-perfs"></div></div><span class="art-coordinate">01 / INDEPENDENT SPIRIT</span></div>
 <div class="login-principles"><span>${icon('shield')} 钱包掌管发布权</span><span><i></i> DeWEB × TapeRelay</span></div></section>
 <section class="access-card studio-access" aria-labelledby="login-heading"><div class="login-card-top"><span>工作台入口</span><span class="studio-tag">STUDIO ACCESS</span></div>
 ${restoring?`<h2 id="login-heading" role="status">正在恢复管理会话…</h2><p class="login-card-intro">正在核验钱包和容器。</p>`:`<h2 id="login-heading">欢迎回到你的影厅</h2><p class="login-card-intro">连接钱包，开始整理与发布。</p>
 ${retryRestore?`<p class="login-feedback is-error" role="alert">${esc(message)}</p><button type="button" class="wallet-reload" data-integrate="retry-restore">重试恢复会话 ${icon('arrow')}</button>`:''}
 <div class="login-step ${connected?'step-complete':'step-current'}"><div class="step-heading"><span class="step-number">${connected?icon('check'):'01'}</span><div><h3>连接钱包</h3>${connected?`<p>${esc(walletAddress.slice(0,6))}…${esc(walletAddress.slice(-4))} · X Layer</p>`:'<p>X Layer 主网</p>'}</div>${connected?'<span class="connected-dot">已连接</span>':''}</div>${!connected?`<button type="button" class="button login-connect" data-integrate="wallet-connect" ${busy?'disabled':''}>${icon('wallet')}<span>${busy?'正在连接…':'连接钱包'}</span>${icon('arrow')}</button>`:''}</div>
 <div class="login-step step-circuit ${connected?'step-current':'step-pending'}"><div class="step-heading"><span class="step-number">02</span><div><h3>选择容器</h3></div></div>
 ${connected&&recentCircuits.length?`<div class="login-recent" role="group" aria-labelledby="recent-login-label">
 <p id="recent-login-label">最近登录</p>
 <div class="login-recent-choices">${recentCircuits.map(account=>`<button type="button" data-integrate="recent-connect" data-circuit="${esc(account)}" ${busy?'disabled':''}>${esc(account.replace(/\.tape$/,''))} ${icon('arrow')}</button>`).join('')}</div>
 </div>`:''}
 <div class="login-methods" role="group" aria-label="选择容器方式"><button type="button" data-integrate="mode-load" aria-pressed="${inputMode==='load'}" ${!connected||busy?'disabled':''}>加载容器</button><button type="button" data-integrate="mode-manual" aria-pressed="${inputMode==='manual'}" ${!connected||busy?'disabled':''}>手动输入电路编号</button></div>
 ${inputMode==='load'?`<button type="button" class="wallet-reload" data-integrate="discover" ${!connected||busy?'disabled':''}>${busy?'正在查询…':choices.length?'重新查询':'查询我的容器'} ${icon('arrow')}</button><label class="sr-only" for="circuit-input">网站电路</label><select id="circuit-input" ${!connected||busy||!choices.length?'disabled':''}>${choices.length?options:'<option value="">'+(connected?'点击上方按钮查询容器':'请先连接钱包')+'</option>'}</select>${choices.length?`<button type="button" class="button login-connect" data-integrate="connect" ${busy?'disabled':''}>进入工作台 ${icon('arrow')}</button>`:''}`:`<label class="sr-only" for="manual-circuit">电路编号 / 容器地址</label><input id="manual-circuit" value="${esc(manualCircuit)}" placeholder="电路编号或 0x 容器地址" autocomplete="off" spellcheck="false" ${!connected||busy?'disabled':''}><button type="button" class="button login-connect" data-integrate="manual-connect" ${!connected||busy?'disabled':''}>进入工作台 ${icon('arrow')}</button>`}
 </div>
 ${busy?'<button type="button" class="login-offline" data-integrate="cancel-login">取消本次连接 / 查询</button>':''}${retryRestore?'':`<p class="login-feedback ${/失败|未检测|失效|无效|错误|不是|超时|过期|变化/.test(message)?'is-error':''}" role="alert">${esc(message)}</p>`}
 <p class="login-setup"><a href="https://taperelay.com/console/" target="_blank" rel="noopener noreferrer">还没有容器，开通并签约存储节点 <span aria-hidden="true">↗</span></a></p>
 <div class="login-security">${icon('shield')}<p>私钥留在钱包，进入工作台时签名授权。</p></div><div class="offline-divider"><span>或</span></div><button type="button" class="login-offline" data-integrate="offline" ${busy?'disabled':''}>${icon('file')} 仅离线编辑草稿 ${icon('arrow')}</button><p class="offline-caption">无需钱包 · 本地编辑与备份</p>`}</section></div>
 <footer class="login-footer"><span>© ${new Date().getFullYear()} YouTape · 为独立创作者而造</span><a href="index.html">返回观众网站 ↗</a></footer></div>`;
}
