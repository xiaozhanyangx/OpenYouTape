import '../../shared/theme.js';
import {startRelayPlayback} from '../../shared/relay-playback.js';
import {hydratePosters,attachPoster,posterSource,posterMarker,posterPlaceholder} from '../../shared/relay-posters.js';
let posterCleanup=()=>{},previewCleanup=()=>{};
import {setupIntegration} from './integration.js';
import {removeAsset,resourceEntries} from './resources.js';
import {catalogKey,readCatalog,readStoredCatalog,writeCatalog,validateCatalog,types} from '../../shared/catalog.js';
import {readManagedSite,writeManagedSite} from '../../shared/site-settings.js';
import {abortable} from '../../shared/abortable.js';
import {encryptedRefs} from '../../shared/media.js';
import {localFileKey} from '../../shared/file-keys.js';
import {filmKeysFromLink} from './private-keys.js';
import {filmsView,resourceItem,filmStatusLabels as labels,filmTypes as typesOf} from './films-view.js';
import {icon} from './login-view.js';
import {brandMark} from '../../shared/brand.js';
import {createBulkEditor} from './bulk-editor.js';
const root=document.querySelector('#admin-app'),editor=document.querySelector('#editor'),form=document.querySelector('#film-form');
document.querySelector('.sidebar-mark').innerHTML=brandMark;
for(const element of document.querySelectorAll('[data-sidebar-icon]'))element.innerHTML=icon(element.dataset.sidebarIcon);
for(const element of editor.querySelectorAll('[data-editor-icon]'))element.innerHTML=icon(element.dataset.editorIcon);
editor.querySelector('.editor-outline').addEventListener('click',event=>{
 const button=event.target.closest('[data-editor-section]');
 if(button)focusEditorSection(button.dataset.editorSection);
});
let films=readCatalog(),tab='overview',search='',status='all',categoryFilter='',yearFilter='',editing=null,editingTypes=[];
let activeEditorRoute='',editorVisit=0,editorReturn='films';
let catalogCircuit='',catalogVisit=0,catalogLoad=null,siteLoading=false;
const openResources=new Set();
const uploadLabels={video:'上传视频',poster:'上传海报',subtitle:'上传字幕'};
const queuedUploads=[];
let videoProbe,fieldProbe,mediaMigration,activeUpload,bulkEditor,deletingFilm=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const allTypes=()=>[...new Set([...types,...films.flatMap(typesOf)])];
const time=s=>new Date(s).toLocaleDateString('zh-CN');
function toast(s){const el=document.querySelector('#toast');el.textContent=s;el.classList.add('show');clearTimeout(window.t);window.t=setTimeout(()=>el.classList.remove('show'),3000);}
function save(next){if(catalogLoad)return false;try{films=writeCatalog(next,catalogCircuit);integration?.catalogChanged();render();return true;}catch(e){toast('保存失败：'+e.message);return false;}}
function previewLink(){return catalogCircuit?`index.html?circuit=${encodeURIComponent(catalogCircuit)}`:'index.html';}

