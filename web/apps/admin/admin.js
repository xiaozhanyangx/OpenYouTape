import '../../shared/theme.js';
import {openRelayVideo} from '../../shared/relay-read.js';
import {hydratePosters,attachPoster,posterSource,posterMarker} from '../../shared/relay-posters.js';
let posterCleanup=()=>{},previewCleanup=()=>{};
import {setupIntegration} from './integration.js';
import {removeAsset} from './resources.js';
import {readCatalog,writeCatalog,validateCatalog,types,KEY} from '../../shared/catalog.js';
const root=document.querySelector('#admin-app'),editor=document.querySelector('#editor'),form=document.querySelector('#film-form');
let films=readCatalog(),tab='overview',search='',status='all',categoryFilter='',yearFilter='',editing=null,editingTypes=[];
let activeEditorRoute='',editorVisit=0,editorReturn='films',editorPane='info';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={published:'已上架',draft:'草稿',offline:'已下架'};
const typesOf=f=>Array.isArray(f.types)&&f.types.length?f.types:[f.type];
const allTypes=()=>[...new Set([...types,...films.flatMap(typesOf)])];
const time=s=>new Date(s).toLocaleDateString('zh-CN');
function toast(s){const el=document.querySelector('#toast');el.textContent=s;el.classList.add('show');clearTimeout(window.t);window.t=setTimeout(()=>el.classList.remove('show'),3000);}
function save(next){try{films=writeCatalog(next);integration?.invalidatePlan();render();return true;}catch(e){toast('保存失败：'+e.message);return false;}}
const button=(text,action,cls='glass')=>`<button class="button ${cls}" data-action="${action}">${text}</button>`;
function heading(title,copy,actions=''){return `<div class="admin-heading"><div><span class="eyebrow orange">YOUR CINEMA, YOUR STORIES</span><h1>${title}</h1><p>${copy}</p></div><div class="heading-actions">${actions}</div></div>`;}
function stats(){return `<div class="stats-grid">${[['片库总数',films.length,'部影片'],['已上架',films.filter(f=>f.status==='published').length,'面向观众展示'],['待发布草稿',films.filter(f=>f.status==='draft').length,'等待下一个好故事'],['影片分类',new Set(films.flatMap(typesOf)).size,'种独立视角']].map(([k,n,d])=>`<div class="stat-card"><span>${k}</span><strong>${n}<small>${d==='部影片'?d:''}</small></strong><p>${d==='部影片'?'影片信息已保存在本地':d}</p></div>`).join('')}</div>`;}
function table(items){return `<div class="table-scroll"><table><thead><tr><th>影片</th><th>分类 / 年份</th><th>时长</th><th>状态</th><th>最近修改</th><th>操作</th></tr></thead><tbody>${items.map(f=>`<tr><td><div class="table-film">${f.image||f.posterRelay?`<img ${posterMarker(f)} src="${f.posterRelay?posterSource(f):esc(f.image)}" alt="" loading="lazy">`:'<span class="poster-placeholder">▶</span>'}<div><strong>${esc(f.title)} ${f.featured?'<span class="featured-label">精选</span>':''}</strong><small>${esc(f.director)||'未填写导演'} · ${esc(f.id)}</small></div></div></td><td>${esc(typesOf(f).join(' / '))}<small>${f.year}</small></td><td>${f.length} 分钟</td><td><span class="status ${f.status}">${labels[f.status]}</span></td><td class="muted">${time(f.updatedAt)}</td><td><div class="row-actions"><button data-edit="${f.id}">编辑</button><button data-toggle="${f.id}">${f.status==='published'?'下架':'上架'}</button><button class="delete-link" data-delete="${f.id}" aria-label="删除${esc(f.title)}">删除</button></div></td></tr>`).join('')}</tbody></table>${!items.length?'<div class="admin-empty">暂无符合条件的影片</div>':''}</div>`;}
function overview(){return heading('每一个好故事，从这里开始。','管理影片、整理资源，为下一场放映做好准备。',button('＋ 新增影片','new','primary'))+stats()+`<div class="overview-panels"><section class="admin-panel"><div class="panel-heading"><div><h2>片库动态</h2><p>最近维护的影片</p></div><a href="#films">全部影片 ↗</a></div>${table([...films].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5))}</section><aside class="admin-panel checklist"><span class="eyebrow orange">GET READY</span><h2>发布前，检查一下</h2><p>一个清晰、完整的片库，<br>就是一场好放映的开始。</p><ul><li>检查影片名称与简介</li><li>配置海报和演示片源</li><li>选好首页精选影片</li><li>前往观众端检查效果</li></ul><a class="button glass" href="index.html" target="_blank">预览观众端 ↗</a><div class="mock-box">本地工作流<br><small>不伪造播放统计；远程操作与结果显示在顶部状态栏。</small></div></aside></div>`;}
function filmsPage(){
 const categories=[...new Set(films.flatMap(typesOf))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
 const years=[...new Set(films.map(f=>f.year))].sort((a,b)=>b-a);
 if(categoryFilter&&!categories.includes(categoryFilter))categoryFilter='';
 if(yearFilter&&!years.includes(Number(yearFilter)))yearFilter='';
 const items=films.filter(f=>(status==='all'||f.status===status)&&(!categoryFilter||typesOf(f).includes(categoryFilter))&&(!yearFilter||f.year===Number(yearFilter))&&`${f.title} ${f.director} ${f.id}`.toLowerCase().includes(search.toLowerCase()));
 const filtered=search||status!=='all'||categoryFilter||yearFilter;
 return heading('影片管理','让每一部作品，都有自己的位置。',button('导出片库','export')+button('＋ 新增影片','new','primary'))+`<section class="admin-panel"><div class="table-toolbar"><div class="filter-chips">${[['all','全部影片'],['published','已上架'],['draft','草稿'],['offline','已下架']].map(([v,l])=>`<button data-status="${v}" class="chip ${status===v?'active':''}">${l}</button>`).join('')}</div><input id="admin-search" type="search" placeholder="搜索片名、导演或编号" aria-label="搜索影片" value="${esc(search)}"></div><div class="catalog-filters"><div class="catalog-filter"><label for="admin-category">分类</label><select id="admin-category"><option value="">全部分类</option>${categories.map(type=>`<option value="${esc(type)}" ${categoryFilter===type?'selected':''}>${esc(type)}</option>`).join('')}</select></div><div class="catalog-filter"><label for="admin-year">年份</label><select id="admin-year"><option value="">全部年份</option>${years.map(year=>`<option value="${year}" ${yearFilter===String(year)?'selected':''}>${year} 年</option>`).join('')}</select></div><button class="button glass" data-action="reset-filters" ${filtered?'':'disabled'}>清除筛选</button></div><div class="table-caption" role="status">共 ${items.length} 部影片 <span>片库总计 ${films.length} 部 · 修改即时保存在当前浏览器</span></div>${table(items)}</section>`;
}
function resources(){return heading('资源清单','查看影片资源与文件引用，上传或移除请在影片编辑页的资源标签页操作。')+`<section class="admin-panel">${films.length?films.map(f=>`<div class="resource-row"><div class="resource-icon">▧</div><div><strong>${esc(f.title)}</strong><p>海报：${f.posterRelay?'TapeRelay 已上传':f.image?`<a href="${esc(f.image)}" target="_blank" rel="noopener">查看外部图片 ↗</a>`:'未配置'}　 ·　片源：${f.relay?'TapeRelay 已上传':f.video?'已配置外部视频':'默认演示视频'}${(f.sources||[]).length?'　 ·　清晰度：'+f.sources.map(s=>esc(s.label)).join(' / '):''}${(f.subtitles||[]).length?'　 ·　字幕：'+f.subtitles.map(s=>esc(s.label)).join(' / '):''}</p><span class="muted">${f.relay?'TapeRelay 清单：'+esc(f.relay.manifest):'外部资源 · 未验证可用性'}</span></div><button class="button glass" data-edit="${f.id}" data-editor-start="video">管理资源</button></div>`).join(''):'<div class="admin-empty">添加影片后可配置资源</div>'}</section>`;}
function categories(){return heading('分类管理','编辑分类名称，修改将同步应用于该分类下所有影片。')+`<div class="category-grid">${allTypes().map((type,i)=>`<section class="admin-panel category-card"><span class="category-icon">▦</span><h2>${esc(type)}</h2><p>${films.filter(f=>typesOf(f).includes(type)).length} 部影片</p><form class="rename-form" data-category="${i}"><label class="sr-only" for="cat-${i}">分类名称</label><input id="cat-${i}" name="category" value="${esc(type)}" maxlength="150" required><button class="button glass">重命名</button></form></section>`).join('')}</div><p class="admin-note">新增分类：在影片编辑器的分类标签里输入新名称并添加即可。无影片的默认分类保留在编辑建议中。</p>`;}
function publish(){return heading('片库与发布','整理影片并更新 TapeRelay 片库，首次部署或网页升级时发布到 DeWEB。')+`<div class="publish-grid"><section class="admin-panel publish-card"><span class="eyebrow orange">LOCAL CATALOG</span><h2>片库数据</h2><p>导出当前完整片库（含草稿和下架影片），或导入 JSON 合并到现有片库。相同编号将被更新，其他影片保留。</p><div class="heading-actions">${button('导出 JSON','export','primary')}${button('导入 JSON','import')}</div><p class="admin-note">最多 500 部影片；导入前统一校验格式、资源链接及编号。建议修改前先导出备份。</p></section><section class="admin-panel publish-card"><span class="eyebrow">DEWEB × TAPERELAY</span><h2>发布工作流</h2><p>本地上架后，点击“更新片库”，钱包签名完成后观众刷新即可看到。网页部署单独操作。</p><div class="publish-step"><span>1</span> 本地编辑与预览 <b>可用</b></div><div class="publish-step"><span>2</span> TapeRelay 文件上传 <b class="muted">需钱包授权</b></div><div class="publish-step"><span>3</span> 片库签名更新 / DeWEB 网页部署 <b class="muted">需钱包授权</b></div></section></div>`;}
function readRoute(){
 const route=location.hash.slice(1)||'overview';
 const match=/^films\/(new|edit\/([a-z0-9-]{1,64}))(?:\/(info|video|poster|subtitle))?$/.exec(route);
 return match?{tab:'films',editorKey:match[1],filmId:match[2],pane:match[3]||'info'}:{tab:route};
}

function render(){
 posterCleanup();
 const route=readRoute();
 tab=route.tab;
 document.querySelectorAll('[data-tab]').forEach(link=>link.classList.toggle('active',link.dataset.tab===tab));
 const film=route.filmId?films.find(item=>item.id===route.filmId):null;
 if(route.editorKey&&(!route.filmId||film)){
  if(!root.contains(editor))root.replaceChildren(editor);
  editor.hidden=false;
  if(activeEditorRoute!==route.editorKey){
   closeVideo();previewCleanup();editorVisit++;
   activeEditorRoute=route.editorKey;
   populateEditor(film,route.pane);
   document.querySelector('#editor-title').focus({preventScroll:true});
   window.scrollTo(0,0);
  }else if(route.pane!==editorPane)showEditorTab(route.pane);
 }else{
  if(activeEditorRoute){closeVideo();previewCleanup();editor.hidden=true;activeEditorRoute='';editing=null;editorVisit++;}
  const pages={overview,films:filmsPage,resources,categories,publish};
  root.innerHTML=route.filmId
   ? '<div class="admin-empty"><p>未找到这部影片。</p><a class="button glass" href="#films">返回影片管理</a></div>'
   : (pages[tab]||overview)();
  posterCleanup=hydratePosters(root,films);
 }
 document.dispatchEvent(new Event('oyt-render'));
}
function showPoster(ref){previewCleanup();const box=document.querySelector('#poster-preview');box.replaceChildren();if(!ref){box.textContent='海报预览';return;}const img=document.createElement('img');img.alt='TapeRelay 海报预览';img.addEventListener('postererror',()=>{box.textContent='海报暂时无法加载，请稍后重试';},{once:true});box.append(img);previewCleanup=attachPoster(img,ref);}
function preview(){const film=films.find(f=>f.id===editing);showPoster(film?.posterRelay);}
let videoPlayback=null,videoGeneration=0,videoAbort;
function closeVideo(){videoGeneration++;videoAbort?.abort();videoAbort=null;if(videoPlayback){try{videoPlayback.close();}catch{}videoPlayback=null;}const video=editor.querySelector('#video-preview video');if(video){video.pause();video.removeAttribute('src');video.load();}}
function playbackNote(text){document.querySelector('#video-playback-status').textContent=text;}
async function showVideo(ref){
 closeVideo();
 const box=document.querySelector('#video-preview');
 const retry=editor.querySelector('[data-retry-preview]');
 retry.hidden=true;
 if(!ref){box.textContent='暂无视频，上传后在此预览';playbackNote('');return;}
 const video=document.createElement('video');
 video.controls=true;video.playsInline=true;video.preload='auto';box.replaceChildren(video);
 const generation=videoGeneration;
 videoAbort=new AbortController();
 const signal=videoAbort.signal;
 video.addEventListener('error',()=>{
  if(generation===videoGeneration)playbackNote('视频解码失败：'+(video.error?.message||'格式或编码不受支持，建议 MP4 / H.264'));
 });
 playbackNote('正在读取 TapeRelay 视频…');
 try{
  const sdk=await import('./sdk.bundle.js');
  let ready=false;
  const reader=await openRelayVideo(sdk,ref,{signal,onProgress:({received,size})=>{
   if(!signal.aborted&&!ready)playbackNote('正在读取视频数据… '+Math.floor(received/size*100)+'%');
  }});
  if(signal.aborted)return;
  const handle=await sdk.streamMedia(video,reader,{onError:error=>{
   if(!signal.aborted){playbackNote('视频流中断：'+error.message);retry.hidden=false;}
  }});
  if(signal.aborted){handle.close();return;}
  videoPlayback=handle;
  ready=true;
  playbackNote('视频已就绪，点击播放。');
 }catch(error){
  if(signal.aborted)return;
  retry.hidden=false;
  playbackNote('视频暂时无法播放：'+error.message);
  if(!video.src&&!video.srcObject)box.textContent='视频读取失败，可重新尝试。';
 }
}

function previewVideo(){const film=films.find(f=>f.id===editing);showVideo(film?.relay);}
function showEditorTab(name){editorPane=name;document.querySelectorAll('[data-editor-tab]').forEach(button=>button.setAttribute('aria-selected',button.dataset.editorTab===name?'true':'false'));document.querySelectorAll('#editor .editor-pane').forEach(pane=>pane.hidden=pane.id!=='editor-'+name+'-pane');if(name==='poster')preview();if(name==='video')previewVideo();else closeVideo();}
function renderEditorResources(){const film=editing?films.find(f=>f.id===editing):null;const fill=(selector,entries,empty)=>{document.querySelector(selector).innerHTML=entries.length?entries.map(([key,label])=>`<div class="resource-item"><span>${esc(label)}</span><button type="button" class="text-link" data-remove-resource="${key}">移除引用</button></div>`).join(''):`<p class="field-note">${empty}</p>`;};const videos=film?[...(film.relay?[['original','原始片源']]:[]),...(film.sources||[]).map(s=>['source:'+s.id,s.label])]:[];const posters=film?.posterRelay?[['poster','海报']]:[];const subtitles=film?(film.subtitles||[]).map(s=>['subtitle:'+s.lang,s.label+'字幕']):[];fill('#video-resource-list',videos,film?'暂无视频资源':'保存影片后即可上传资源');fill('#poster-resource-list',posters,film?'暂无海报资源':'保存影片后即可上传资源');fill('#subtitle-resource-list',subtitles,film?'暂无字幕资源':'保存影片后即可上传资源');if(film&&videos.length)document.querySelector('#video-resource-list').insertAdjacentHTML('beforeend','<p class="field-note"><button type="button" class="text-link" data-integrate="check-assets" data-film="'+esc(film.id)+'">检查并补齐副本</button></p>');for(const selector of ['#resource-poster-file','#resource-video-file','#resource-video-quality','#resource-subtitle-file','#resource-subtitle-language','[data-upload-resource]'])document.querySelectorAll(selector).forEach(control=>control.disabled=!film);const note=!film?'':integration?.ready()?'':'需在顶部登录钱包后才能上传。';for(const kind of ['video','poster','subtitle'])document.querySelector('#'+kind+'-resource-status').textContent=note;const copy=document.querySelector('#copy-status');if(copy)copy.textContent='';}
function renderTypePicker(){const tags=document.querySelector('#type-tags'),select=document.querySelector('#type-select');tags.innerHTML=editingTypes.map((name,index)=>`<span class="type-tag">${esc(name)}<button type="button" data-remove-type="${index}" aria-label="移除${esc(name)}">×</button></span>`).join('')||'<span class="type-empty">至少选择一个分类</span>';select.innerHTML='<option value="">添加已有分类…</option>'+allTypes().filter(name=>!editingTypes.includes(name)).map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');}
function addType(value){const name=String(value||'').trim();if(!name)return;if(name.length>150){toast('分类名称过长');return;}if(editingTypes.includes(name))return;if(editingTypes.length>=8){toast('每部影片最多 8 个分类');return;}editingTypes.push(name);renderTypePicker();}
function openEditor(id,pane='info'){
 editorReturn=tab==='resources'?'resources':'films';
 location.hash=(id?'films/edit/'+id:'films/new')+(pane==='info'?'':'/'+pane);
}

function populateEditor(existing,pane){
 editing=existing?.id||null;
 form.reset();
 form.querySelectorAll('input[type="file"]').forEach(input=>{input.value='';});
 document.querySelector('#form-error').textContent='';
 document.querySelector('#editor-title').textContent=existing?'编辑影片':'新增影片';
 const title=document.querySelector('#editor-film-name');
 title.textContent=existing?.title||'';title.hidden=!existing;
 const film=existing||{id:'film-'+Date.now().toString(36),year:new Date().getFullYear(),length:20,types:['短片'],status:'draft'};
 editingTypes=[...typesOf(film)];
 for(const [key,value] of Object.entries(film)){
  const input=form.elements.namedItem(key);
  if(!input)continue;
  if(input.type==='checkbox')input.checked=value;
  else input.value=value;
 }
 form.elements.id.readOnly=!!existing;
 renderTypePicker();preview();showEditorTab(pane);renderEditorResources();
}

form.addEventListener('invalid',()=>{if(editorPane!=='info')selectEditorTab('info');},true);
function selectEditorTab(pane){
 if(!activeEditorRoute)return;
 history.replaceState(history.state,'','#films/'+activeEditorRoute+(pane==='info'?'':'/'+pane));
 showEditorTab(pane);
}
function leaveEditor(){
 location.hash=editorReturn;
}
async function confirmDelete(f){const dialog=document.querySelector('#confirm-dialog');document.querySelector('#confirm-title').textContent='删除影片？';document.querySelector('#confirm-copy').textContent=`“${f.title}”将从本地片库移除。此操作不会删除远程视频文件。`;dialog.showModal();return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='yes'),{once:true}));}
document.addEventListener('click',async e=>{const el=e.target.closest('button');if(!el)return;if(el.hasAttribute('data-retry-preview')){previewVideo();return;}if(el.dataset.editorTab){selectEditorTab(el.dataset.editorTab);return;}if(el.dataset.removeType!==undefined){editingTypes.splice(Number(el.dataset.removeType),1);renderTypePicker();return;}if(el.id==='type-add'){addType(document.querySelector('#type-input').value);document.querySelector('#type-input').value='';return;}if(el.dataset.removeResource!==undefined){const film=editing?films.find(f=>f.id===editing):null;if(!film)return;if(save(films.map(f=>f.id===film.id?{...removeAsset(f,el.dataset.removeResource),updatedAt:new Date().toISOString()}:f))){renderEditorResources();preview();previewVideo();toast('已移除本地引用，点击“更新片库”同步网上内容');}return;}if(el.dataset.uploadResource){const visit=editorVisit;const kind=el.dataset.uploadResource,film=editing?films.find(f=>f.id===editing):null,status=document.querySelector('#'+kind+'-resource-status'),input=document.querySelector('#resource-'+kind+'-file');if(!film){status.textContent='请先保存影片再上传资源';return;}if(!integration?.ready()){status.textContent='需在顶部登录钱包后才能上传。';return;}const file=input.files[0];if(!file){status.textContent='请先选择资源文件';return;}const language=document.querySelector('#resource-subtitle-language').value,label=document.querySelector('#resource-subtitle-language').selectedOptions[0].textContent,quality=document.querySelector('#resource-video-quality').value;el.disabled=true;status.textContent='正在计算哈希并上传…';try{const result=await integration.uploadResource({filmId:film.id,kind,file,quality,language,label,onProgress:x=>{if(visit!==editorVisit)return;status.textContent=`上传 ${x.server}：${x.done}/${x.total}`+(x.done===x.total?'，等待副本确认…':'');}});if(visit!==editorVisit)return;input.value='';renderEditorResources();if(kind==='poster')showPoster(result.ref);else if(kind==='video'&&quality==='original'&&editorPane==='video')showVideo(result.ref);else preview();status.textContent='上传完成，引用已写入本地片库。';}catch(error){if(visit===editorVisit)status.textContent=error.message||'上传失败';}finally{if(visit===editorVisit)el.disabled=false;}return;}if(el.hasAttribute('data-close')){leaveEditor();return;}if(el.dataset.edit){openEditor(el.dataset.edit,el.dataset.editorStart);return;}if(el.dataset.toggle){const f=films.find(f=>f.id===el.dataset.toggle);if(f&&save(films.map(x=>x===f?{...x,status:x.status==='published'?'offline':'published',updatedAt:new Date().toISOString()}:x)))toast('已更新本地上架状态');return;}if(el.dataset.delete){const f=films.find(f=>f.id===el.dataset.delete);if(f&&await confirmDelete(f)&&save(films.filter(x=>x.id!==f.id)))toast('影片已删除');return;}if(el.dataset.status){status=el.dataset.status;render();return;}const action=el.dataset.action;if(action==='reset-filters'){search='';status='all';categoryFilter='';yearFilter='';render();return;}if(action==='new')openEditor();if(action==='export'){const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,films},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='youtape-catalog.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('片库已导出');}if(action==='import')document.querySelector('#import-file').click();});
form.addEventListener('submit',e=>{e.preventDefault();try{const f=Object.fromEntries(new FormData(form));f.types=[...editingTypes];f.featured=form.elements.featured.checked;f.demo=false;f.color=films.find(x=>x.id===editing)?.color||'#839582';const previous=films.find(x=>x.id===editing);if(previous){f.image=previous.image||'';f.video=previous.video||'';if(previous.relay)f.relay=previous.relay;if(previous.posterRelay)f.posterRelay=previous.posterRelay;if(previous.sources)f.sources=previous.sources;if(previous.subtitles)f.subtitles=previous.subtitles;}f.updatedAt=new Date().toISOString();if(!editing&&films.some(x=>x.id===f.id))throw new Error('影片编号已存在');const next=validateCatalog(editing?films.map(x=>x.id===editing?f:x):[f,...films]);if(save(next)){leaveEditor();toast('影片已保存，可到观众端查看');}}catch(err){document.querySelector('#form-error').textContent=err.message;}});
document.addEventListener('submit',e=>{const rename=e.target.closest('.rename-form');if(!rename)return;e.preventDefault();const old=allTypes()[Number(rename.dataset.category)],value=new FormData(rename).get('category').trim();if(!value)return;if(!films.some(f=>typesOf(f).includes(old))){toast('该默认分类暂无影片，请在新增影片时使用新分类名称');return;}if(save(films.map(f=>{if(!typesOf(f).includes(old))return f;const list=[...new Set(typesOf(f).map(name=>name===old?value:name))];return {...f,types:list,type:list[0],updatedAt:new Date().toISOString()};})))toast('分类已更新');});
document.addEventListener('input',e=>{if(e.target.id==='admin-search'){search=e.target.value;const caret=e.target.selectionStart;render();const input=document.querySelector('#admin-search');input.focus();try{input.setSelectionRange(caret,caret);}catch{}}});
document.addEventListener('change',e=>{if(e.target.id==='admin-category'){categoryFilter=e.target.value;render();document.querySelector('#admin-category').focus();}if(e.target.id==='admin-year'){yearFilter=e.target.value;render();document.querySelector('#admin-year').focus();}if(e.target.id==='type-select'){addType(e.target.value);e.target.value='';}});document.addEventListener('keydown',e=>{if(e.target.id==='type-input'&&e.key==='Enter'){e.preventDefault();addType(e.target.value);e.target.value='';}});
document.querySelector('#import-file').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>2*1024*1024)throw new Error('文件不能大于 2 MB');const data=JSON.parse(await file.text());const incoming=validateCatalog(Array.isArray(data)?data:data.films);const merged=new Map(films.map(f=>[f.id,f]));incoming.forEach(f=>merged.set(f.id,f));if(save([...merged.values()]))toast(`已合并 ${incoming.length} 部影片`);}catch(err){toast('导入失败：'+err.message);}finally{e.target.value='';}});
window.addEventListener('hashchange',()=>{if(!activeEditorRoute&&!readRoute().editorKey){search='';status='all';categoryFilter='';yearFilter='';}render();});window.addEventListener('storage',e=>{if(e.key===KEY){films=readCatalog();render();}});let integration;render();integration=setupIntegration({getFilms:()=>films,save,render});
