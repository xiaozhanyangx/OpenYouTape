import {icon} from './login-view.js';
import {DEFAULT_SITE_TITLE,DEFAULT_SITE_COLOR} from '../../shared/site-settings.js';
import {PUBLIC_ACCESS_MONTHS} from './public-access.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function feedback(area){
 return `<p class="release-feedback" data-release-feedback="${area}" role="status" hidden></p>`;
}

function catalogStep({count,demo,blocked,connected,retiredCount}){
 const summary=count?`${count} 部已上架影片将同步到 TapeRelay。${demo?'其中 '+demo+' 部是演示影片。':''}`:'当前没有已上架影片。更新后，观众将看到空片库。';
 return `<div class="release-step-body">
  <p>${summary}</p>
  <div class="release-step-actions"><button type="button" class="button primary" data-integrate="catalog" ${blocked?'disabled':''}>更新片库 ${icon('arrow')}</button><span>${connected?'使用登录授权 · 无需 gas':'连接钱包后可更新'}</span></div>
  ${feedback('catalog')}
  ${retiredCount?`<div class="release-step-actions"><button type="button" class="button glass" data-integrate="catalog-cleanup" ${blocked?'disabled':''}>释放旧版片库${retiredCount>1?'（'+retiredCount+'）':''}</button><span>逐个版本核对并释放空间</span></div>`:''}
  ${feedback('catalog-cleanup')}
 </div>`;
}

function planSummary(plan){
 const rows=plan.files.map(file=>`<tr><th scope="row">${esc(file.path)}</th><td>${(file.size/1024).toLocaleString('zh-CN',{maximumFractionDigits:1})} KiB</td><td>${esc(file.txs)}</td></tr>`).join('');
 return `<div class="release-plan" id="publish-plan">
  <div class="release-plan-summary"><span><strong>${esc(plan.txs)}</strong> 笔交易</span><span><strong>${plan.files.length}</strong> 个文件</span></div>
  <details><summary>查看容器和文件清单</summary><div class="release-container"><span>目标容器</span><code>${esc(plan.container)}</code></div><table><thead><tr><th scope="col">文件</th><th scope="col">大小</th><th scope="col">交易</th></tr></thead><tbody>${rows}</tbody></table></details>
 </div>`;
}

function planStep({plan,blocked,siteAddress,active}){
 return `<div class="release-step-body">
  <p>先核对目标容器、文件和交易数量。生成计划无须发送交易。</p>
  <div class="release-step-actions"><button type="button" class="button ${active?'primary':'glass'}" data-integrate="plan" ${blocked?'disabled':''}>${plan||siteAddress?'重新生成计划':'生成发布计划'} ${icon('arrow')}</button></div>
  ${plan?planSummary(plan):''}
  ${feedback('plan')}
 </div>`;
}