async function selectCatalog(circuit='',{load,signal}={}){
 const visit=++catalogVisit;
 if(circuit!==catalogCircuit){
  bulkEditor=null;
  dismissEditor();
  const dialog=document.querySelector('#confirm-dialog');
  if(dialog.open)dialog.close('');
  search='';status='all';categoryFilter='';yearFilter='';
  openResources.clear();
 }
 catalogCircuit=circuit;
 const stored=circuit?readStoredCatalog(circuit):readCatalog();
 films=stored??[];
 catalogLoad=stored?null:{error:''};
 siteLoading=!!load&&!readManagedSite(circuit);
 render();
 if(stored&&!siteLoading)return;
 try{
  const published=await abortable(load(),signal);
  if(visit!==catalogVisit||signal?.aborted)return;
  if(!readManagedSite(circuit))writeManagedSite(circuit,published?.site);
  if(!stored)films=readStoredCatalog(circuit)??(published?writeCatalog(published.films,circuit):[]);
  catalogLoad=null;
 }catch(error){
  if(visit!==catalogVisit||signal?.aborted)return;
  if(!stored)catalogLoad={error:error.message||'请检查网络后重试。'};
 }
 siteLoading=false;
 render();
}
const button=(text,action,cls='glass')=>`<button class="button ${cls}" data-action="${action}">${text}</button>`;
function heading(title,copy,actions=''){return `<div class="admin-heading"><div><span class="eyebrow orange">YOUR CINEMA, YOUR STORIES</span><h1>${title}</h1><p>${copy}</p></div><div class="heading-actions">${actions}</div></div>`;}
function stats(){return `<div class="stats-grid">${[['片库总数',films.length,'部影片'],['已上架',films.filter(f=>f.status==='published').length,'面向观众展示'],['待发布草稿',films.filter(f=>f.status==='draft').length,'等待下一个好故事'],['影片分类',new Set(films.flatMap(typesOf)).size,'种独立视角']].map(([k,n,d])=>`<div class="stat-card"><span>${k}</span><strong>${n}<small>${d==='部影片'?d:''}</small></strong><p>${d==='部影片'?'影片信息已保存在本地':d}</p></div>`).join('')}</div>`;}
function table(items){return `<div class="table-scroll"><table><thead><tr><th>影片</th><th>分类 / 年份</th><th>时长</th><th>状态</th><th>最近修改</th><th>操作</th></tr></thead><tbody>${items.map(f=>`<tr><td><div class="table-film">${f.image||f.posterRelay?`<img ${posterMarker(f)} src="${f.posterRelay?posterSource(f):esc(f.image)}" alt="" loading="lazy">`:'<span class="poster-placeholder">▶</span>'}<div><strong>${esc(f.title)} ${f.featured?'<span class="featured-label">精选</span>':''}</strong><small>${esc(f.director)||'未填写导演'} · ${esc(f.id)}</small></div></div></td><td>${esc(typesOf(f).join(' / '))}<small>${f.year}</small></td><td>${f.length} 分钟</td><td><span class="status ${f.status}">${labels[f.status]}</span></td><td class="muted">${time(f.updatedAt)}</td><td><div class="row-actions"><button data-edit="${f.id}">编辑</button><button data-toggle="${f.id}">${f.status==='published'?'下架':'上架'}</button><button class="delete-link" data-delete="${f.id}" aria-label="删除${esc(f.title)}">删除</button></div></td></tr>`).join('')}</tbody></table>${!items.length?'<div class="admin-empty">暂无符合条件的影片</div>':''}</div>`;}
function overview(){return heading('每一个好故事，从这里开始。','管理影片、整理资源，为下一场放映做好准备。',button('＋ 新增影片','new','primary'))+stats()+`<div class="overview-panels"><section class="admin-panel"><div class="panel-heading"><div><h2>片库动态</h2><p>最近维护的影片</p></div><a href="#films">全部影片 ↗</a></div>${table([...films].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5))}</section><aside class="admin-panel checklist"><span class="eyebrow orange">GET READY</span><h2>发布前，检查一下</h2><p>一个清晰、完整的片库，<br>就是一场好放映的开始。</p><ul><li>检查影片名称与简介</li><li>配置海报和演示片源</li><li>选好首页精选影片</li><li>前往观众端检查效果</li></ul><a class="button glass" href="${previewLink()}" target="_blank" rel="noopener">预览观众端 ↗</a><div class="mock-box">本地工作流<br><small>不伪造播放统计；远程操作与结果显示在顶部状态栏。</small></div></aside></div>`;}
function filmsPage(){
 const categories=[...new Set(films.flatMap(typesOf))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
 const years=[...new Set(films.map(f=>f.year))].sort((a,b)=>b-a);
 if(categoryFilter&&!categories.includes(categoryFilter))categoryFilter='';
 if(yearFilter&&!years.includes(Number(yearFilter)))yearFilter='';
 const items=films.filter(f=>(status==='all'||f.status===status)&&(!categoryFilter||typesOf(f).includes(categoryFilter))&&(!yearFilter||f.year===Number(yearFilter))&&`${f.title} ${f.director} ${f.id}`.toLowerCase().includes(search.toLowerCase()));
 return filmsView({films,items,categories,years,search,status,categoryFilter,yearFilter,openResources});
}

function categories(){return heading('分类管理','编辑分类名称，修改将同步应用于该分类下所有影片。')+`<div class="category-grid">${allTypes().map((type,i)=>`<section class="admin-panel category-card"><span class="category-icon">▦</span><h2>${esc(type)}</h2><p>${films.filter(f=>typesOf(f).includes(type)).length} 部影片</p><form class="rename-form" data-category="${i}"><label class="sr-only" for="cat-${i}">分类名称</label><input id="cat-${i}" name="category" value="${esc(type)}" maxlength="150" required><button class="button glass">重命名</button></form></section>`).join('')}</div><p class="admin-note">新增分类：在影片编辑器的分类标签里输入新名称并添加即可。无影片的默认分类保留在编辑建议中。</p>`;}
function publicationPage(area){return `<div class="release-workspace" id="publication-workspace" data-area="${area}"></div>`;}
function readRoute(){
 const requested=location.hash.slice(1)||'overview';
 const route=['resources','publish','catalog'].includes(requested)?'films':requested==='deweb'?'website':requested;
 if(route==='films/bulk')return {tab:'films',bulk:true};
 const match=/^films\/(new|edit\/([a-z0-9-]{1,64}))(?:\/(info|video|poster|subtitle))?$/.exec(route);
 return match?{tab:'films',editorKey:match[1],filmId:match[2],section:match[3]}:{tab:route};
}

function focusEditorSection(section){
 const heading=section?editor.querySelector('#editor-'+section+'-heading'):editor.querySelector('#editor-title');
 heading.focus({preventScroll:true});
 if(section)heading.closest('.editor-section').scrollIntoView({block:'start'});
 else window.scrollTo(0,0);
}

function dismissEditor(){
 if(!activeEditorRoute)return;
 videoProbe?.abort.abort();
 fieldProbe?.abort();
 closeVideo();previewCleanup();editor.hidden=true;activeEditorRoute='';editing=null;editorVisit++;
 renderLegacyMedia(null);
}

function makeBulkEditor(){
 const circuit=catalogCircuit;
 return createBulkEditor({
  getSession:()=>circuit&&circuit===catalogCircuit&&!catalogLoad?integration?.uploadSignal():null,
  canStart:()=>!deletingFilm&&!mediaMigration&&!activeUpload&&!queuedUploads.length,
  getFilmCount:()=>films.length,
  upload:options=>integration.uploadFilmAsset(options),
  saveFilm:(film,session)=>circuit===catalogCircuit&&integration.uploadSignal()===session&&save([...films,film]),
  confirmPublish:confirmCatalogUpdate,
  publish:(session,feedback)=>integration.publishCatalogFromUpload(session,feedback),
  readDuration:readVideoMinutes,
  onStateChange:syncUploadControls,
 });
}

function render({followEditorLink=false}={}){
 posterCleanup();
 const route=readRoute();
 tab=route.tab;
 for(const link of document.querySelectorAll('.sidebar-nav [data-tab]')){
  if(link.dataset.tab===tab)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 }
 document.querySelectorAll('[data-preview-site]').forEach(link=>{link.href=previewLink();});
 const film=route.filmId?films.find(item=>item.id===route.filmId):null;
 if(catalogLoad&&tab!=='website'&&tab!=='storage'){
  dismissEditor();
  const {error}=catalogLoad;
  root.innerHTML=`<section class="admin-panel admin-empty" aria-live="polite"><h2>${error?'片库暂时无法读取':'正在读取容器片库…'}</h2><p>${esc(catalogCircuit)}</p>${error?`<p>${esc(error)}</p><button class="button glass" data-integrate="reload-catalog">重新读取片库</button>`:'<p>正在核验 TapeRelay 上已发布的片库。</p>'}</section>`;
 }else if(route.bulk){
  dismissEditor();
  bulkEditor??=makeBulkEditor();
  if(!root.contains(bulkEditor.element)){
   root.replaceChildren(bulkEditor.element);
   bulkEditor.element.querySelector('h1').focus({preventScroll:true});
   window.scrollTo(0,0);
  }
 }else if(route.editorKey&&(!route.filmId||film)){
  if(!root.contains(editor))root.replaceChildren(editor);
  editor.hidden=false;
  if(activeEditorRoute!==route.editorKey){
   closeVideo();previewCleanup();editorVisit++;
   activeEditorRoute=route.editorKey;
   populateEditor(film);
   focusEditorSection(route.section);
  }else if(followEditorLink&&route.section)focusEditorSection(route.section);
 }else{
  dismissEditor();
  const pages={overview,films:filmsPage,categories,website:()=>publicationPage('website'),storage:()=>publicationPage('storage')};
  root.innerHTML=route.filmId
   ? '<div class="admin-empty"><p>未找到这部影片。</p><a class="button glass" href="#films">返回影片管理</a></div>'
   : (pages[tab]||overview)();
  posterCleanup=hydratePosters(root,films);
 }
 document.dispatchEvent(new Event('oyt-render'));
}
root.addEventListener('click',event=>{
 const button=event.target.closest('[data-film-resources]');
 if(!button)return;
 const id=button.dataset.filmResources;
 const row=document.getElementById(button.getAttribute('aria-controls'));
 if(!row)return;
 const expanded=row.hidden;
 if(expanded)openResources.add(id);
 else openResources.delete(id);
 row.hidden=!expanded;
 button.setAttribute('aria-expanded',String(expanded));
});
function showPoster(){
 previewCleanup();
 const film=films.find(item=>item.id===editing);
 const ref=film?.posterRelay,file=document.querySelector('#resource-poster-file').files[0];
 const box=document.querySelector('#poster-preview');
 const heading=document.querySelector('#poster-preview-heading');
 heading.textContent=file?'待上传预览':'当前海报';
 box.replaceChildren();
 const placeholder=(message,name='image')=>{
  box.innerHTML=`<div class="poster-stage-message">${icon(name)}<p>${esc(message)}</p></div>`;
 };
 if(!file&&!ref&&!film?.image){placeholder('还没有海报');return;}
 if(!file&&ref?.envelope){
  placeholder('这张旧版海报待转为公开','lock');
  if(integration?.ready()){
   const button=document.createElement('button');
   button.type='button';button.className='button glass';button.textContent='查看公开转换';
   button.addEventListener('click',()=>{
    editor.querySelector('#legacy-media-form button').focus();
   });
   box.firstElementChild.append(button);
  }
  return;
 }
 const img=document.createElement('img');
 img.alt=file?'待上传的影片海报':'当前影片海报';
 const fail=event=>{
  const message=event.detail?.message||(file?'无法预览此文件，请选择有效的图片':'海报暂时无法加载');
  placeholder(message);
  if(file)return;
  const retry=document.createElement('button');
  retry.type='button';
  retry.className='button glass';
  retry.textContent='重试海报预览';
  retry.addEventListener('click',showPoster);
  box.firstElementChild.append(retry);
 };
 box.append(img);
 if(!file&&ref){
  img.addEventListener('postererror',fail,{once:true});
  img.src=posterPlaceholder;
  previewCleanup=attachPoster(img,ref);
 }else{
  const url=file?URL.createObjectURL(file):film.image;
  img.addEventListener('error',fail,{once:true});
  img.src=url;
  previewCleanup=()=>{img.removeEventListener('error',fail);if(file)URL.revokeObjectURL(url);};
 }
}
function syncPosterSelection(){
 const input=document.querySelector('#resource-poster-file'),file=input.files[0];
 document.querySelector('#poster-file-selection').hidden=!file;
 document.querySelector('#poster-file-name').textContent=file?.name||'';
}

function viewingUpload(upload){
 return !!activeEditorRoute&&upload.filmId===editing&&upload.circuit===catalogCircuit;
}
function editorUpload(kind){
 if(activeUpload?.kind===kind&&viewingUpload(activeUpload))return activeUpload;
 return queuedUploads.find(upload=>upload.kind===kind&&viewingUpload(upload));
}
function syncUploadControls(){
 const blockedKinds=new Set();
 for(const [kind,label] of Object.entries(uploadLabels)){
  const upload=editorUpload(kind);
  if(upload)blockedKinds.add(kind);
  const running=upload&&upload===activeUpload;
  const file=editor.querySelector('#resource-'+kind+'-file');
  const button=editor.querySelector('[data-upload-resource='+kind+']');
  file.disabled=!!upload;
  button.disabled=!!upload||!!mediaMigration||!!bulkEditor?.running||(kind==='poster'&&!file.files.length);
  button.textContent=running?'上传中…':upload?'排队中…':label;
  const wrapper=editor.querySelector('#'+kind+'-resource-progress');
  wrapper.hidden=!upload;
  if(upload){
   if(!running)uploadStatus(upload,`已加入队列，前面还有 ${queuedUploads.indexOf(upload)+Number(!!activeUpload)} 项。`);
   if(wrapper.firstChild!==upload.display)wrapper.replaceChildren(upload.display);
  }else if(wrapper.firstChild)wrapper.replaceChildren();
 }
 editor.querySelector('#resource-video-quality').disabled=blockedKinds.has('video');
 editor.querySelector('#resource-subtitle-language').disabled=blockedKinds.has('subtitle');
 editor.querySelector('[data-clear-poster]').disabled=blockedKinds.has('poster');
 editor.querySelector('#legacy-media-form button').disabled=!!mediaMigration||!!activeUpload||!!queuedUploads.length||!!bulkEditor?.running||!integration?.ready();
}

function uploadStatus(upload,message){
 upload.message=message;
 if(viewingUpload(upload)&&upload.note.textContent!==message)upload.note.textContent=message;
}

function showUploadProgress(upload,{server,done,total}){
 if(activeUpload!==upload||upload.signal.aborted||!Number.isFinite(done)||!Number.isFinite(total)||total<=0)return;
 uploadStatus(upload,upload.nodeLimit===1?'正在轮流上传到两个节点…':'正在上传到存储节点…');
 let lane=upload.nodes.get(server);
 if(!lane){
  const row=document.createElement('div');
  row.className='resource-progress-node';
  row.innerHTML='<div class="resource-progress-meta"><span></span><span></span></div><progress></progress>';
  const [name,count]=row.querySelectorAll('span'),bar=row.querySelector('progress');
  name.textContent=server;
  bar.setAttribute('aria-label',server+' 上传进度');
  upload.waiting.remove();
  upload.bars.append(row);
  lane={count,bar};
  upload.nodes.set(server,lane);
 }
 const completed=Math.min(total,Math.max(0,done));
 lane.bar.max=total;
 lane.bar.value=completed;
 lane.count.textContent=`${Math.floor(completed/total*100)}% · ${completed}/${total}`;
}

function readVideoMinutes(file,signal){
 if(signal.aborted)return Promise.resolve(null);
 return new Promise(resolve=>{
  const video=document.createElement('video');
  const url=URL.createObjectURL(file);
  const finish=value=>{
   clearTimeout(timer);
   signal.removeEventListener('abort',abort);
   video.onloadedmetadata=video.ondurationchange=video.onerror=null;
   video.removeAttribute('src');
   video.load();
   URL.revokeObjectURL(url);
   resolve(value);
  };
  const abort=()=>finish(null);
  const timer=setTimeout(abort,5000);
  signal.addEventListener('abort',abort,{once:true});
  video.onloadedmetadata=video.ondurationchange=()=>{
   if(!Number.isFinite(video.duration)||video.duration<=0)return;
   const minutes=Math.max(.1,Math.round(video.duration/6)/10);
   finish(minutes<=2000?minutes:null);
  };
  video.onerror=abort;
  video.preload='metadata';
  video.src=url;
 });
}

function probeOriginalVideo(){
 videoProbe?.abort.abort();
 videoProbe=null;
 const file=document.querySelector('#resource-video-file').files[0];
 const note=document.querySelector('#resource-video-duration');
 note.textContent='';
 if(!file||document.querySelector('#resource-video-quality').value!=='original')return;
 const abort=new AbortController();
 const current={file,abort};
 videoProbe=current;
 note.textContent='正在读取片源时长…';
 current.result=readVideoMinutes(file,abort.signal).then(minutes=>{
  if(videoProbe===current&&!abort.signal.aborted){
   note.textContent=minutes==null?'未能读取时长，可在影片信息中手动填写。':`检测到 ${minutes} 分钟，上传成功后会写入影片信息。`;
  }
  return minutes;
 });
}

async function readDurationField(input){
 const file=input.files[0];
 input.value='';
 if(!file)return;
 fieldProbe?.abort();
 const abort=new AbortController();
 fieldProbe=abort;
 const field=form.elements.namedItem('length'),note=document.querySelector('#film-duration-status');
 const before=field.value;
 note.textContent='正在读取视频时长…';
 const minutes=await readVideoMinutes(file,abort.signal);
 if(abort.signal.aborted)return;
 fieldProbe=null;
 const edited=field.value!==before;
 if(minutes!=null&&!edited)field.value=minutes;
 note.textContent=minutes==null?'未能读取时长，请手动填写。':`检测到 ${minutes} 分钟。`+(edited?'已保留手动填写的值。':'');
}
let stopVideo,videoObserver;
function closeVideo(){
 videoObserver?.disconnect();
 videoObserver=null;
 stopVideo?.();
 stopVideo=null;
 const video=editor.querySelector('#video-preview video');
 if(video){video.pause();video.srcObject=null;video.removeAttribute('src');video.load();}
}
function showVideo(ref){
 closeVideo();
 const box=document.querySelector('#video-preview');
 const status=document.querySelector('#video-playback-status');
 const retry=editor.querySelector('[data-retry-preview]');
 retry.hidden=true;
 if(!ref){box.textContent='暂无视频，上传后在此预览';status.textContent='';return;}
 if(ref.envelope){box.textContent='片源待转为公开';status.textContent='可在上方转换旧版资源，或重新上传原文件。';return;}
 const video=document.createElement('video');
 video.controls=true;video.playsInline=true;video.preload='auto';box.replaceChildren(video);
 stopVideo=startRelayPlayback(video,ref,{
  onStatus:text=>{if(status.textContent!==text)status.textContent=text;},
  onError:error=>{
   retry.hidden=false;
   status.textContent='视频暂时无法播放：'+error.message;
  },
 });
}

function renderLegacyMedia(film){
 mediaMigration?.abort();mediaMigration=null;
 const panel=editor.querySelector('#legacy-media-panel');
 panel.hidden=!film||encryptedRefs(film).length===0;
 panel.querySelector('form').reset();
 panel.querySelector('button').disabled=!integration?.ready();
 panel.querySelector('[role=status]').textContent='';
}

editor.querySelector('#legacy-media-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const film=films.find(item=>item.id===editing);
 if(!film||!integration?.ready()||mediaMigration||activeUpload||queuedUploads.length||bulkEditor?.running||deletingFilm)return;
 const input=editor.querySelector('#legacy-media-url');
 const status=editor.querySelector('#legacy-media-status');
 const request=new AbortController();
 mediaMigration=request;syncUploadControls();
 let done=0,message='';
 try{
  const link=input.value.trim();
  const fromLink=new Map((link?filmKeysFromLink(film,link):[]).map(({ref,key})=>[ref.envelope,key]));
  const legacy=resourceEntries(film).filter(entry=>entry.ref?.envelope);
  const convertible=legacy.map(entry=>({entry,key:fromLink.get(entry.ref.envelope)||localFileKey(entry.ref)})).filter(item=>item.key);
  if(!convertible.length)throw new Error('请在原上传浏览器转换，或粘贴旧版链接，也可直接上传原文件。');
  if(!await confirmChange({title:'将旧版资源转为公开？',message:`这次会公开上传 ${convertible.length} 项资源。拿到文件引用的人都可读取。更新片库后观众即可查看。`,action:'确认公开'}))return;
  request.signal.throwIfAborted();
  for(const {entry,key} of convertible){
   status.textContent=`正在读取${entry.label}…`;
   await integration.convertResource({
    filmId:film.id,entry,key,editorSignal:request.signal,
    onRead:(read,total)=>{if(!request.signal.aborted)status.textContent=`读取${entry.label} ${Math.round(read/total*100)}%`;},
    onProgress:progress=>{if(!request.signal.aborted)status.textContent=`上传${entry.label} · ${progress.done}/${progress.total}`;},
   });
   done++;
  }
  const remaining=legacy.length-done;
  message=`已转为公开 ${done} 项。${remaining?`还有 ${remaining} 项，需使用旧链接或重新上传。`:'请更新片库同步给观众。'}`;
 }catch(error){
  if(!request.signal.aborted)message=(done?`已转为公开 ${done} 项。 `:'')+(error.message||'转公开失败');
 }finally{
  if(mediaMigration===request){
   mediaMigration=null;
   if(done){
    renderEditorResources();
    showPoster();
    previewVideo();
   }
   syncUploadControls();
   status.textContent=message;
   if(done)toast(message);
  }
 }
});

