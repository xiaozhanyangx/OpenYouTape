import '../../shared/theme.js';
import {sourcesOf} from '../../shared/media.js';
import {setupPlayback} from './player-controls.js';
import {attachPoster,hydratePosters,posterSource,posterMarker} from '../../shared/relay-posters.js';
let posterCleanup=()=>{};
import {readCatalog,readSiteSettings,catalogKey} from '../../shared/catalog.js';
import {DEFAULT_SITE_TITLE,MAX_LOGO_BYTES,siteSettingsKey} from '../../shared/site-settings.js';
let films=[];
const filmRoute=(page,film)=>`#/${page}/${film.id}`;
const requestedCircuit=new URLSearchParams(location.search).get('circuit')||'';
const previewCircuit=!globalThis.__OYT_PUBLIC__&&/^\d+\.2\.\d+\.tape$/.test(requestedCircuit)?requestedCircuit:'';
let appearanceKey,siteTitle=DEFAULT_SITE_TITLE,logoCleanup=()=>{};
function updateAppearance(){
 const site=readSiteSettings(previewCircuit),key=JSON.stringify(site);
 if(appearanceKey===key)return;
 appearanceKey=key;
 siteTitle=site.title||DEFAULT_SITE_TITLE;
 document.querySelector('.header .brand').setAttribute('aria-label',siteTitle+' 首页');
 for(const name of document.querySelectorAll('[data-site-name]')){
  if(site.title)name.textContent=siteTitle;
  else name.innerHTML='You<span>Tape</span>';
 }
 const root=document.documentElement;
 root.toggleAttribute('data-site-accent',!!site.accent);
 if(site.accent){
  const red=parseInt(site.accent.slice(1,3),16)/255,green=parseInt(site.accent.slice(3,5),16)/255,blue=parseInt(site.accent.slice(5,7),16)/255;
  const linear=channel=>channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4;
  const luminance=0.2126*linear(red)+0.7152*linear(green)+0.0722*linear(blue);
  root.style.setProperty('--site-accent',site.accent);
  root.style.setProperty('--site-ink',luminance>0.179?'#000':'#fff');
 }else{
  root.style.removeProperty('--site-accent');
  root.style.removeProperty('--site-ink');
 }
 logoCleanup();
 const logo=document.querySelector('[data-site-logo]');
 logo.removeAttribute('src');
 delete logo.dataset.posterState;
 if(site.logo)logoCleanup=attachPoster(logo,site.logo,undefined,{maxBytes:MAX_LOGO_BYTES});
}
function posterNote(film){
 if(!film.posterRelay)return '';
 const locked=film.posterRelay.envelope;
 return `<p class="poster-access" data-poster-note="${film.id}" role="status" ${locked?'':'hidden'}>${locked?'海报等待发布公开版本。':''}</p>`;
}
const scopedKey=name=>previewCircuit?name+':'+previewCircuit:name;
const savedKey=scopedKey('oyt-saved'),historyKey=scopedKey('oyt-history');
const app=document.querySelector('#app');
const searchToggle=document.querySelector('#search-toggle');
const searchPanel=document.querySelector('#search-panel');
const searchInput=document.querySelector('#global-search');
const aboutLink=document.querySelector('#about-link');
function setSearchOpen(open,returnFocus=false){
 searchPanel.hidden=!open;
 searchToggle.setAttribute('aria-expanded',String(open));
 if(open)searchInput.focus();
 else if(returnFocus)searchToggle.focus({preventScroll:true});
}
app.addEventListener('postererror',event=>{
 const note=app.querySelector('[data-poster-note]');
 if(note?.dataset.posterNote!==event.target.dataset.relayPoster)return;
 note.textContent=event.detail.message;
 note.hidden=false;
});
function load(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
let saved=new Set(load(savedKey,[])), history=load(historyKey,{}), filter='全部', query='';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function persist(){try{localStorage.setItem(savedKey,JSON.stringify([...saved]));localStorage.setItem(historyKey,JSON.stringify(history));}catch{toast('浏览器未允许存储，本次操作仅在当前页面保留');}document.querySelector('#saved-count').textContent=saved.size;}
const typesOf=f=>Array.isArray(f.types)&&f.types.length?f.types:[f.type];
function toast(text){const t=document.querySelector('#toast');t.textContent=text;t.classList.add('show');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.classList.remove('show'),2800);}
function card(f){return `<article class="film-card"><a href="#/film/${f.id}" class="poster" style="--poster-color:${f.color}"><img ${posterMarker(f)} src="${posterSource(f)}" alt="${f.title}的氛围配图" loading="lazy"><span class="poster-shade"></span><span class="poster-tag">${typesOf(f)[0]}</span><div class="poster-title"><span>${f.en}</span><strong>${f.title}</strong><small>一部关于${f.tag}的影像</small></div><span class="poster-play">▶</span><span class="duration">${f.length} 分钟</span></a><button class="save-card ${saved.has(f.id)?'is-saved':''}" data-save="${f.id}" aria-label="${saved.has(f.id)?'取消收藏':'收藏'}${f.title}" aria-pressed="${saved.has(f.id)}">${saved.has(f.id)?'✓':'＋'}</button><div class="card-caption"><a href="#/film/${f.id}">${f.title}</a><span>${f.year} <i>·</i> ${typesOf(f).join(' / ')}</span></div></article>`;}
function section(title,subtitle,items,more=true){return `<section class="film-section"><div class="section-heading"><div><h2>${title}</h2><p>${subtitle}</p></div>${more?'<a class="text-link" href="#/library">浏览全部 <span>↗</span></a>':''}</div><div class="film-grid">${items.map(card).join('')}</div></section>`;}
function home(){const f=films.find(x=>x.featured)||films[0];return `<section class="hero"><img class="hero-image" ${posterMarker(f)} src="${posterSource(f)}" alt="云雾中的壮阔山峰"><div class="hero-gradient"></div><div class="hero-content"><div class="eyebrow"><span class="orange-line"></span> 本周精选 <span class="eyebrow-light">WEEKLY SPOTLIGHT</span></div><p class="hero-en">${f.en}</p><h1>${f.title}</h1><div class="film-meta"><span class="outline-tag">${typesOf(f)[0]}</span><span>${f.year}</span><span>${f.length} 分钟</span><span>${f.demo?'演示影片':'精选影片'}</span></div><p class="hero-description">${f.desc}</p><div class="hero-actions"><a class="button primary" href="#/watch/${f.id}"><span>▶</span> 立即观看</a><a class="button glass" href="#/film/${f.id}">影片详情</a><button class="round-button ${saved.has(f.id)?'is-saved':''}" data-save="${f.id}" aria-label="收藏${f.title}">${saved.has(f.id)?'✓':'＋'}</button></div><div class="hero-note"><span>◎</span> 自由观看，无需登录 <span class="note-dot">·</span> ${f.demo?'MOCK 精选影片':'本周精选影片'}</div></div><div class="hero-bottom"><span>每一个故事，都值得被看见。</span><div><b>01</b><span class="slide-track"></span><span>本周放映</span></div></div></section><div class="content-wrap"><div class="intro-bar"><p><span class="orange">✳</span> 好故事，自由放映。</p><span>一个开放、纯粹的线上影厅 <i>／</i> OPEN SOURCE CINEMA</span></div>${section('发现好片','放慢一点，把时间交给一个好故事。',films.slice(1,6))}<section class="editorial" ${posterMarker(films.find(x=>typesOf(x).includes('旅行'))||f)} style="--editorial-image:url('${(films.find(x=>typesOf(x).includes('旅行'))||f).image}')"><div class="editorial-copy"><span class="eyebrow">YOUTAPE 主题影展</span><h2>走出去，<br>世界自有答案。</h2><p>穿过山川与海岸，在陌生的风景里，重新认识自己。</p><a class="button light" href="#/library?category=旅行">探索「在路上」影展 <span>↗</span></a></div><span class="editorial-caption">ON THE ROAD<br><small>影像里的远方</small></span></section>${Object.keys(history).length?section('继续观看','好故事，接着上次的地方。',films.filter(f=>history[f.id]),false):''}${section('值得停留的影像','独立视角，真实表达。', films.slice(-5))}<section class="manifesto"><span class="orange">✳</span><div><h2>影像自由，故事无界。</h2><p>YouTape 是一个开源影视网站项目。让观看更简单，让分享更开放。</p></div><span class="manifesto-label">BUILT IN THE OPEN</span></section></div>`;}
function library(collection=false){const list=films.filter(f=>(!collection||saved.has(f.id))&&(filter==='全部'||typesOf(f).includes(filter))&&(`${f.title}${f.en}${f.director}${typesOf(f).join('')}`.toLowerCase().includes(query.toLowerCase())));return `<div class="content-wrap library-page"><div class="eyebrow orange">YOUR OPEN CINEMA</div><h1>${collection?'我的片单':'每一次发现，都是新的开始。'}</h1><p class="page-subtitle">${collection?'把喜欢的故事留在这里。收藏仅保存在当前浏览器。':'从山野到城市，从远方到日常，找到此刻想看的故事。'}</p><div class="library-toolbar"><div class="filter-chips">${['全部',...new Set(films.flatMap(typesOf))].map(c=>`<button data-filter="${c}" class="chip ${filter===c?'active':''}">${c}</button>`).join('')}</div><label class="library-search"><span>⌕</span><input id="library-search" type="search" placeholder="搜索影片或导演" value="${escape(query)}" aria-label="搜索影片或导演"></label></div><div class="result-count">${list.length} 部影片 <span>${films.every(f=>f.demo)?'演示片库':'影片目录'}</span></div><div class="film-grid library-grid">${list.map(card).join('')}</div>${!list.length?'<div class="empty-state"><span>◯</span><h2>还没有找到影片</h2><p>试试其他关键词，或去片库收藏喜欢的故事。</p><a class="button glass" href="#/library">浏览全部影片</a></div>':''}</div>`;}
function detail(f){return `<section class="detail-hero" ${posterMarker(f)} style="background-image:linear-gradient(90deg,rgba(16,17,16,.97),rgba(16,17,16,.3)),linear-gradient(0deg,#101110,transparent),url('${f.image}')"><div class="content-wrap"><a href="#/library" class="text-link">返回片库</a><div class="detail-copy"><span class="eyebrow orange">${f.en}</span><h1>${f.title}</h1><div class="film-meta"><span class="outline-tag">${typesOf(f)[0]}</span><span>${f.year}</span><span>${f.length} 分钟</span><span>导演 ${f.director}</span></div><p>${f.desc}</p><div class="hero-actions"><a class="button primary" href="${filmRoute('watch',f)}">▶ ${history[f.id]?'继续观看':'立即观看'}</a><button class="button glass" data-save="${f.id}">${saved.has(f.id)?'✓ 已加入片单':'＋ 加入片单'}</button><button class="button glass" data-share="${f.id}">分享影片</button></div>${posterNote(f)}<div class="mock-notice">${f.demo?'Mock 影片 · 标题、简介与制作人员为虚构数据；图片为氛围配图，播放页使用公开演示视频。':'影片资料由本站维护者提供。'}</div></div></div></section><div class="content-wrap detail-body"><section><h2>关于这部影片</h2><p>${f.desc}</p><dl><div><dt>导演</dt><dd>${f.director}</dd></div><div><dt>年份</dt><dd>${f.year}</dd></div><div><dt>影片类型</dt><dd>${typesOf(f).join('、')}</dd></div><div><dt>字幕</dt><dd>${f.subtitles?.length?f.subtitles.map(sub=>escape(sub.label)).join('、'):'暂无字幕'}</dd></div></dl></section>${section('下一部好故事','也许你还会喜欢这些影像。',films.filter(x=>x.id!==f.id).slice(0,5))}</div>`;}
function watch(f){return `<div class="content-wrap watch-page"><div class="watch-top"><a href="${filmRoute('film',f)}" class="text-link">返回影片详情</a><span class="mock-pill">${f.relay||f.sources?.some(source=>source.relay)?sourcesOf(f).some(source=>source.relay?.envelope)?'片源待公开':'TapeRelay 片源':f.video||f.sources?.length?'外部片源':f.demo?'演示播放 · 非正片':'暂无片源'}</span></div><video id="player" ${posterMarker(f)} controls playsinline preload="metadata" poster="${f.image}"></video>${posterNote(f)}<div class="player-feedback"><p id="player-status" class="player-status" role="status"></p><button type="button" id="retry-playback" class="text-link" hidden>重试播放</button></div><div class="watch-info"><div><h1>${f.title}</h1><p>${f.year} · ${typesOf(f).join(' / ')} · 导演 ${f.director}</p></div><div class="watch-actions"><button class="button glass" data-save="${f.id}">${saved.has(f.id)?'✓ 已收藏':'＋ 加入片单'}</button><button class="button glass" data-share="${f.id}">分享</button></div></div><div class="playback-options"><label>清晰度 <select id="quality-select" aria-label="清晰度">${sourcesOf(f).map(source=>`<option value="${source.id}">${escape(source.label)}</option>`).join('')}</select></label><label>字幕 <select id="subtitle-select" aria-label="字幕"><option value="-1">关闭字幕</option>${(f.subtitles||[]).map((sub,i)=>`<option value="${i}">${escape(sub.label)}</option>`).join('')}</select></label><button id="clear-progress" class="text-link">清除本片观看进度</button></div>${section('接下来，看点什么','故事散场，下一个世界正在等待。',films.filter(x=>x.id!==f.id).slice(0,5))}</div>`;}
function render(){updateAppearance();posterCleanup();playerCleanup?.();playerCleanup=null;films=readCatalog(previewCircuit).filter(f=>f.status==='published').map(f=>Object.fromEntries(Object.entries(f).map(([k,v])=>[k,typeof v==='string'?escape(v):k==='types'?v.map(escape):v])));const [path,params='']=location.hash.slice(1).split('?');const parts=(path||'/').split('/');const page=parts[1]||'home';const f=films.find(x=>x.id===parts[2]);document.querySelectorAll('[data-nav]').forEach(n=>n.classList.toggle('active',n.dataset.nav===page));setSearchOpen(false);if(page==='about')aboutLink.setAttribute('aria-current','page');else aboutLink.removeAttribute('aria-current');document.title=`${f?f.title+' — ':''}${siteTitle} · 好故事，自由放映`;if(page==='library'||page==='collection'){const searchParams=new URLSearchParams(params);const cat=searchParams.get('category');if(cat)filter=cat;if(searchParams.has('q'))query=searchParams.get('q');app.innerHTML=library(page==='collection');}else if(page==='film'&&f)app.innerHTML=detail(f);else if(page==='watch'&&f){app.innerHTML=watch(f);setupPlayer(f);}else if(page==='home')app.innerHTML=films.length?home():'<div class="empty-state"><h1>影厅正在准备中</h1><p>暂无上架影片，请稍后再来。</p></div>';else if(page==='about')app.innerHTML=`<div class="content-wrap library-page"><span class="eyebrow orange">BUILT IN THE OPEN</span><h1>影像自由，故事无界。</h1><p class="page-subtitle">YouTape 是一个面向 DeWEB 与 TapeRelay 的开源影视网站项目。</p><section class="detail-body"><h2>当前版本</h2><p>默认片库使用虚构演示数据；维护者可以通过本地工具连接钱包、上传视频并发布公开片库。无需账号或钱包，收藏和观看进度仅保存在当前浏览器。</p><h2>素材说明</h2><p>影片标题、导演及简介均为演示数据；氛围图片来自 Unsplash；播放器使用 Big Buck Bunny 公开演示视频，并非列表影片正片。</p><h2>参与共建</h2><p>项目源码已开放，可按照 README 在本地运行。<a href="https://github.com/xiaozhanyangx/OpenYouTape" target="_blank" rel="noopener">访问 GitHub 仓库</a>。</p><a class="button primary" href="#/library">探索片库</a></section></div>`;else app.innerHTML='<div class="empty-state"><h1>这个故事还未上架</h1><a class="button primary" href="#/library">返回片库</a></div>';posterCleanup=hydratePosters(app,films);persist();}
let playerCleanup=null;
function setupPlayer(f){const v=document.querySelector('#player');v.addEventListener('loadedmetadata',()=>{const t=Number(history[f.id]?.time);if(t>0&&t<v.duration-5)v.currentTime=t;},{once:true});let last=0;v.addEventListener('timeupdate',()=>{if(Math.abs(v.currentTime-last)<3)return;last=v.currentTime;history[f.id]={time:v.currentTime,updatedAt:Date.now()};persist();});v.addEventListener('ended',()=>{delete history[f.id];persist();});document.querySelector('#clear-progress').onclick=()=>{delete history[f.id];v.currentTime=0;persist();toast('已清除本片观看进度');};playerCleanup=setupPlayback(f,v,document.querySelector('#player-status'));}
document.addEventListener('click',async e=>{const save=e.target.closest('[data-save]');if(save){const id=save.dataset.save;saved.has(id)?saved.delete(id):saved.add(id);const y=scrollY;const v=document.querySelector('#player');if(v){save.textContent=saved.has(id)?'✓ 已收藏':'＋ 加入片单';save.setAttribute('aria-pressed',String(saved.has(id)));persist();}else{render();scrollTo(0,y);}toast(saved.has(id)?'已加入我的片单':'已从片单移除');}const chip=e.target.closest('[data-filter]');if(chip){filter=chip.dataset.filter;render();}const share=e.target.closest('[data-share]');if(share){const url=new URL(location.href);url.hash=`/film/${share.dataset.share}`;try{await navigator.clipboard.writeText(url.href);toast('影片链接已复制');}catch{toast('请复制浏览器地址栏中的影片链接');}}});
document.addEventListener('input',e=>{if(e.target.id==='library-search'){query=e.target.value;const pos=e.target.selectionStart;render();const input=document.querySelector('#library-search');input.focus();try{input.setSelectionRange(pos,pos);}catch{}}});
searchToggle.addEventListener('click',()=>setSearchOpen(searchPanel.hidden));
document.querySelector('#search-close').addEventListener('click',()=>setSearchOpen(false,true));
document.querySelector('#search-form').addEventListener('submit',event=>{
 event.preventDefault();
 query=searchInput.value.trim();
 filter='全部';
 setSearchOpen(false,true);
 const destination=query?'#/library?q='+encodeURIComponent(query):'#/library';
 if(location.hash===destination)render();
 else location.hash=destination;
});
document.addEventListener('click',event=>{
 if(!searchPanel.hidden&&!searchPanel.contains(event.target)&&!searchToggle.contains(event.target))setSearchOpen(false);
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!searchPanel.hidden){event.preventDefault();setSearchOpen(false,true);}
});
window.addEventListener('hashchange',()=>{if(!location.hash.startsWith('#/library?')){filter='全部';query='';}render();scrollTo(0,0);});render();

window.addEventListener('storage',e=>{if(e.key===catalogKey(previewCircuit)||e.key===siteSettingsKey(previewCircuit))render();});
document.addEventListener('oyt-public-catalog',render);