function publishedAddress(siteAddress){
 const circuit=/^tape:\/\/(\d+\.2\.\d+)\.tape\/$/.exec(siteAddress)?.[1];
 const host=circuit?.replaceAll('.','-');
 const gateway=host?'https://'+host+'.tapekit.org':'';
 return `<div class="release-address">
  ${gateway?`<p>在浏览器打开，检查首页和播放：</p>
  <p>官方网关：<a class="text-link" href="${gateway}" target="_blank" rel="noopener">${gateway}</a></p>
  <p>或用其他第三方网关，格式：<code>https://${host}.XXX.XXX</code></p>`:''}
  <p>${gateway?'或':''}在 DeWEB 浏览器中打开</p>
  <div class="release-address-copy"><code>${esc(siteAddress)}</code><button type="button" class="text-link" data-integrate="copy-site">复制地址</button></div>
 </div>`;
}

function confirmStep({plan,blocked,siteAddress,hasHostedWallet}){
 const canHost=plan?.txs>1;
 return `<div class="release-step-body">
  ${siteAddress&&!plan?'':`
  <p>${canHost?'托管发布通常只需确认网站写入授权和 gas 转入。临时钱包获授本容器一小时的网站写入权限，发布时请保持页面打开。':plan?'请在钱包确认本次发布。':'生成计划后，在这里确认发布。'}</p>
  <div class="release-step-actions">
   ${canHost?`<button type="button" class="button primary" data-integrate="publish-hosted" ${blocked?'disabled':''}>托管发布（推荐） ${icon('arrow')}</button>`:''}
   <button type="button" class="button ${canHost?'glass':'primary'}" data-integrate="publish" ${blocked||!plan?'disabled':''}>${canHost?'逐笔确认':'确认发布'} ${icon('arrow')}</button>
  </div>`}
  ${feedback('publish')}
  ${siteAddress?publishedAddress(siteAddress):''}
  ${hasHostedWallet?`<div class="release-step-actions"><button type="button" class="button glass" data-integrate="refund-hosted" ${blocked?'disabled':''}>退回托管余额</button><span>退回当前主钱包</span></div>`:''}
  ${feedback('refund-hosted')}
 </div>`;
}

function step(title,body,active){return `<li class="release-step" ${active?'aria-current="step"':''}><h3>${title}</h3>${body}</li>`;}

function publicAccessStep({access,blocked}){
 const check=`<button type="button" class="button glass" data-integrate="check-public-access" ${blocked?'disabled':''}>检查公开状态</button>`;
 return `<div class="release-step-body">
  ${access?.status==='open'? `<p>已开启公开访问 · 有效期至 ${esc(access.until)}</p>`
   :access?.status==='unpaid'? `<p>开启后，任何人都能通过 ${esc(access.name)} 打开这个网站。</p>
    <p>时长 ${PUBLIC_ACCESS_MONTHS} 个月 · 合约费用 ${esc(access.fee)} · 预计有效期至 ${esc(access.estimatedUntil)}</p>`
   :`<p>${access?.status==='unpublished'?'请先发布链上网站。':'发布网站后，检查电路是否已开启公开访问。'}</p>`}
  <div class="release-step-actions">
   ${access?.status==='unpaid'?`<button type="button" class="button primary" data-integrate="enable-public-access" ${blocked?'disabled':''}>开启公开访问 ${icon('arrow')}</button>`:''}
   ${check}
  </div>
  ${feedback('public-access')}
 </div>`;
}

function hero({title,copy,target,identity}){
 return `<header class="release-hero">
  <div><h1>${title}</h1><p>${copy}</p></div>
  <div class="release-target"><div class="release-target-label">${icon('globe')} ${target} <span>X Layer 主网</span></div>
   <strong>${identity?esc(identity.account):'尚未连接钱包'}</strong>
  </div>
 </header>`;
}

export function catalogToolsView({films,identity,busy,siteDirty,retiredCount}){
 const connected=!!identity;
 const published=films.filter(film=>film.status==='published');
 return `<section class="film-catalog-tools" aria-label="片库工具">
   <section class="release-panel release-backup"><span class="release-side-icon">${icon('library')}</span><h2>更新线上片库</h2>
    ${catalogStep({count:published.length,demo:published.filter(film=>film.demo).length,blocked:busy||!connected,connected,retiredCount})}
    ${siteDirty?'<p class="release-caption">站点外观有待发布的更改，将与影片一起更新。</p>':''}
   </section>
   <section class="release-panel release-backup"><span class="release-side-icon">${icon('download')}</span><h2>从线上拉取</h2><p>读取当前电路的已发布片库，加入本地缺少的影片。同编号的影片保留本地版本。</p><div class="release-backup-actions"><button type="button" class="button glass" data-integrate="pull-catalog" ${busy||!connected?'disabled':''}>拉取已发布片库</button></div>${feedback('pull-catalog')}</section>
   <section class="release-panel release-backup"><span class="release-side-icon">${icon('file')}</span><h2>本地片库备份</h2><p>保存或恢复完整片库，包含草稿和下架影片。</p><div class="release-backup-actions"><button type="button" class="button glass" data-action="export">导出 JSON</button><button type="button" class="button glass" data-action="import">导入 JSON</button></div><p class="release-caption">导入会按影片编号合并，相同编号会覆盖。</p></section>
 </section>`;
}

function siteSettingsForm({site,dirty,blocked,loading,loadFailed}){
 return `<section class="release-panel release-workflow release-site-settings" aria-labelledby="site-settings-heading">
  <div class="release-panel-title"><div><h2 id="site-settings-heading">站点设置</h2><p>设置观众端的站点标题、Logo 和主题色。</p></div>${dirty?'<span class="release-surface-label">待发布</span>':''}</div>
  <form id="site-settings-form" class="release-step-body">
   <fieldset ${blocked||loading||loadFailed?'disabled':''}>
    <div class="site-settings-fields">
     <label for="site-title">站点标题<input id="site-title" name="siteTitle" maxlength="60" placeholder="${DEFAULT_SITE_TITLE}" value="${esc(site.title)}"></label>
     <div><label for="site-accent">主题色</label><div class="site-accent"><input type="color" id="site-accent" name="accent" value="${esc(site.accent||DEFAULT_SITE_COLOR)}"><label><input type="checkbox" name="defaultAccent" ${site.accent?'':'checked'}>使用默认颜色</label></div></div>
     <div class="site-logo-field"><label for="site-logo">站点 Logo</label><div class="site-logo-controls"><div class="site-logo-preview" aria-hidden="true"><span>▶</span>${site.logo?'<img alt="" data-site-logo-preview>':''}</div><div><input type="file" id="site-logo" name="logo" accept="image/png,image/jpeg,image/webp" aria-describedby="site-logo-hint"><p id="site-logo-hint">PNG、JPEG 或 WebP · 最大 2 MiB</p>${site.logo?'<label><input type="checkbox" name="removeLogo">移除当前 Logo</label>':''}</div></div></div>
    </div>
    <div class="release-step-actions"><button type="submit" class="button glass">保存设置</button><span>保存后前往 <a href="#films">影片管理</a>，点击「更新片库」发布。</span></div>
   </fieldset>
   ${loading?'<p role="status">正在读取已发布的站点设置…</p>':''}
   ${loadFailed?'<div class="release-step-actions"><p role="status">无法读取当前站点设置。</p><button type="button" class="button glass" data-integrate="reload-catalog">重新读取设置</button></div>':''}
   ${feedback('site-settings')}
  </form>
 </section>`;
}

export function websiteView({identity,options,plan,busy,siteAddress,access,hasHostedWallet,includeAdmin,site,siteDirty,siteLoading}){
 const blocked=busy||!identity;
 const stage=plan?'confirm':siteAddress?'done':'plan';
 return `${hero({title:'网站发布',copy:'DeWEB 发布和静态网站 ZIP 都会附带片库。观众先看到随站发布的片库，再从 TapeRelay 检查新版本。',target:'片库电路',identity})}
 <p class="release-setup">上线后可从影片管理 <a href="#films">更新 TapeRelay 片库 ${icon('arrow')}</a></p>
 ${siteSettingsForm({site:site??{},dirty:siteDirty,blocked,loading:siteLoading,loadFailed:!!identity&&!siteLoading&&!site})}
 <div class="release-layout release-hosting-layout">
  <section class="release-panel release-workflow" aria-labelledby="deweb-release-heading">
   <div class="release-panel-title"><div><h2 id="deweb-release-heading">DeWEB 链上部署</h2>
    <p>使用当前 X Layer 电路。先核对发布计划，再在钱包确认交易。</p></div><span class="release-surface-label">需要 gas</span></div>
   <ol class="release-steps">
    ${step('检查发布计划',planStep({plan,blocked,siteAddress,active:stage==='plan'}),stage==='plan')}
    ${step('确认链上发布',confirmStep({plan,blocked,siteAddress,hasHostedWallet}),stage==='confirm')}
    ${step('开启公开访问',publicAccessStep({access,blocked}),!plan&&access?.status==='unpaid')}
   </ol>
  </section>
  <section class="release-panel release-workflow" aria-labelledby="static-release-heading">
   <div class="release-panel-title"><div><h2 id="static-release-heading">静态网站部署</h2>
    <p>下载公开站点 ZIP，解压后把文件上传到静态托管平台。</p></div><span class="release-surface-label">无需 gas</span></div>
   <div class="release-step-body release-static-controls">
    <label for="public-circuit">片库电路</label><select id="public-circuit" ${identity||busy||!options?'disabled':''}>${options||'<option value="">请先连接钱包加载电路</option>'}</select>
    <label class="release-include-admin"><input type="checkbox" id="include-admin" aria-describedby="include-admin-note" ${includeAdmin?'checked':''} ${busy?'disabled':''}>包含管理后台</label>
    <p id="include-admin-note">勾选后，ZIP 中的观众端和后台分目录存放。请分别部署到不同域名。</p>
    <div class="release-step-actions"><button type="button" class="button glass" data-integrate="zip" ${busy||(!identity&&!options)?'disabled':''}><span>${includeAdmin?'下载含管理后台 ZIP':'下载公开站点 ZIP'}</span> ${icon('download')}</button></div>
    ${feedback('zip')}
   </div>
  </section>
 </div>`;
}