function previewVideo({immediate=false}={}){
 const ref=films.find(film=>film.id===editing)?.relay;
 if(immediate||!ref||ref.envelope||typeof IntersectionObserver!=='function'){
  showVideo(ref);
  return;
 }
 closeVideo();
 const box=editor.querySelector('#video-preview');
 box.textContent='视频预览';
 editor.querySelector('#video-playback-status').textContent='';
 editor.querySelector('[data-retry-preview]').hidden=true;
 const observer=new IntersectionObserver(entries=>{
  if(videoObserver===observer&&entries.some(entry=>entry.isIntersecting))showVideo(ref);
 });
 videoObserver=observer;
 observer.observe(box);
}
function renderEditorResources({preserveUploadStatus=false}={}){
 const film=films.find(item=>item.id===editing);
 const resources=film?resourceEntries(film):[];
 renderLegacyMedia(film);
 for(const [kind,empty] of [['video','暂无视频资源'],['poster',''],['subtitle','暂无字幕资源']]){
  const list=document.querySelector('#'+kind+'-resource-list');
  const entries=resources.filter(entry=>entry.kind===kind);
  list.innerHTML=entries.length?entries.map(entry=>resourceItem(film,entry)).join(''):empty?'<p class="field-note">'+empty+'</p>':'';
  const upload=editorUpload(kind);
  if(upload||!preserveUploadStatus)editor.querySelector('#'+kind+'-resource-status').textContent=upload?.message??(integration?.ready()?'':'连接钱包后即可上传。');
 }
 if(resources.some(entry=>entry.ref))document.querySelector('#video-resource-list').insertAdjacentHTML('beforeend','<p class="field-note"><button type="button" class="text-link" data-integrate="check-assets" data-film="'+esc(film.id)+'">检查并补齐副本</button></p>');
 syncPosterSelection();
 syncUploadControls();
 document.querySelector('#copy-status').textContent='';
}
function renderTypePicker(){const tags=document.querySelector('#type-tags'),select=document.querySelector('#type-select');tags.innerHTML=editingTypes.map((name,index)=>`<span class="type-tag">${esc(name)}<button type="button" data-remove-type="${index}" aria-label="移除${esc(name)}">×</button></span>`).join('')||'<span class="type-empty">至少选择一个分类</span>';select.innerHTML='<option value="">添加已有分类…</option>'+allTypes().filter(name=>!editingTypes.includes(name)).map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');}
function addType(value){const name=String(value||'').trim();if(!name)return;if(name.length>150){toast('分类名称过长');return;}if(editingTypes.includes(name))return;if(editingTypes.length>=8){toast('每部影片最多 8 个分类');return;}editingTypes.push(name);renderTypePicker();}
function openEditor(id,section){
 editorReturn=tab==='resources'?'resources':'films';
 location.hash=(id?'films/edit/'+id:'films/new')+(section?'/'+section:'');
}

function populateEditor(existing){
 editing=existing?.id||null;
 editor.querySelector('[data-open-bulk]').hidden=!!existing;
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
 videoProbe?.abort.abort();
 fieldProbe?.abort();
 document.querySelector('#film-duration-status').textContent='';
 probeOriginalVideo();
 renderTypePicker();
 renderEditorResources();
 showPoster();
 previewVideo();
}
function saveEditorInfo(){
 const error=editor.querySelector('#form-error');
 error.textContent='';
 if(!form.reportValidity())return null;
 try{
  const previous=films.find(film=>film.id===editing);
  if(editing&&!previous)throw new Error('影片已被删除');
  const film={
   ...previous,
   ...Object.fromEntries(new FormData(form)),
   types:[...editingTypes],
   featured:form.elements.featured.checked,
   demo:false,
   updatedAt:new Date().toISOString(),
  };
  if(!previous&&films.some(item=>item.id===film.id))throw new Error('影片编号已存在');
  const next=validateCatalog(previous?films.map(item=>item===previous?film:item):[film,...films]);
  if(!save(next))return null;
  const saved=films.find(item=>item.id===film.id);
  if(!previous){
   editing=saved.id;
   activeEditorRoute='edit/'+saved.id;
   history.replaceState(history.state,'','#films/'+activeEditorRoute);
   form.elements.id.readOnly=true;
   editor.querySelector('#editor-title').textContent='编辑影片';
   editor.querySelector('[data-open-bulk]').hidden=true;
   renderEditorResources();
  }
  const title=editor.querySelector('#editor-film-name');
  title.textContent=saved.title;
  title.hidden=false;
  return saved;
 }catch(err){
  error.textContent=err.message;
  error.focus();
  return null;
 }
}
function leaveEditor(){
 location.hash=editorReturn;
}
async function confirmChange({title,message,action,cancel='取消',primary=false}){
 const dialog=document.querySelector('#confirm-dialog');
 if(dialog.open)return false;
 dialog.querySelector('#confirm-title').textContent=title;
 dialog.querySelector('#confirm-copy').textContent=message;
 const confirm=dialog.querySelector('[value=yes]');
 confirm.textContent=action;
 confirm.classList.toggle('danger',!primary);
 confirm.classList.toggle('primary',primary);
 dialog.querySelector('[value=cancel]').textContent=cancel;
 dialog.returnValue='';
 dialog.showModal();
 return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='yes'),{once:true}));
}

