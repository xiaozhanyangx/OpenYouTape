import '../../shared/theme.js';
import {sourcesOf} from '../../shared/media.js';
import {playbackRates,setupPlayback} from './player-controls.js';
import {prepareRelayPlayback} from '../../shared/relay-playback.js';
import {brandMark} from '../../shared/brand.js';
import {attachPoster,hydratePosters,posterSource,posterMarker} from '../../shared/relay-posters.js';
let posterCleanup=()=>{};
import {readCatalog,readSiteSettings,catalogKey,getPublicCatalogStatus,selectFeaturedFilms} from '../../shared/catalog.js';
import {DEFAULT_SITE_TITLE,MAX_LOGO_BYTES,siteSettingsKey} from '../../shared/site-settings.js';
let films=[],categoryNames=[];
const captionChoices=new Map();
document.querySelector('[data-brand-mark]').innerHTML=brandMark;
const seoFilmIds=new Set((document.documentElement.dataset.seoFilms||'').split(' '));
function filmRoute(page,film){
 if(page==='film'&&seoFilmIds.has(film.id))return '/films/'+film.id+'/';
 const route='#/'+page+'/'+film.id;
 // A canonical detail page has a root <base>. Keep playback on that document
 // so its prepared reader survives the transition.
 return page==='watch'&&document.documentElement.dataset.seoRoute
  ? location.pathname+location.search+route
  : route;
}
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
 if(site.logo)logoCleanup=attachPoster(logo,site.logo,{maxBytes:MAX_LOGO_BYTES});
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
function card(f){return `<article class="film-card"><a href="${filmRoute('film',f)}" class="poster" style="--poster-color:${f.color}"><img ${posterMarker(f)} src="${posterSource(f)}" alt="${f.title}的氛围配图" loading="lazy"><span class="poster-shade"></span><span class="poster-tag">${typesOf(f)[0]}</span><span class="poster-play">▶</span><span class="duration">${f.length} 分钟</span></a><button class="save-card ${saved.has(f.id)?'is-saved':''}" data-save="${f.id}" aria-label="${saved.has(f.id)?'取消收藏':'收藏'}${f.title}" aria-pressed="${saved.has(f.id)}">${saved.has(f.id)?'✓':'＋'}</button><div class="card-caption"><a href="${filmRoute('film',f)}">${f.title}</a><span>${f.year} <i>·</i> ${typesOf(f).join(' / ')}</span></div></article>`;}
function libraryHref(category='',search='',route='library'){
 const params=new URLSearchParams();
 if(category)params.set('category',category);
 if(search)params.set('q',search);
 return '#/'+route+(params.size?'?'+params:'');
}
function section(title,subtitle,items,{more='#/library',label='浏览全部',category=false}={}){
 const link=more?`<a class="text-link" href="${escape(more)}" ${category?`aria-label="浏览更多 · ${title}"`:''}>${label} <span>↗</span></a>`:'';
 return `<section class="film-section${category?' category-section':''}"><div class="section-heading"><div><h2>${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${link}</div><div class="film-grid">${items.map(card).join('')}</div></section>`;
}
function categorySections(){
 return categoryNames.map(name=>{
  const title=escape(name);
  const matches=films.filter(film=>typesOf(film).includes(title)).slice(0,5);
  return section(title,'',matches,{category:true,more:libraryHref(name),label:'浏览更多'});
 }).join('');
}
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
let featuredId='',featuredTimer,rotationPaused=motionPreference.matches;
let featuredPosterCleanup=()=>{};
function featuredFilms(){
 return selectFeaturedFilms(films);
}
const staticFeaturedPosters=new Map((document.documentElement.dataset.featuredPosters??'').split(' ')
 .filter(name=>/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(name))
 .map(name=>[name.slice(0,64),'featured-posters/'+name]));