function confirmCatalogUpdate(message){
 return confirmChange({title:'现在更新公开片库？',message,action:'更新片库',cancel:'稍后更新',primary:true});
}

async function deleteEditorFilm(id,button){
 if(deletingFilm||mediaMigration||activeUpload||queuedUploads.length||bulkEditor?.running){toast('请等待当前资源操作完成后再删除。');return;}
 const visit=catalogVisit,film=films.find(item=>item.id===id);
 if(!film)return;
 const hasRemote=integration?.ready()||resourceEntries(film).some(entry=>entry.ref);
 const message=hasRemote
  ? `将删除《${film.title}》并从公开片库移除。TapeRelay 上这部影片专用的资源将释放，请在钱包确认。`
  : `「${film.title}」将从本地片库删除。`;
 if(!await confirmChange({title:'删除影片？',message,action:'删除影片'})||visit!==catalogVisit||films.find(item=>item.id===id)!==film)return;
 deletingFilm=true;
 button.disabled=true;
 try{
  const result=await integration.deleteFilm(film,toast);
  toast(result.kept?'影片已删除，其他文件共用的对象已保留。':'影片已删除');
 }catch(error){toast(error.message||'删除未完成，请重试。');}
 finally{deletingFilm=false;button.disabled=false;}
}

async function removeFilmResource(filmId,key){
 const film=films.find(item=>item.id===filmId);
 const entry=film&&resourceEntries(film).find(item=>item.key===key);
 if(!entry)return;
 const visit=catalogVisit;
 const accepted=await confirmChange({title:`移除${entry.label}？`,message:`将从《${film.title}》移除这项资源的引用。更新片库后，观众端会同步。`,action:'移除资源'});
 if(!accepted||visit!==catalogVisit)return;
 const current=films.find(item=>item.id===filmId);
 const currentEntry=current&&resourceEntries(current).find(item=>item.key===key);
 if(JSON.stringify(currentEntry)!==JSON.stringify(entry)){toast('资源已经变化，请重新确认要移除的项目');return;}
 const updated={...removeAsset(current,key),updatedAt:new Date().toISOString()};
 if(!save(films.map(item=>item===current?updated:item)))return;
 if(editing===filmId){
  renderEditorResources();
  if(key==='poster')showPoster();
  if(key==='original')previewVideo();
 }
 toast(`已移除${entry.label}，更新片库后同步到观众端`);
}
function enqueueEditorUpload(kind){
 if(deletingFilm||mediaMigration||bulkEditor?.running||editorUpload(kind))return;
 const note=editor.querySelector('#'+kind+'-resource-status');
 const input=editor.querySelector('#resource-'+kind+'-file'),file=input.files[0];
 const session=integration?.uploadSignal();
 if(!session||session.aborted){note.textContent='需在顶部登录钱包后才能上传。';return;}
 if(!file){note.textContent='请先选择资源文件';return;}
 const film=editing?films.find(item=>item.id===editing):saveEditorInfo();
 if(!film)return;
 const languages=editor.querySelector('#resource-subtitle-language');
 const language=languages.value,label=languages.selectedOptions[0].textContent;
 const quality=editor.querySelector('#resource-video-quality').value;
 const durationField=form.elements.namedItem('length'),previousDuration=durationField.value;
 const original=kind==='video'&&quality==='original';
 if(original&&videoProbe?.file!==file)probeOriginalVideo();
 const display=document.createElement('div'),bars=document.createElement('div'),waiting=document.createElement('progress');
 const cancel=document.createElement('button'),abort=new AbortController();
 bars.className='resource-progress-bars';
 waiting.setAttribute('aria-label','正在准备上传');
 cancel.type='button';
 cancel.className='resource-upload-cancel';
 cancel.textContent='移出队列';
 display.append(bars,cancel);
 const upload={kind,filmId:film.id,circuit:catalogCircuit,visit:editorVisit,input,file,quality,language,label,original,probe:original?videoProbe:null,
  durationField,previousDuration,note,display,bars,waiting,cancel,signal:AbortSignal.any([session,abort.signal]),nodes:new Map(),message:''};
 cancel.addEventListener('click',()=>{
  if(activeUpload===upload){
   cancel.disabled=true;
   uploadStatus(upload,'正在停止上传…');
   abort.abort(new Error('已取消上传。重试时会复用节点已保存的分片。'));
   return;
  }
  const index=queuedUploads.indexOf(upload);
  if(index<0)return;
  queuedUploads.splice(index,1);
  uploadStatus(upload,'已移出上传队列。');
  syncUploadControls();
 });
 queuedUploads.push(upload);
 syncUploadControls();
 void drainEditorUploads();
}