function stepFeatured(direction){
 const current=app.querySelector('.hero');
 const choices=featuredFilms();
 if(!current||choices.length<2)return;
 const index=Math.max(0,choices.findIndex(film=>film.id===featuredId));
 const next=(index+direction+choices.length)%choices.length;
 featuredId=choices[next].id;
 featuredPosterCleanup();
 current.insertAdjacentHTML('afterend',featuredSlide(choices[next],next+1,choices.length));
 const hero=current.nextElementSibling;
 current.remove();
 featuredPosterCleanup=hydratePosters(hero,films);
 if(!motionPreference.matches)hero.setAttribute('data-sliding',direction<0?'previous':'next');
 scheduleFeatured();
}
function scheduleFeatured(){
 clearTimeout(featuredTimer);
 if(rotationPaused||featuredFilms().length<2||!app.querySelector('.hero'))return;
 featuredTimer=setTimeout(()=>{
  if(document.hidden||app.querySelector('.hero:hover,.hero:focus-within'))scheduleFeatured();
  else stepFeatured(1);
 },7000);
}
function featuredControls(position,total){
 if(total<2)return '';
 return `<div class="featured-controls" role="group" aria-label="精选幻灯片"><span class="featured-position" aria-label="第 ${position} 部，共 ${total} 部">${position} / ${total}</span><button type="button" data-feature-control="previous" aria-label="上一部精选">‹</button><button type="button" data-feature-control="next" aria-label="下一部精选">›</button><button type="button" data-feature-control="playback" aria-label="${rotationPaused?'播放精选幻灯片':'暂停精选幻灯片'}">${rotationPaused?'▶':'Ⅱ'}</button></div>`;
}
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-feature-control]');
 const action=button?.dataset.featureControl;
 if(!action)return;
 if(action==='playback'){
  rotationPaused=!rotationPaused;
  button.textContent=rotationPaused?'▶':'Ⅱ';
  button.setAttribute('aria-label',rotationPaused?'播放精选幻灯片':'暂停精选幻灯片');
  scheduleFeatured();
 }
 else stepFeatured(action==='previous'?-1:1);
 app.querySelector('[data-feature-control='+action+']')?.focus({preventScroll:true});
});
function featuredSlide(f,position,total){
 const staticPoster=staticFeaturedPosters.get(f.posterRelay?.manifest);
 return  `<section class="hero" aria-label="本周精选"><img class="hero-image" ${posterMarker(f)} ${staticPoster?'data-static-poster':''} src="${staticPoster??posterSource(f)}" alt="${f.title}的海报"><div class="hero-gradient"></div><div class="hero-content"><div class="eyebrow"><span class="orange-line"></span> 本周精选 <span class="eyebrow-light">WEEKLY SPOTLIGHT</span></div>${f.en&&f.en.trim().toLowerCase()!==f.title.trim().toLowerCase()?`<p class="hero-en">${f.en}</p>`:''}<h1>${f.title}</h1><div class="film-meta"><span class="outline-tag">${typesOf(f)[0]}</span><span>${f.year}</span><span>${f.length} 分钟</span><span>${f.demo?'演示影片':'精选影片'}</span></div>${f.desc?.trim()?`<p class="hero-description">${f.desc}</p>`:''}<div class="hero-actions"><a class="button primary" href="#/watch/${f.id}"><span>▶</span> 立即观看</a><a class="button glass" href="${filmRoute('film',f)}">影片详情</a><button class="round-button ${saved.has(f.id)?'is-saved':''}" data-save="${f.id}" aria-label="收藏${f.title}">${saved.has(f.id)?'✓':'＋'}</button></div><div class="hero-note"><span>◎</span> 自由观看，无需登录 <span class="note-dot">·</span> ${f.demo?'MOCK 精选影片':'本周精选影片'}</div></div><div class="hero-bottom"><span>每一个故事，都值得被看见。</span>${featuredControls(position,total)}</div></section>`;}