async function drainEditorUploads(){
 if(activeUpload)return;
 const session=integration.uploadSignal(),visit=catalogVisit;
 let videoUploaded=false;
 while(queuedUploads.length){
  const upload=queuedUploads.shift();
  activeUpload=upload;
  try{
   if(await runEditorUpload(upload)&&upload.kind==='video')videoUploaded=true;
  }finally{
   activeUpload=null;
  }
 }
 syncUploadControls();
 const sameCatalog=()=>visit===catalogVisit&&session===integration.uploadSignal()&&!session?.aborted;
 if(!videoUploaded||!sameCatalog())return;
 if(!await confirmCatalogUpdate('视频已上传。更新后，观众可以看到已上架影片的最新资源。草稿可在上架后再更新。')||!sameCatalog())return;
 try{
  await integration.publishCatalogFromUpload(session,(_tone,message)=>toast(message));
 }catch(error){
  if(sameCatalog())toast((error.message||'片库更新失败。')+' 可在影片管理重试。');
 }
}

async function runEditorUpload(upload){
 const {kind,filmId,circuit,visit,input,file,quality,language,label,original,probe,durationField,previousDuration,signal,bars,waiting,cancel}=upload;
 cancel.textContent='取消上传';
 bars.append(waiting);
 uploadStatus(upload,original?'正在准备上传原始片源…':'正在准备上传…');
 syncUploadControls();
 let feedback='',uploaded=false;
 try{
  signal.throwIfAborted();
  if(circuit!==catalogCircuit)throw new Error('片库已切换，已停止此上传任务。');
  if(!films.some(item=>item.id===filmId))throw new Error('影片已被删除，已停止此上传任务。');
  let duration=original&&probe?await abortable(probe.result,signal):null;
  if(original&&(!probe||probe.abort.signal.aborted)){
   signal.throwIfAborted();
   duration=await readVideoMinutes(file,signal);
  }
  signal.throwIfAborted();
  uploadStatus(upload,'正在计算哈希并公开上传…');
  const {checks}=await integration.uploadResource({filmId,kind,file,quality,language,label,duration,signal,
   onProgress:progress=>showUploadProgress(upload,progress),
   onModeChange:limit=>{
    upload.nodeLimit=limit;
    uploadStatus(upload,limit===1?'双节点上传较慢，已切换为轮流上传。':'上传恢复稳定，正在尝试双节点并发。');
   },
   onStalled:servers=>uploadStatus(upload,`${servers} 长时间未返回进度，正在结束本轮传输…`),
   onChecking:()=>{
    waiting.setAttribute('aria-label','正在核对节点副本');
    uploadStatus(upload,'正在核对节点副本…');
   },
  });
  if(viewingUpload(upload)){
   if(visit===editorVisit)input.value='';
   if(kind==='poster')showPoster();
   if(original){
    if(visit===editorVisit)probeOriginalVideo();
    if(visit===editorVisit&&duration!=null&&durationField.value===previousDuration)durationField.value=duration;
    previewVideo();
   }
  }
  const incomplete=Object.entries(checks.servers??{}).filter(([,state])=>!state?.ok).map(([server])=>server);
  const outcome='公开上传完成，引用已写入本地片库。'+(incomplete.length?` 待补副本 · ${incomplete.join('、')}。可点击「检查并补齐副本」。`:'');
  const durationNote=duration!=null?` 已保存时长 ${duration} 分钟。`:' 未能读取时长，已保留原有值。';
  feedback=outcome+(original?durationNote:'');
  uploaded=true;
 }catch(error){
  feedback=error.message||'上传失败';
 }
 uploadStatus(upload,feedback);
 if(viewingUpload(upload))renderEditorResources({preserveUploadStatus:true});
 return uploaded;
}
editor.addEventListener('change',event=>{
 const input=event.target;
 if(input.id==='resource-poster-file'){syncPosterSelection();syncUploadControls();showPoster();}
 if(input.id==='resource-video-file'||input.id==='resource-video-quality')probeOriginalVideo();
 if(input.id==='duration-video-file')void readDurationField(input);
});
document.addEventListener('click',async e=>{const el=e.target.closest('button');if(!el)return;if(el.hasAttribute('data-retry-preview')){previewVideo({immediate:true});return;}if(el.dataset.removeType!==undefined){editingTypes.splice(Number(el.dataset.removeType),1);renderTypePicker();return;}if(el.id==='type-add'){addType(document.querySelector('#type-input').value);document.querySelector('#type-input').value='';return;}if(el.dataset.removeResource!==undefined){await removeFilmResource(el.dataset.resourceFilm,el.dataset.removeResource);return;}if(el.hasAttribute('data-read-duration')){editor.querySelector('#duration-video-file').click();return;}if(el.hasAttribute('data-clear-poster')){editor.querySelector('#resource-poster-file').value='';syncPosterSelection();syncUploadControls();showPoster();return;}if(el.dataset.uploadResource){enqueueEditorUpload(el.dataset.uploadResource);return;}if(el.hasAttribute('data-close')){leaveEditor();return;}if(el.dataset.edit){openEditor(el.dataset.edit);return;}if(el.dataset.manageFilmResources){openEditor(el.dataset.manageFilmResources,'video');return;}if(el.dataset.toggle){const f=films.find(f=>f.id===el.dataset.toggle);if(f&&save(films.map(x=>x===f?{...x,status:x.status==='published'?'offline':'published',updatedAt:new Date().toISOString()}:x)))toast('已更新本地上架状态');return;}if(el.dataset.delete){await deleteEditorFilm(el.dataset.delete,el);return;}if(el.dataset.status){status=el.dataset.status;render();root.querySelector('[data-status="'+status+'"]')?.focus();return;}const action=el.dataset.action;if(action==='reset-filters'){search='';status='all';categoryFilter='';yearFilter='';render();document.querySelector('#admin-search')?.focus();return;}if(action==='new')openEditor();if(action==='export'){const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,films},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='youtape-catalog.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('片库已导出');}if(action==='import')document.querySelector('#import-file').click();});
root.addEventListener('click',event=>{
 const link=event.target.closest('[data-edit-film-link]');
 if(!link||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.button!==0)return;
 event.preventDefault();
 openEditor(link.dataset.editFilmLink);
});
form.addEventListener('submit',event=>{
 event.preventDefault();
 if(saveEditorInfo())toast('影片已保存，可以继续添加资源。');
});
document.addEventListener('submit',e=>{const rename=e.target.closest('.rename-form');if(!rename)return;e.preventDefault();const old=allTypes()[Number(rename.dataset.category)],value=new FormData(rename).get('category').trim();if(!value)return;if(!films.some(f=>typesOf(f).includes(old))){toast('该默认分类暂无影片，请在新增影片时使用新分类名称');return;}if(save(films.map(f=>{if(!typesOf(f).includes(old))return f;const list=[...new Set(typesOf(f).map(name=>name===old?value:name))];return {...f,types:list,type:list[0],updatedAt:new Date().toISOString()};})))toast('分类已更新');});
document.addEventListener('input',e=>{if(e.target.id==='admin-search'){search=e.target.value;const caret=e.target.selectionStart;render();const input=document.querySelector('#admin-search');input.focus();try{input.setSelectionRange(caret,caret);}catch{}}});
document.addEventListener('change',e=>{if(e.target.id==='admin-category'){categoryFilter=e.target.value;render();document.querySelector('#admin-category').focus();}if(e.target.id==='admin-year'){yearFilter=e.target.value;render();document.querySelector('#admin-year').focus();}if(e.target.id==='type-select'){addType(e.target.value);e.target.value='';}});document.addEventListener('keydown',e=>{if(e.target.id==='type-input'&&e.key==='Enter'){e.preventDefault();addType(e.target.value);e.target.value='';}});
document.querySelector('#import-file').addEventListener('change',async e=>{const file=e.target.files[0],visit=catalogVisit;if(!file||catalogLoad)return;try{if(file.size>2*1024*1024)throw new Error('文件不能大于 2 MB');const data=JSON.parse(await file.text());if(visit!==catalogVisit)return;const incoming=validateCatalog(Array.isArray(data)?data:data.films);const merged=new Map(films.map(f=>[f.id,f]));incoming.forEach(f=>merged.set(f.id,f));if(save([...merged.values()]))toast(`已合并 ${incoming.length} 部影片`);}catch(err){toast('导入失败：'+err.message);}finally{e.target.value='';}});
window.addEventListener('hashchange',()=>{if(!activeEditorRoute&&!readRoute().editorKey){search='';status='all';categoryFilter='';yearFilter='';}render({followEditorLink:true});});window.addEventListener('storage',e=>{if(e.key===catalogKey(catalogCircuit)&&!catalogLoad){films=readCatalog(catalogCircuit);render();}});let integration;render();integration=setupIntegration({getFilms:()=>films,save,selectCatalog,catalogReady:()=>!catalogLoad,siteLoading:()=>siteLoading,confirmChange,batchRunning:()=>!!bulkEditor?.running});