function home(){
 const choices=featuredFilms(),index=Math.max(0,choices.findIndex(film=>film.id===featuredId));
 const feature=choices[index],editorialFilm=films.find(film=>typesOf(film).includes('旅行'))||choices[0];
 featuredId=feature.id;
 return `${featuredSlide(feature,index+1,choices.length)}<div class="content-wrap"><div class="intro-bar"><p>好故事，自由放映。</p><span>一个开放、纯粹的线上影厅 <i>／</i> OPEN SOURCE CINEMA</span></div>${section('发现好片','放慢一点，把时间交给一个好故事。',films.slice(1,6))}<section class="editorial" ${posterMarker(editorialFilm)} style="--editorial-image:url('${posterSource(editorialFilm)}')"><div class="editorial-copy"><span class="eyebrow">YOUTAPE 主题影展</span><h2>走出去，<br>世界自有答案。</h2><p>穿过山川与海岸，在陌生的风景里，重新认识自己。</p><a class="button light" href="#/library?category=旅行">探索「在路上」影展 <span>↗</span></a></div><span class="editorial-caption">ON THE ROAD<br><small>影像里的远方</small></span></section>${Object.keys(history).length?section('继续观看','好故事，接着上次的地方。',films.filter(f=>history[f.id]),{more:null}):''}${section('值得停留的影像','独立视角，真实表达。', films.slice(-5))}${categorySections()}<section class="manifesto"><div><h2>影像自由，故事无界。</h2><p>YouTape 是一个开源影视网站项目。让观看更简单，让分享更开放。</p></div><span class="manifesto-label">BUILT IN THE OPEN</span></section></div>`;}
function library(collection=false){const list=films.filter(f=>(!collection||saved.has(f.id))&&(filter==='全部'||typesOf(f).includes(escape(filter)))&&(`${f.title}${f.en}${f.director}${typesOf(f).join('')}`.toLowerCase().includes(query.toLowerCase())));return `<div class="content-wrap library-page"><div class="eyebrow orange">YOUR OPEN CINEMA</div><h1>${collection?'我的片单':'每一次发现，都是新的开始。'}</h1><p class="page-subtitle">${collection?'把喜欢的故事留在这里。收藏仅保存在当前浏览器。':'从山野到城市，从远方到日常，找到此刻想看的故事。'}</p><div class="library-toolbar"><div class="filter-chips">${['全部',...categoryNames].map(c=>`<button type="button" data-filter="${escape(c)}" class="chip ${filter===c?'active':''}" aria-pressed="${filter===c}">${escape(c)}</button>`).join('')}</div><label class="library-search"><span>⌕</span><input id="library-search" type="search" placeholder="搜索影片或导演" value="${escape(query)}" aria-label="搜索影片或导演"></label></div><div class="result-count">${list.length} 部影片 <span>${films.every(f=>f.demo)?'演示片库':'影片目录'}</span></div><div class="film-grid library-grid">${list.map(card).join('')}</div>${!list.length?'<div class="empty-state"><span>◯</span><h2>还没有找到影片</h2><p>试试其他关键词，或去片库收藏喜欢的故事。</p><a class="button glass" href="#/library">浏览全部影片</a></div>':''}</div>`;}
function detail(f){return `<section class="detail-hero" ${posterMarker(f)} style="background-image:linear-gradient(90deg,rgba(16,17,16,.97),rgba(16,17,16,.3)),linear-gradient(0deg,#101110,transparent),url('${posterSource(f)}')"><div class="content-wrap"><a href="#/library" class="text-link">返回片库</a><div class="detail-copy"><span class="eyebrow orange">${f.en}</span><h1>${f.title}</h1><div class="film-meta"><span class="outline-tag">${typesOf(f)[0]}</span><span>${f.year}</span><span>${f.length} 分钟</span><span>导演 ${f.director}</span></div><p>${f.desc}</p><div class="hero-actions"><a class="button primary" href="${filmRoute('watch',f)}">▶ ${history[f.id]?'继续观看':'立即观看'}</a><button class="button glass" data-save="${f.id}">${saved.has(f.id)?'✓ 已加入片单':'＋ 加入片单'}</button><button class="button glass" data-share="${f.id}">分享影片</button></div>${posterNote(f)}<div class="mock-notice">${f.demo?'Mock 影片 · 标题、简介与制作人员为虚构数据；图片为氛围配图，播放页使用公开演示视频。':'影片资料由本站维护者提供。'}</div></div></div></section><div class="content-wrap detail-body"><section><h2>关于这部影片</h2><p>${f.desc}</p><dl><div><dt>导演</dt><dd>${f.director}</dd></div><div><dt>年份</dt><dd>${f.year}</dd></div><div><dt>影片类型</dt><dd>${typesOf(f).join('、')}</dd></div><div><dt>字幕</dt><dd>${f.subtitles?.length?f.subtitles.map(sub=>escape(sub.label)).join('、'):'暂无字幕'}</dd></div></dl></section>${section('下一部好故事','也许你还会喜欢这些影像。',films.filter(x=>x.id!==f.id).slice(0,5))}</div>`;}
function watch(f){return `<div class="content-wrap watch-page"><div class="watch-top"><a href="${filmRoute('film',f)}" class="text-link">返回影片详情</a><span class="mock-pill">${f.relay||f.sources?.some(source=>source.relay)?sourcesOf(f).some(source=>source.relay?.envelope)?'片源待公开':'TapeRelay 片源':f.video||f.sources?.length?'外部片源':f.demo?'演示播放 · 非正片':'暂无片源'}</span></div><video id="player" ${posterMarker(f)} controls playsinline preload="metadata" poster="${posterSource(f)}"></video>${posterNote(f)}<div class="player-feedback"><p id="player-status" class="player-status" role="status"></p><button type="button" id="retry-playback" class="text-link" hidden>重试播放</button></div><div class="watch-info"><div><h1>${f.title}</h1><p>${f.year} · ${typesOf(f).join(' / ')} · 导演 ${f.director}</p></div><div class="watch-actions"><button class="button glass" data-save="${f.id}">${saved.has(f.id)?'✓ 已收藏':'＋ 加入片单'}</button><button class="button glass" data-share="${f.id}">分享</button></div></div><div class="playback-options"><label>倍速 <select id="playback-rate" aria-label="播放倍速">${playbackRates.map(rate=>`<option value="${rate}">${rate}×${rate===1?'（正常）':''}</option>`).join('')}</select></label><label>清晰度 <select id="quality-select" aria-label="清晰度">${sourcesOf(f).map(source=>`<option value="${source.id}">${escape(source.label)}</option>`).join('')}</select></label><label>字幕 <select id="subtitle-select" aria-label="字幕"><option value="-1">关闭字幕</option>${(f.subtitles||[]).map((sub,i)=>`<option value="${i}">${escape(sub.label)}</option>`).join('')}</select></label><button id="clear-progress" class="text-link">清除本片观看进度</button></div><p id="caption-status" class="player-status" role="status"></p>${section('接下来，看点什么','故事散场，下一个世界正在等待。',films.filter(x=>x.id!==f.id).slice(0,5))}</div>`;}
function missingFilm(){
 const status=getPublicCatalogStatus();
 if(status==='loading')return '<div class="empty-state" data-catalog-pending role="status"><h1>正在查找影片</h1><p>正在核对 TapeRelay 上的最新片库。</p></div>';
 if(status==='error')return '<div class="empty-state" data-catalog-pending><h1>暂时无法确认影片</h1><p>未能读取最新片库，可以重试。</p><button type="button" class="button glass" data-retry-catalog>重试查找</button></div>';
 return '<div class="empty-state"><h1>这个故事还未上架</h1><a class="button glass" href="#/library">返回片库</a></div>';
}
let warmedFilm, activeFilm;
function playbackSnapshot({updatedAt,...film}){
 return JSON.stringify(film);
}
function syncPlaybackWarmup(page,film){
 const ref=sourcesOf(film??{}).at(0)?.relay;
 const key=ref&&!ref.envelope?JSON.stringify(ref):null;
 if(warmedFilm&&(warmedFilm.key!==key||!['watch','film'].includes(page)||warmedFilm.preparation.failed)){
  warmedFilm.preparation.close();
  warmedFilm=null;
 }
 if(page==='watch'){
  const preparation=warmedFilm?.preparation;
  warmedFilm=null;
  return preparation??(key?prepareRelayPlayback(ref,{prebuffer:true}):undefined);
 }
 if(page==='film'&&key&&!warmedFilm&&!navigator.connection?.saveData){
  warmedFilm={key,preparation:prepareRelayPlayback(ref,{prebuffer:true})};
 }
}

function refreshCatalog(){
 if(activeFilm){
  const latest=readCatalog(previewCircuit).find(f=>f.id===activeFilm.id&&f.status==='published');
  if(latest&&playbackSnapshot(latest)===activeFilm.snapshot){
   updateAppearance();
   document.title=latest.title+'｜'+siteTitle;
   return;
  }
 }
 render();
}
function render(){clearTimeout(featuredTimer);updateAppearance();posterCleanup();featuredPosterCleanup();featuredPosterCleanup=()=>{};playerCleanup?.();playerCleanup=null;activeFilm=null;const published=readCatalog(previewCircuit).filter(f=>f.status==='published');categoryNames=[...new Set(published.flatMap(typesOf))].filter(name=>name!=='全部');films=published.map(f=>Object.fromEntries(Object.entries(f).map(([k,v])=>[k,typeof v==='string'?escape(v):k==='types'?v.map(escape):v])));const [path,params='']=(location.hash.slice(1)||document.documentElement.dataset.seoRoute||'').split('?');const parts=(path||'/').split('/');const page=parts[1]||'home';const f=films.find(x=>x.id===parts[2]);const prepared=syncPlaybackWarmup(page,f);document.querySelectorAll('[data-nav]').forEach(n=>n.classList.toggle('active',n.dataset.nav===page));setSearchOpen(false);if(page==='about')aboutLink.setAttribute('aria-current','page');else aboutLink.removeAttribute('aria-current');const selectedFilm=published.find(item=>item.id===parts[2]);const filmTitle=selectedFilm?.title;document.title=filmTitle?filmTitle+'｜'+siteTitle:page==='home'&&siteTitle===DEFAULT_SITE_TITLE&&document.documentElement.dataset.homeTitle?document.documentElement.dataset.homeTitle:siteTitle+' · 好故事，自由放映';if(page==='library'||page==='collection'){const searchParams=new URLSearchParams(params);const cat=searchParams.get('category');filter=categoryNames.includes(cat)?cat:'全部';query=searchParams.get('q')||'';app.innerHTML=library(page==='collection');}else if(page==='film'&&f)app.innerHTML=detail(f);else if(page==='watch'&&f){app.innerHTML=watch(f);activeFilm={id:f.id,snapshot:playbackSnapshot(selectedFilm)};setupPlayer(f,prepared);}else if(page==='home')app.innerHTML=films.length?home():'<div class="empty-state"><h1>影厅正在准备中</h1><p>暂无上架影片，请稍后再来。</p></div>';else if(page==='about')app.innerHTML=`<div class="content-wrap library-page"><span class="eyebrow orange">HOW IT WORKS</span><h1>一个没有后端的影厅。</h1><p class="page-subtitle">YouTape 把网页、片库和影片文件分别放在链上与分布式存储中，观众浏览器直接读取、校验并播放。</p><section class="detail-body"><h2>网页从哪里来</h2><p>观众端是一组静态页面，发布在 DeWEB 链上容器里，也可以部署到普通静态托管平台。页面打开后不依赖常驻业务服务器，所有内容都由浏览器按引用直接获取。</p><h2>片库如何更新</h2><p>维护者在本地管理后台编辑影片，用钱包签名更新 TapeRelay 上名为 catalog 的入口，入口指向当前已上架影片组成的片库 JSON。浏览器读取时先核对电路持有人与入口签名，再按入口定位片库，因此日常上架、下架只需签名，不必重新部署网页，也不产生链上手续费。</p><h2>影片文件怎么播放</h2><p>视频、海报和字幕存放在 TapeRelay 的多个节点上，以内容哈希标识。播放器只读取需要的片段，边下边播，拖动进度条时加载对应位置的数据；读取结果按哈希校验，节点不可用时自动尝试其他副本。</p><h2>权限与账号</h2><p>维护者身份就是持有网站电路的钱包，管理后台通过一次签名获得临时授权，不需要注册账号、密码或额外数据库。观众完全匿名，无需连接钱包，收藏与观看进度只保存在当前浏览器。</p><h2>边界</h2><p>去中心化指的是网页的链上发布、片库与文件的分布式存储，以及客户端的内容校验，并不等于没有服务器。视频仍由 TapeRelay 节点提供，链上读取依赖 RPC，节点的独立性与持续运营会影响可用性，存储套餐也需要按实际服务续费。</p><a class="button primary" href="#/library">探索片库</a></section></div>`;else app.innerHTML=missingFilm();const hero=app.querySelector('.hero');if(hero)featuredPosterCleanup=hydratePosters(hero,films);posterCleanup=hydratePosters(hero?.nextElementSibling??app,films);scheduleFeatured();persist();}
let playerCleanup=null;
let playbackRate=1;
function setupPlayer(f,prepared){const v=document.querySelector('#player');const resumeEvent=globalThis.ManagedMediaSource&&sourcesOf(f)[0]?.relay?'loadeddata':'loadedmetadata';v.addEventListener(resumeEvent,()=>{const t=Number(history[f.id]?.time);if(t>0&&t<v.duration-5)v.currentTime=t;},{once:true});let last=0;v.addEventListener('timeupdate',()=>{if(Math.abs(v.currentTime-last)<3)return;last=v.currentTime;history[f.id]={time:v.currentTime,updatedAt:Date.now()};persist();});v.addEventListener('ended',()=>{delete history[f.id];persist();});document.querySelector('#clear-progress').onclick=()=>{delete history[f.id];v.currentTime=0;persist();toast('已清除本片观看进度');};playerCleanup=setupPlayback(f,v,document.querySelector('#player-status'),{prepared,playbackRate,rememberRate:rate=>{playbackRate=rate;},captionChoice:captionChoices.get(f.id),rememberCaption:language=>captionChoices.set(f.id,language)});}
document.addEventListener('click',async e=>{const save=e.target.closest('[data-save]');if(save){const id=save.dataset.save;saved.has(id)?saved.delete(id):saved.add(id);const y=scrollY;const v=document.querySelector('#player');if(v){save.textContent=saved.has(id)?'✓ 已收藏':'＋ 加入片单';save.setAttribute('aria-pressed',String(saved.has(id)));persist();}else{render();scrollTo(0,y);}toast(saved.has(id)?'已加入我的片单':'已从片单移除');}const chip=e.target.closest('[data-filter]');if(chip){const route=location.hash.startsWith('#/collection')?'collection':'library';window.history.replaceState(window.history.state,'',libraryHref(chip.dataset.filter==='全部'?'':chip.dataset.filter,query,route));render();[...app.querySelectorAll('[data-filter]')].find(button=>button.dataset.filter===filter)?.focus();}const share=e.target.closest('[data-share]');if(share){const url=new URL(filmRoute('film',{id:share.dataset.share}),document.baseURI);try{await navigator.clipboard.writeText(url.href);toast('影片链接已复制');}catch{toast('请复制浏览器地址栏中的影片链接');}}});
document.addEventListener('input',e=>{if(e.target.id==='library-search'){const route=location.hash.startsWith('#/collection')?'collection':'library';window.history.replaceState(window.history.state,'',libraryHref(filter==='全部'?'':filter,e.target.value,route));const pos=e.target.selectionStart;render();const input=document.querySelector('#library-search');input.focus();try{input.setSelectionRange(pos,pos);}catch{}}});
searchToggle.addEventListener('click',()=>setSearchOpen(searchPanel.hidden));
document.querySelector('#search-close').addEventListener('click',()=>setSearchOpen(false,true));
document.querySelector('#search-form').addEventListener('submit',event=>{
 event.preventDefault();
 query=searchInput.value.trim();
 filter='全部';
 setSearchOpen(false,true);
 const destination=libraryHref('',query);
 const url=new URL(destination,document.baseURI);
 if(url.pathname!==location.pathname)location.assign(url);
 else if(location.hash===destination)render();
 else location.hash=destination;
});
document.addEventListener('click',event=>{
 if(!searchPanel.hidden&&!searchPanel.contains(event.target)&&!searchToggle.contains(event.target))setSearchOpen(false);
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!searchPanel.hidden){event.preventDefault();setSearchOpen(false,true);}
});
window.addEventListener('hashchange',()=>{render();scrollTo(0,0);});render();

window.addEventListener('storage',e=>{if(e.key===catalogKey(previewCircuit)||e.key===siteSettingsKey(previewCircuit))refreshCatalog();});
document.addEventListener('oyt-public-catalog',refreshCatalog);

document.addEventListener('oyt-catalog-check-state',()=>{if(app.querySelector('[data-catalog-pending]'))render();});
