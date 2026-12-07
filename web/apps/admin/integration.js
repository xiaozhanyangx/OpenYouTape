import {abortable} from '../../shared/abortable.js';
import {loginView,icon} from './login-view.js';
import {checkAssets,resourceEntries,withServers} from './resources.js';
import {uploadAsset,prepareAsset} from '../../shared/upload-asset.js';
import {readSpoolRoute,saveSpoolRoute,checkSpoolRoute,spoolUploadAsset} from '../../shared/spool-route.js';
import {SessionInvalidError,WalletController} from './wallet-controller.js';
import {publicCatalog,validateCatalog} from '../../shared/catalog.js';
import {siteConfig,loadRelayCatalog,loadRelayCatalogRevision,publishRelayCatalog,catalogPointerReader,requirePointer,CATALOG_POINTER} from '../../shared/catalog-relay.js';
import {adminAssets,releaseFiles as buildReleaseFiles} from '../../shared/site-files.js';
import {catalogToolsView,websiteView} from './publish-view.js';
import {hasHostedWallet,publishHosted,refundHosted} from './hosted-publish.js';
import {confirmedPublishChain} from './publish-chain.js';
import {enablePublicAccess,inspectPublicAccess} from './public-access.js';
import {encryptedRefs} from '../../shared/media.js';
import {withOriginalFile} from './public-migration.js';
import {MAX_LOGO_BYTES,readManagedSite,validateSiteSettings,writeManagedSite} from '../../shared/site-settings.js';
import {attachPoster} from '../../shared/relay-posters.js';
import {storageView,syncUploadSelection} from './storage-view.js';
import {recordRetiredCatalog,releaseRetiredCatalog,retiredCatalogs,releaseFilmAssets} from './catalog-cleanup.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SESSION_KEY='oyt-session',encodeKey=key=>btoa(String.fromCharCode(...key)),decodeKey=text=>Uint8Array.from(atob(text),char=>char.charCodeAt(0));
const RECENT_CIRCUIT_LIMIT=3;
const recentCircuitKey=address=>'oyt-recent-circuits:'+address.toLowerCase();
const validCircuits=names=>[...new Set(names.filter(name=>typeof name==='string'&&/^\d+\.2\.\d+\.tape$/.test(name)))].slice(0,20);
function readCircuitHistory(key){
 try{
  const names=JSON.parse(localStorage.getItem(key)||'[]');
  return Array.isArray(names)?validCircuits(names):[];
 }catch{return [];}
}
function legacyCircuits(){
 const history=readCircuitHistory('oyt-circuits');
 try{return validCircuits([localStorage.getItem('oyt-circuit'),...history]);}catch{return history;}
}
function rememberCircuits(address,circuits){
 const key=recentCircuitKey(address);
 try{localStorage.setItem(key,JSON.stringify(validCircuits([...circuits,...readCircuitHistory(key)])));}catch{}
}
const preferenceKey=account=>'oyt-upload-nodes:'+account;

function uploadNodes(identity){
 const defaults=identity.servers.slice(0,2);
 try{
  const saved=JSON.parse(localStorage.getItem(preferenceKey(identity.account))||'null');
  if(!Array.isArray(saved))return defaults;
  const nodes=identity.servers.filter(server=>saved.includes(server));
  return nodes.length?nodes:defaults;
 }catch{return defaults;}
}

function saveUploadNodes(identity,names){
 const nodes=identity.servers.filter(server=>names.includes(server));
 if(!nodes.length)throw new Error('请至少选择一个上传节点');
 localStorage.setItem(preferenceKey(identity.account),JSON.stringify(nodes));
}
async function withContainerLock(scope,identity,task){
 if(!navigator.locks)return task();
 return navigator.locks.request('oyt-'+scope+':'+identity.account,{ifAvailable:true},lock=>{
  if(!lock)throw new Error('另一个标签页正在处理此容器的'+(scope==='hosted'?'托管发布':'片库，请稍后重试'));
  return task();
 });
}
export function setupIntegration({getFilms,save,selectCatalog,catalogReady,siteLoading,confirmChange,batchRunning}){
 let sdk,controller,plan,releaseFiles,busy=false,local=false,sessionTimer,choices=[],selectedCircuit='',scanNote='',loginAbort,manualCircuit='',walletAddress='',inputMode='load';
 let restoreAbort,retryRestore=false;
 let siteAddress='',publicAccess;
 let includeAdmin=false;
 let usage,uploadDraft,logoCleanup=()=>{};
 const releaseFeedback=new Map();
 const host=document.querySelector('#admin-session');
 const summary=host.querySelector('summary');
 const sessionPanel=host.querySelector('.admin-session-panel');
 let renderedSession,renderedLocal,lastStatus='';
 const expiryFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const wall=document.createElement('section');wall.className='access-wall';document.body.append(wall);
 async function fetchPublishedCatalog(identity,kernel){
  try{
   const published=await loadRelayCatalog({sdk,config:siteConfig(identity.account),kernel,resolved:identity.resolved});
   return {films:validateCatalog(published.films).filter(film=>film.status==='published'),site:validateSiteSettings(published.site)};
  }catch(error){
   if(error.code==='catalog-not-found')return null;
   throw error;
  }
 }
 function activateCatalog(){
  const {identity,kernel,abort}=controller;
  return selectCatalog(identity.account,{signal:abort.signal,load:()=>fetchPublishedCatalog(identity,kernel)});
 }
 function options(){const names=controller?.identity?[controller.identity.account]:choices;return names.map(name=>`<option value="${esc(name)}" ${name===selectedCircuit?'selected':''}>X Layer · ${esc(name)}</option>`).join('');}
 function status(message=''){
  const id=controller?.identity,session=controller?.session;
  lastStatus=message;
  wall.hidden=local||!!id;
  host.hidden=!wall.hidden;
  document.body.classList.toggle('access-locked',!wall.hidden);
  if(!wall.hidden){
   const recentCircuits=walletAddress?readCircuitHistory(recentCircuitKey(walletAddress)).slice(0,RECENT_CIRCUIT_LIMIT):[];
   wall.innerHTML=loginView({busy,choices,options:options(),scanNote,message,manualCircuit,walletAddress,inputMode,restoring:!!restoreAbort,retryRestore,recentCircuits});
  }
  if(renderedSession!==session||renderedLocal!==local){
   host.open=false;
   renderedSession=session;
   renderedLocal=local;
   const label=id?.account??'离线模式';
   summary.setAttribute('aria-label',id?`钱包会话 · ${label}`:label);
   summary.querySelector('[data-session-label]').textContent=label;
   host.dataset.connected=String(!!id);
   sessionPanel.innerHTML=id?`<h2>钱包管理会话</h2>
    <dl><div class="admin-session-address"><dt>钱包地址</dt><dd><code>${esc(id.address)}</code></dd></div>
     <div><dt>网络</dt><dd>X Layer 主网</dd></div>
     <div><dt>授权到期</dt><dd>${expiryFormat.format(session.expires*1000)}</dd></div>
     <div><dt>授权范围</dt><dd>文件对象与签名入口 <small>objects / pointers</small></dd></div></dl>`
    :local?'<h2>离线工作区</h2><p>片库保存在当前浏览器。登录其他容器前，可先导出 JSON 备份。</p>':'';
   if(wall.hidden)sessionPanel.insertAdjacentHTML('beforeend',`<p id="integration-status" role="status"></p><button type="button" data-integrate="lock">${id?icon('lock')+'锁定并断开':icon('wallet')+'连接钱包'}</button>`);
  }
  const feedback=sessionPanel.querySelector('#integration-status');
  if(feedback&&feedback.textContent!==message)feedback.textContent=message;
 }
 document.addEventListener('click',event=>{
  if(host.open&&!host.contains(event.target))host.open=false;
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!host.open)return;
  host.open=false;
  if(host.contains(document.activeElement))summary.focus();
 });
 async function loadSdk(signal){signal?.throwIfAborted();if(sdk)return sdk;const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(new Error('管理组件加载超时，请检查网络后重试')),15000);try{sdk=await abortable(import('./sdk.bundle.js'),signal?AbortSignal.any([signal,timeout.signal]):timeout.signal);return sdk;}finally{clearTimeout(timer);}}
 async function migrateCircuitHistory(active,address,loginSignal){
  if(readCircuitHistory(recentCircuitKey(address)).length)return;
  const connectionSignal=active.abort.signal;
  const signal=AbortSignal.any([loginSignal,connectionSignal,AbortSignal.timeout(2000)]);
  const verified=await Promise.all(legacyCircuits().slice(0,RECENT_CIRCUIT_LIMIT).map(async account=>{
   try{
    const resolved=await abortable(active.kernel.resolve(account,{chainId:196}),signal);
    if(['ok','unpaid'].includes(resolved.status)&&resolved.holder?.toLowerCase()===address.toLowerCase())return account;
   }catch{/* An unavailable legacy entry can still be found through container discovery. */}
   return null;
  }));
  loginSignal.throwIfAborted();
  connectionSignal.throwIfAborted();
  if(verified.some(Boolean))rememberCircuits(address,verified);
 }
 function invalidate(){sessionStorage.removeItem(SESSION_KEY);walletAddress='';choices=[];selectedCircuit='';scanNote='';plan=null;releaseFiles=null;siteAddress='';publicAccess=null;usage=null;uploadDraft=null;releaseFeedback.clear();clearTimeout(sessionTimer);local=false;status('管理会话已锁定，请重新核验钱包。');panel();}
 // 刷新免签：会话存 sessionStorage，仅本标签页有效；锁定、账户切换、过期或关闭标签页即失效
 function remember(){const session=controller?.session,identity=controller?.identity;if(!session||!identity)return;try{sessionStorage.setItem(SESSION_KEY,JSON.stringify({address:identity.address,servers:identity.servers,session:{...session,privateKey:encodeKey(session.privateKey)}}));}catch{}}
 function scheduleExpiry(active){
  clearTimeout(sessionTimer);
  sessionTimer=setTimeout(()=>{if(controller===active)active.lock();},Math.max(0,active.session.expires*1000-Date.now()));
 }
 function stopRestore(){
  restoreAbort?.abort();
  restoreAbort=null;
  retryRestore=false;
 }
 async function restore(){
  if(restoreAbort||local||controller?.identity)return;
  let saved,key;
  try{
   const raw=sessionStorage.getItem(SESSION_KEY);
   if(!raw){status();return;}
   saved=JSON.parse(raw);
   key=decodeKey(saved.session.privateKey);
   if(!Number.isFinite(saved.session.expires)||saved.session.expires<=Date.now()/1000){
    throw new SessionInvalidError('管理授权已过期，请重新登录');
   }
  }catch(error){
   key?.fill(0);
   try{sessionStorage.removeItem(SESSION_KEY);}catch{}
   status(error instanceof SessionInvalidError?error.message:'本地管理会话无法读取，请重新登录');
   return;
  }

  const attemptController=new AbortController();
  restoreAbort=attemptController;
  retryRestore=false;
  status();
  const signal=AbortSignal.any([attemptController.signal,AbortSignal.timeout(25000)]);
  let message='';
  try{
   await loadSdk(signal);
   const delays=[0,500,1000,2000];
   for(const [index,delay] of delays.entries()){
    if(delay)await abortable(new Promise(resolve=>setTimeout(resolve,delay)),signal);
    signal.throwIfAborted();
    const candidate=new WalletController({sdk,provider:window.ethereum,onLock:()=>{if(controller===candidate)invalidate();}});
    const attemptSignal=AbortSignal.any([signal,AbortSignal.timeout(5000)]);
    try{
     await candidate.restore({...saved,session:{...saved.session,privateKey:key},signal:attemptSignal});
     signal.throwIfAborted();
    }catch(error){
     candidate.dispose();
     if(error instanceof SessionInvalidError||index===delays.length-1)throw error;
     continue;
    }
    controller?.dispose();
    controller=candidate;
    walletAddress=saved.address;
    scheduleExpiry(candidate);
    activateCatalog();
    message='管理会话已恢复。';
    break;
   }
  }catch(error){
   if(attemptController.signal.aborted)return;
   if(error instanceof SessionInvalidError){
    sessionStorage.removeItem(SESSION_KEY);
    message=error.message;
   }else{
    retryRestore=true;
    message='暂时无法恢复管理会话。请解锁钱包并检查网络后重试。';
   }
  }finally{
   if(controller?.session?.privateKey!==key)key.fill(0);
   if(restoreAbort===attemptController){
    restoreAbort=null;
    status(message);
    panel();
   }
  }
 }
 async function readBuiltAsset(path){
  const response=await fetch(path,{cache:'no-store'});
  if(!response.ok)throw new Error('缺少站点模板文件：'+path+'。请更新或重新部署管理后台后重试。');
  const bytes=new Uint8Array(await response.arrayBuffer());
  const prefix=new TextDecoder().decode(bytes.subarray(0,256));
  const isHtml=/^\s*(?:<!doctype\s+html|<html\b)/i.test(prefix);
  const expectHtml=path.endsWith('.html');
  if(!bytes.length||isHtml!==expectHtml||(!expectHtml&&response.headers.get('content-type')?.includes('text/html'))){
   throw new Error('站点模板文件不完整：'+path+'。请更新或重新部署管理后台后重试。');
  }
  return bytes;
 }
 async function files(catalogAccount,session){
  const config=siteConfig(catalogAccount);
  const identity=session?.identity;
  if(identity&&!catalogReady())throw new Error('请先读取当前容器的片库');
  const signal=AbortSignal.any([AbortSignal.timeout(25000),...(identity?[session.abort.signal]:[])]);
  const draft=identity?publicCatalog(getFilms(),readManagedSite(identity.account)?.settings):null;
  const newest=await abortable(loadRelayCatalogRevision({sdk,config,kernel:session?.kernel,resolved:identity?.resolved}),signal).catch(error=>{
   if(error.code==='catalog-not-found')return null;
   throw error;
  });
  const catalog=draft?{...draft,site:draft.site??newest?.catalog.site}:newest?.catalog??publicCatalog([]);
  signal.throwIfAborted();
  return buildReleaseFiles(config.circuit,path=>readBuiltAsset('./release-template/'+path),{catalog,relayVersion:newest?.relayVersion??0});
 }
 function paintReleaseFeedback(){
  for(const element of document.querySelectorAll('[data-release-feedback]')){
   const feedback=releaseFeedback.get(element.dataset.releaseFeedback);
   element.hidden=!feedback;
   if(!feedback)continue;
   element.dataset.tone=feedback.tone;
   if(element.textContent!==feedback.message)element.textContent=feedback.message;
  }
 }
 function reportRelease(area,tone,message){
  releaseFeedback.set(area,{tone,message});
  if(!document.querySelector('#publication-workspace'))status(message);
  paintReleaseFeedback();
 }
 function panel(){
  logoCleanup();
  const workspace=document.querySelector('#publication-workspace');
  if(!workspace)return;
  const identity=controller?.identity;
  if(workspace.dataset.area==='storage'){
   const current=usage?.identity===identity?usage:null;
   const selected=identity?uploadNodes(identity):[];
   const draft=uploadDraft?.identity===identity?uploadDraft?.selected:undefined;
   const focused=workspace.contains(document.activeElement)&&document.activeElement.name==='upload-node'?document.activeElement.value:null;
   workspace.innerHTML=storageView({identity,usage:current,selected,draft,busy,spool:readSpoolRoute()});
   const picker=workspace.querySelector('[data-upload-nodes-panel]');
   if(picker)syncUploadSelection(picker);
   if(focused)[...workspace.querySelectorAll('input[name=upload-node]')].find(input=>input.value===focused)?.focus({preventScroll:true});
   paintReleaseFeedback();
   if(identity?.servers.length&&!current)void refreshUsage();
   return;
  }
  const site=identity?readManagedSite(identity.account):null;
  workspace.innerHTML=workspace.dataset.area==='catalog'
   ?catalogToolsView({films:getFilms(),identity,busy,siteDirty:site?.dirty,retiredCount:identity?retiredCatalogs(identity.account).length:0})
   :websiteView({identity,options:options(),plan,busy,siteAddress,access:publicAccess,hasHostedWallet:hasHostedWallet(identity),includeAdmin,site:site?.settings,siteDirty:site?.dirty,siteLoading:siteLoading()});
  const logo=workspace.querySelector('[data-site-logo-preview]');
  if(logo)logoCleanup=attachPoster(logo,site.settings.logo,{maxBytes:MAX_LOGO_BYTES});
  paintReleaseFeedback();
 }
 async function refreshUsage(){
  const session=controller,identity=session?.identity;
  if(!identity||usage?.identity===identity&&usage.loading)return;
  const request={identity,loading:true};
  usage=request;
  panel();
  const signal=session.abort.signal;
  try{
   await session.assert();
   const store=sdk.createTapeStore({account:identity.account,servers:identity.servers,auth:sdk.sessionAuth(session.session),client:sdk.createStoreClient({timeoutMs:10000})});
   request.rows=await abortable(store.usage(),signal);
   await session.assert();
  }catch{request.error=true;delete request.rows;}
  finally{
   request.loading=false;
   if(usage===request&&!signal.aborted&&document.querySelector('[data-area=storage]'))panel();
  }
 }
 document.addEventListener('input',event=>{
  if(event.target.id==='site-accent')event.target.form.elements.defaultAccent.checked=false;
 });
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.id!=='site-settings-form')return;
  event.preventDefault();
  const session=controller;
  if(busy||!session?.identity||siteLoading())return;
  const identity=session.identity, signal=session.abort.signal;
  const previous=readManagedSite(identity.account)?.settings;
  const input=new FormData(form);
  const file=input.get('logo');
  const fields=form.querySelector('fieldset');
  busy=true;fields.disabled=true;
  let saved=false;
  try{
   const site=validateSiteSettings({title:input.get('siteTitle'),accent:input.has('defaultAccent')?'':input.get('accent'),logo:input.has('removeLogo')?undefined:previous?.logo});
   await session.assert();
   if(file.name){
    if(file.size>MAX_LOGO_BYTES)throw new Error('站点 Logo 最大 2 MiB');
    reportRelease('site-settings','progress','正在上传 Logo 到 TapeRelay…');
    const {ref,checks}=await uploadAsset({sdk,controller:session,file,kind:'poster',selectServers:uploadNodes});
    if(!identity.servers.every(server=>checks.servers[server]?.ok&&checks.servers[server].missing===0))throw new Error('Logo 副本尚未齐全，请检查节点后重试');
    site.logo=ref;
   }
   signal.throwIfAborted();
   if(controller!==session)return;
   writeManagedSite(identity.account,site,{dirty:true});
   releaseFeedback.delete('catalog');
   reportRelease('site-settings','success','已保存设置。更新片库后，观众刷新即可看到。');
   saved=true;
  }catch(error){
   if(!signal.aborted&&controller===session)reportRelease('site-settings','error',error.message||'无法保存站点设置');
  }finally{
   busy=false;
   if(!signal.aborted&&controller===session){
    if(saved||!form.isConnected)panel();
    else fields.disabled=false;
   }
  }
 });
 async function pullPublishedCatalog(){
  const session=controller;
  if(!session?.identity||!catalogReady())throw new Error('请先连接钱包并打开片库');
  const signal=session.abort.signal;
  reportRelease('pull-catalog','progress','正在读取当前电路已发布的片库…');
  try{
   const identity=await session.assert();
   const published=await abortable(fetchPublishedCatalog(identity,session.kernel),signal);
   await session.assert();
   signal.throwIfAborted();
   if(controller!==session||!catalogReady())return;
   const site=readManagedSite(identity.account);
   if(published&&!site?.dirty)writeManagedSite(identity.account,published.site);
   if(!published?.films.length){
    reportRelease('pull-catalog','success',published?'当前电路的线上片库暂无已上架影片。':'当前电路还没有已发布的片库。');
    return;
   }
   const local=getFilms();
   const localIds=new Set(local.map(film=>film.id));
   const additions=published.films.filter(film=>!localIds.has(film.id));
   if(additions.length&&!save([...local,...additions]))throw new Error('无法合并到本地片库，请检查保存提示后重试');
   const kept=published.films.length-additions.length;
   reportRelease('pull-catalog','success',`已读取 ${published.films.length} 部线上影片，新增 ${additions.length} 部。${kept?` ${kept} 部同编号影片保留本地版本。`:''}`);
  }catch(error){
   if(signal.aborted||controller!==session)return;
   throw error;
  }
 }
 async function deleteFilm(film,onProgress){
  const refsOf=entry=>resourceEntries(entry).flatMap(item=>item.ref?[item.ref]:[]);
  const localRefs=refsOf(film);
  const session=controller,identity=session?.identity;
  if(!identity){
   if(localRefs.length||!local)throw new Error('请连接影片所属片库的钱包后再删除。');
   if(!save(getFilms().filter(item=>item!==film)))throw new Error('本地保存失败');
   return {kept:false};
  }
  if(busy||batchRunning())throw new Error('请等待当前操作完成后再删除。');
  busy=true;
  const {account,address,servers,resolved}=identity;
  const signal=session.abort.signal;
  try{return await withContainerLock('catalog',identity,async()=>{
   let entry=film;
   const guard=async()=>{
    signal.throwIfAborted();
    await session.assert();
    if(!catalogReady()||controller!==session||getFilms().find(item=>item.id===film.id)!==entry)throw new Error('影片或片库已变化，请重试删除。');
   };
   onProgress('正在核对线上片库…');
   await guard();
   const discovery=await sdk.readDiscovery(session.kernel,resolved,account);
   if(discovery.status!=='ok'||JSON.stringify(discovery.primaryNames)!==JSON.stringify(servers))throw new Error('节点配置已变化，请重新登录。');
   const readPointer=catalogPointerReader(sdk,discovery);
   async function getPointer(allowBehind=false){
    const result=await readPointer({account,name:CATALOG_POINTER,holder:address});
    if(result.errors?.length||result.rejected?.length||(!allowBehind&&result.behind?.length))throw new Error('无法完整核对各节点的公开片库，请重试删除。');
    const pointer=!result.ok&&result.reason==='not-found'?null:requirePointer(result);
    return {pointer,behind:!!result.behind?.length};
   }
   const initial=await getPointer(true);
   let expected=initial.pointer;
   const live=expected?await loadRelayCatalogRevision({sdk,config:siteConfig(account),kernel:session.kernel,resolved}):null;
   if(live&&live.relayVersion!==expected.version)throw new Error('线上片库已变化，请重试删除。');
   const onlineFilms=live?validateCatalog(live.catalog.films):[];
   const published=onlineFilms.find(item=>item.id===film.id);
   const otherFilms=()=>getFilms().filter(item=>item.id!==film.id);
   const protectedLocal=()=>[...otherFilms().flatMap(refsOf),readManagedSite(account)?.settings?.logo].filter(Boolean);
   const protectedBefore=JSON.stringify(protectedLocal());
   const retainedRefs=[...protectedLocal(),...onlineFilms.filter(item=>item.id!==film.id).flatMap(refsOf),live?.catalog.site?.logo].filter(Boolean);
   const verify=async(allowBehind=false)=>{
    await guard();
    const {pointer}=await getPointer(allowBehind);
    if(pointer?.target!==expected?.target||pointer?.version!==expected?.version||JSON.stringify(protectedLocal())!==protectedBefore)throw new Error('片库引用在核对期间发生变化，请重试删除。');
   };
   const onReady=async()=>{
    await verify(initial.behind);
    let manifest;
    if(published||initial.behind){
     onProgress('正在从公开片库移除影片…');
     const catalog=publicCatalog(onlineFilms.filter(item=>item.id!==film.id),live.catalog.site);
     const result=await publishRelayCatalog({sdk,controller:session,catalog,expectedVersion:expected.version});
     if(!result.complete)throw new Error('公开片库尚未同步到全部节点，影片资源仍保留，请重试。');
     manifest=result.manifest;
     recordRetiredCatalog(account,result.superseded,result.manifest);
     expected={version:result.version,target:'0x'+manifest};
    }
    await verify();
    if(entry.status==='published'){
     if(!save(getFilms().map(item=>item===entry?{...entry,status:'offline'}:item)))throw new Error('本地保存失败');
     entry=getFilms().find(item=>item.id===film.id);
    }
    return manifest;
   };
   const owned=[...localRefs,...(published?refsOf(published):[])].filter(ref=>ref.account===account);
   const result=await releaseFilmAssets({sdk,controller:session,filmId:film.id,refs:owned,retainedRefs,discovery,verify,onReady,onProgress});
   await guard();
   if(!save(otherFilms()))throw new Error('本地保存失败');
   return result;
  });}finally{busy=false;panel();}
 }
 async function publishCatalog(feedback=(tone,message)=>reportRelease('catalog',tone,message)){
  if(!controller?.identity)throw new Error('请先连接管理员钱包');
  if(!catalogReady())throw new Error('请先读取当前容器的片库');
  const session=controller,identity=session.identity;
  const signal=session.abort.signal;
  const {account,servers}=identity,site=readManagedSite(account);
  const snapshot=publicCatalog(getFilms(),site?.dirty?site.settings:undefined),serverCount=servers.length;
  const pending=snapshot.films.filter(film=>encryptedRefs(film).length);
  if(pending.length)throw new Error(`还有 ${pending.length} 部已上架影片使用旧版资源。请先转为公开或下架，例如《${pending[0].title}》。`);
  feedback('progress','正在核对本地与线上片库，请保持页面打开。');
  const result=await withContainerLock('catalog',identity,async()=>{
   const published=await publishRelayCatalog({
    sdk,controller:session,catalog:snapshot,
    onProgress:progress=>feedback('progress','上传到 '+progress.server+' · '+progress.done+' / '+progress.total),
    onStage:stage=>feedback('progress',stage==='signature'?'正在使用登录授权签署片库入口。':'正在更新节点并读回核验。'),
   });
   recordRetiredCatalog(account,published.superseded,published.manifest);
   return published;
  });
  signal.throwIfAborted();
  const siteChanged=(readManagedSite(account)?.raw??null)!==(site?.raw??null);
  const changed=siteChanged||JSON.stringify(snapshot.films)!==JSON.stringify(publicCatalog(getFilms()).films);
  if(result.complete&&!siteChanged)writeManagedSite(account,result.site);
  const outcome=result.unchanged?'片库内容没有变化，已保留当前版本。':result.complete?'片库更新完成，已读回核验。观众刷新网站即可查看。':'部分节点已更新，请检查节点并重试。';
  const note=changed?' 本地片库在上传期间有变化，请再更新一次。':'';
  const complete=result.complete&&!changed;
  const message=outcome+note+' 版本 '+result.version+' · '+result.stored.length+'/'+serverCount+' 个节点';
  feedback(complete?'success':'warning',message);
  return {complete,message};
 }
 async function publishCatalogFromUpload(signal,feedback){
  signal.throwIfAborted();
  if(controller?.abort.signal!==signal)throw new Error('片库已切换，请重新开始。');
  if(busy)throw new Error('管理后台正在执行其他操作，请稍后重试更新片库。');
  busy=true;
  try{return await publishCatalog(feedback);}
  finally{busy=false;panel();}
 }
 async function uploadFilmAsset({file,kind,signal,onProgress,onChecking,onStalled,onModeChange,allNodes=false}){
  signal?.throwIfAborted();
  const session=controller;
  if(!session?.identity)throw new Error('请先在顶部登录钱包后再上传资源');
  const epoch=session.epoch;
  // Optional route: store through the maintainer's Spool gateway (S3 API) instead of the SDK. Saved in this browser only.
  const route=readSpoolRoute();
  const uploaded=route?.enabled
   ?await (async()=>{const prepared=await prepareAsset(file,kind);return spoolUploadAsset({route,file:prepared.file,kind,contentType:prepared.contentType,signal,onProgress,onChecking});})()
   :await uploadAsset({sdk,controller:session,file,kind,signal,onProgress,onChecking,onStalled,onModeChange,
   selectServers:allNodes?undefined:uploadNodes});
  if(controller!==session||session.epoch!==epoch)throw new Error('上传期间已切换容器');
  signal?.throwIfAborted();
  return uploaded;
 }
 async function uploadResource({filmId,kind,file,quality='original',language='zh-CN',label='',duration,expectedEnvelope,signal,onProgress=()=>{},onChecking,onStalled,onModeChange}){
  const sessionSignal=controller?.abort.signal;
  if(!getFilms().some(film=>film.id===filmId))throw new Error('请先保存影片再上传资源');
  const {ref,checks}=await uploadFilmAsset({file,kind,signal,onProgress,onChecking,onStalled,onModeChange,allNodes:!!expectedEnvelope});
  sessionSignal?.throwIfAborted();
  signal?.throwIfAborted();
  const current=getFilms().find(film=>film.id===filmId);
  if(!current)throw new Error('影片已被删除，未关联上传资源');
  if(expectedEnvelope){
   const resource=kind==='poster'?'poster':kind==='subtitle'?'subtitle:'+language:quality==='original'?'original':'source:'+quality;
   if(resourceEntries(current).find(entry=>entry.key===resource)?.ref?.envelope!==expectedEnvelope)throw new Error('旧版资源已变更，请重新打开影片核对');
   if(!ref.servers.every(server=>checks.servers?.[server]?.ok))throw new Error('公开文件副本尚未齐全，请重试');
  }
  const patch=kind==='poster'?{image:'',posterRelay:ref}
   :kind==='subtitle'?{subtitles:expectedEnvelope?current.subtitles.map(sub=>sub.lang===language?{...sub,relay:ref}:sub):[...(current.subtitles||[]).filter(sub=>sub.lang!==language),{lang:language,label,relay:ref}]}
   :quality==='original'?{video:'',relay:ref}
   :{sources:expectedEnvelope?current.sources.map(source=>source.id===quality?{...source,relay:ref}:source):[...(current.sources||[]).filter(source=>source.id!==quality),{id:quality,label:quality,relay:ref}]};
  if(kind==='video'&&quality==='original'&&duration!=null)patch.length=duration;
  if(!save(getFilms().map(film=>film.id===filmId?{...film,...patch,demo:false,updatedAt:new Date().toISOString()}:film)))throw new Error('本地保存失败');
  return {ref,checks};
 }
 async function convertResource({filmId,entry,key,editorSignal,onRead,onProgress}){
  const session=controller;
  if(!session?.identity)throw new Error('请先登录当前片库，再转为公开');
  const signal=AbortSignal.any([session.abort.signal,editorSignal]);
  await session.assert();
  const film=getFilms().find(item=>item.id===filmId);
  const current=film&&resourceEntries(film).find(item=>item.key===entry.key);
  if(current?.ref?.envelope!==entry.ref.envelope)throw new Error('旧版资源已变更，请重新打开影片核对');
  const quality=entry.key.startsWith('source:')?entry.key.slice(7):'original';
  const language=entry.kind==='subtitle'?entry.key.slice(9):undefined;
  return withOriginalFile(sdk,entry.ref,key,signal,onRead,file=>{
   signal.throwIfAborted();
   return uploadResource({filmId,file,kind:entry.kind,quality,language,expectedEnvelope:entry.ref.envelope,signal,onProgress});
  });
 }
 document.addEventListener('input',e=>{if(e.target.id==='manual-circuit')manualCircuit=e.target.value;});document.addEventListener('keydown',e=>{if(e.target.id==='manual-circuit'&&e.key==='Enter'){e.preventDefault();document.querySelector('[data-integrate=manual-connect]')?.click();}});
 document.addEventListener('oyt-render',panel);
 document.addEventListener('change',e=>{
  if(e.target.id==='circuit-input'||e.target.id==='public-circuit')selectedCircuit=e.target.value;
  if(e.target.name==='upload-node'){
   const picker=e.target.closest('[data-upload-nodes-panel]');
   const identity=controller?.identity;
   if(picker&&identity){
    uploadDraft={identity,selected:syncUploadSelection(picker)};
    releaseFeedback.delete('save-upload-nodes');
    paintReleaseFeedback();
   }
  }
  if(e.target.id==='include-admin'){
   includeAdmin=e.target.checked;
   const button=document.querySelector('[data-integrate=zip] span');
   if(button)button.textContent=includeAdmin?'下载含管理后台 ZIP':'下载公开站点 ZIP';
  }
 });
 document.addEventListener('click',async e=>{const button=e.target.closest('[data-integrate]');if(!button)return;const action=button.dataset.integrate;if(action==='retry-restore'){await restore();return;}if(action==='cancel-login'){const reason=new Error('已取消本次连接或查询，可以重新尝试。');loginAbort?.abort(reason);controller?.lock(false,reason);status('已取消连接或查询，可以重新尝试。');return;}if(action==='offline'){stopRestore();sessionStorage.removeItem(SESSION_KEY);controller?.lock(false);local=true;selectCatalog();status();return;}if(action==='lock'){stopRestore();local=false;sessionStorage.removeItem(SESSION_KEY);if(controller?.identity)controller.lock();else status();wall.querySelector('[data-integrate=wallet-connect]')?.focus();return;}if(action==='reload-catalog'){if(controller?.identity)activateCatalog();return;}if(action==='copy-site'){try{await navigator.clipboard.writeText(siteAddress);button.textContent='已复制';}catch{button.textContent='请选中地址复制';}return;}if(busy)return;if(action==='mode-load'||action==='mode-manual'){inputMode=action==='mode-load'?'load':'manual';status();return;}const circuit=document.querySelector('#circuit-input')?.value.trim();
 if(action==='refresh-storage'){await refreshUsage();document.querySelector('[data-integrate=refresh-storage]')?.focus({preventScroll:true});return;}
 const isPublishing=action==='publish'||action==='publish-hosted';
 const isPublicAccess=action==='check-public-access'||action==='enable-public-access';
 let lastPublishedPath;
 const isRelease=isPublishing||isPublicAccess||['catalog','catalog-cleanup','pull-catalog','zip','plan','refund-hosted','save-upload-nodes','save-spool','check-spool'].includes(action);
 busy=true;button.disabled=true;
 if(isRelease)for(const control of document.querySelectorAll('#publication-workspace button[data-integrate], #publication-workspace #public-circuit, #publication-workspace #include-admin'))control.disabled=true;
 const isDirectLogin=action==='manual-connect'||action==='recent-connect';
 const isCircuitLogin=action==='connect'||isDirectLogin;
 if(action==='wallet-connect'||action==='discover'||isCircuitLogin)loginAbort=new AbortController();
 const loginSignal=loginAbort?.signal;
 const directTimer=isDirectLogin?setTimeout(()=>{const reason=new Error('直接登录超时，请检查钱包请求或网络后重试');loginAbort.abort(reason);controller?.lock(false,reason);},45000):null;
 try{
 if(action==='wallet-connect'){
  stopRestore();
  status('请在钱包中确认连接。');
  await loadSdk(loginSignal);
  controller?.dispose();
  controller=new WalletController({sdk,provider:window.ethereum,onLock:invalidate});
  const {address}=await controller.discover([],{connectOnly:true,onProgress:message=>status(message)});
  await migrateCircuitHistory(controller,address,loginSignal);
  walletAddress=address;
  status('钱包已连接，请选择容器。');
 }
 else if(action==='discover'){
  if(!walletAddress||!controller)throw new Error('请先连接钱包');
  status('正在查询你的容器…');
  const recent=validCircuits([...readCircuitHistory(recentCircuitKey(walletAddress)),...legacyCircuits()]);
  const result=await controller.discover(recent,{reuseConnection:true,forceScan:choices.length>0,onProgress:message=>status(message)});
  walletAddress=result.address;
  choices=result.circuits;
  selectedCircuit=choices[0]||'';
  scanNote=result.scan?.failed?'加载失败，请检查网络后重试。':result.scan?.partial?'仅加载了部分最近记录，可改用手动输入电路编号。':'';
  status(choices.length?'请选择容器并进入工作台。':scanNote||'未找到容器，可改为手动输入电路编号。');
 }
 else if(isCircuitLogin){
  if(!walletAddress||!controller)throw new Error('请先连接钱包');
  const target=action==='manual-connect'?manualCircuit.trim():action==='recent-connect'?button.dataset.circuit:circuit;
  if(!target)throw new Error('请填写电路编号或选择容器');
  status('请在钱包确认 X Layer 文件写入授权。');
  const identity=await abortable(controller.connect(target),loginSignal);
  rememberCircuits(identity.address,[identity.account]);
  try{localStorage.setItem('oyt-circuit',identity.account);}catch{}
  scheduleExpiry(controller);
  remember();
  activateCatalog();
  status('身份和签名已验证。X Layer 主网，登录授权有效期 8 小时，仅 objects / pointers 权限。');
 }
 if(action==='save-upload-nodes'){
  const identity=controller?.identity;
  if(!identity)throw new Error('请先连接钱包');
  const names=[...document.querySelectorAll('#publication-workspace input[name=upload-node]:checked')].map(input=>input.value);
  saveUploadNodes(identity,names);
  uploadDraft=null;
  reportRelease(action,'success',`已保存 ${names.length} 个上传节点。`);
 }
 if(action==='save-spool'||action==='check-spool'){
  const form=document.querySelector('#publication-workspace [data-spool-panel]');
  const value=name=>form?.querySelector(`[name=${name}]`)?.value??'';
  const route={endpoint:value('spool-endpoint'),accessKey:value('spool-access'),secretKey:value('spool-secret')||readSpoolRoute()?.secretKey,bucket:value('spool-bucket'),enabled:!!form?.querySelector('[name=spool-enabled]')?.checked};
  if(action==='check-spool'){
   reportRelease('save-spool','progress','正在检查 Spool 网关和桶…');
   const {account,servers}=await checkSpoolRoute(route);
   reportRelease('save-spool','success',`连接正常：文件会存到电路 ${account} 的 ${servers.length} 个 TapeRelay 节点，桶是公开的。`);
  }else{
   const saved=saveSpoolRoute(route);
   reportRelease('save-spool','success',saved.enabled?'已保存。新上传的视频、海报和字幕会经由 Spool 存储。':'已保存，Spool 上传未启用。');
  }
 }
 if(action==='check-assets'){
  const note=document.querySelector('#copy-status');
  const say=message=>{if(note)note.textContent=message;status('副本：'+message);};
  say('正在核对并补齐副本，可能需要一段时间…');
  try{
   const film=getFilms().find(item=>item.id===button.dataset.film);
   if(!controller||!film)throw new Error(controller?'影片不存在':'请先重新登录并连接管理员钱包');
   const session=controller,epoch=session.epoch;
   const result=await checkAssets({sdk,controller:session,film});
   if(controller!==session||session.epoch!==epoch)return;
   let message=result.report;
   if(result.servers&&getFilms().find(item=>item.id===film.id)===film){
    const updated=withServers(film,result.servers);
    if(JSON.stringify(updated)!==JSON.stringify(film)){
     if(!save(getFilms().map(item=>item===film?updated:item)))throw new Error('本地保存失败');
     message+='。已更新资源节点列表，请点击「更新片库」同步。';
    }
   }
   say(message);
  }catch(error){say(error.message||'核对失败');}
 }
 if(action==='pull-catalog')await pullPublishedCatalog();
 if(action==='catalog'){
  if(batchRunning())throw new Error('请等批量上传操作完成后再更新片库。');
  await publishCatalog();
 }
 if(action==='catalog-cleanup'){
  const session=controller,identity=session?.identity;
  if(!identity)throw new Error('请先连接管理员钱包');
  await withContainerLock('catalog',identity,async()=>{
   const manifest=retiredCatalogs(identity.account).at(-1);
   if(!manifest)throw new Error('当前没有待释放的片库版本');
   reportRelease(action,'progress','正在核对最新片库和各节点副本…');
   const result=await releaseRetiredCatalog({
    sdk,controller:session,manifest,
    confirm:({objects,servers})=>confirmChange({
     title:'释放上一版片库？',
     message:`将释放旧版片库 ${manifest.slice(0,12)}… 的 ${objects} 个对象。请确认其他站点已停止使用此旧版。每个节点需确认一次钱包签名，共 ${servers} 次，无需 gas。`,
     action:'签名并释放',
    }),
    confirmUnverified:({files})=>confirmChange({
     title:'跳过无法核对的旧加密文件？',
     message:`${files.length} 个旧加密文件缺少可用密钥（${files.slice(0,3).map(file=>file.hash.slice(0,12)+'…').join('、')}${files.length>3?' 等':''}），无法核对共用对象。继续释放可能删除它们仍在使用的对象；这些文件在当前浏览器已无法读取。`,
     action:'跳过并继续',
    }),
    onProgress:message=>reportRelease(action,'progress',message),
   });
   if(!result){reportRelease(action,'warning','已取消，旧版仍保留。');return;}
   if(result.failed.length){
    reportRelease(action,'warning',`已释放 ${result.released.length} 个节点。尚未完成：${result.failed.join('、')}。可重试。`);
    return;
   }
   recordRetiredCatalog(identity.account,null,manifest);
   reportRelease(action,'success',result.kept?'本次核对完成，其他文件还在使用的对象已保留。':'旧版片库已释放。可在「存储节点」刷新用量。');
  });
 }
 if(action==='zip'){
  const session=controller?.identity?controller:null;
  const account=session?.identity.account||document.querySelector('#public-circuit')?.value;
  const packAdmin=includeAdmin;
  reportRelease('zip','progress',packAdmin?'正在准备观众端和管理后台 ZIP。':'正在准备公开站点 ZIP。');
  await loadSdk();
  const list=await files(account,session);
  const entries=list.map(file=>[packAdmin?'viewer/'+file.path:file.path,file.bytes]);
  if(packAdmin){
   const admin=await Promise.all(adminAssets.map(async path=>['admin/'+path,await readBuiltAsset('./'+path)]));
   entries.push(...admin,...list.map(file=>['admin/release-template/'+file.path,file.bytes]));
  }
  const zip=sdk.zipSync(Object.fromEntries(entries));
  const url=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));
  const link=document.createElement('a');link.href=url;link.download=packAdmin?'YouTape-with-admin.zip':'YouTape-public.zip';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  reportRelease('zip','success',packAdmin?'ZIP 已下载。观众端在 viewer/，后台在 admin/。':'公开站点 ZIP 已下载。');
 }
 if(action==='plan'){
  if(!controller?.identity)throw new Error('请先连接管理员钱包');
  plan=null;releaseFiles=null;siteAddress='';releaseFeedback.delete('publish');
  reportRelease('plan','progress','正在读取目标容器并估算交易数量。');
  const identity=await controller.assert(),epoch=controller.epoch;
  const pendingFiles=await files(identity.account,controller);
  const manifest=await controller.kernel.manifest(identity.resolved);
  const chain=await controller.chain();
  const pendingPlan=await sdk.planSitePublish({chain,registry:manifest.registry,container:identity.resolved.container,files:pendingFiles,fallback:'index.html',known:manifest.paths});
  if(controller.epoch!==epoch)throw new Error('授权已变化，请重新连接钱包后生成计划');
  plan=pendingPlan;releaseFiles=pendingFiles;
  reportRelease('plan','success','计划已生成。请核对交易数量和文件清单，再确认发布。');
 }
 if(isPublishing){
  const session=controller,approved=plan,filesToPublish=releaseFiles;
  if(!session?.identity||!approved)throw new Error('请先生成有效发布计划');
  reportRelease('publish','progress','正在重新核验钱包、电路和发布计划。');
  const identity=await session.assert(),signal=session.abort.signal;
  const assertActive=()=>signal.throwIfAborted();
  const planned=filesToPublish.find(file=>file.path==='site-config.json');
  const decoder=new TextDecoder();
  if(JSON.stringify(siteConfig(identity.account))!==decoder.decode(planned.bytes))throw new Error('网站入口已修改，请重新生成发布计划');
  const chain=await session.chain();
  assertActive();
  const onStep=step=>{
   lastPublishedPath=step.path;
   reportRelease('publish','progress','已确认 '+step.sent+' 笔交易 · '+step.path);
  };
  if(action==='publish-hosted'){
   const manifest=await session.kernel.manifest(identity.resolved);
   if(manifest.registry.toLowerCase()!==approved.registry.toLowerCase())throw new Error('网站仓库已变化，请重新生成发布计划');
   reportRelease('publish','progress','正在准备托管发布和 gas 预算…');
   const publishingChain=await withContainerLock('hosted',identity,()=>publishHosted({identity,chain,plan:approved,files:filesToPublish,execute:sdk.executeSitePublish,assertActive,onStep,onStage:(stage,amount)=>{
    const message=stage==='authorize'?'请在主钱包确认授予本容器的一小时网站写入权限。':'请在主钱包确认向临时发布钱包转入 '+amount+' OKB。';
    reportRelease('publish','progress',message);
   }}));
   const remaining=await sdk.planSitePublish({chain:publishingChain,registry:approved.registry,container:approved.container,files:filesToPublish,fallback:approved.fallback.want});
   if(remaining.txs)throw new Error('链上回读仍有文件或回退路径待更新，请重新生成发布计划');
  }else{
   reportRelease('publish','progress',approved.txs?'请打开钱包，逐笔确认发布交易。':'正在核验目标容器中的网页。');
   await sdk.executeSitePublish({chain:confirmedPublishChain(chain,{assertActive}),plan:approved,files:filesToPublish,onStep});
  }
  assertActive();
  plan=null;releaseFiles=null;releaseFeedback.delete('plan');
  siteAddress='tape://'+identity.account+'/';
  reportRelease('publish','success','网页发布完成，已读回核验。'+(action==='publish-hosted'?' 可将临时钱包剩余的 gas 退回主钱包。':''));
  try{
   const access=await inspectPublicAccess(session);
   if(!signal.aborted)publicAccess=access;
  }catch{
   if(!signal.aborted)reportRelease('public-access','error','网页已发布，暂未读到公开状态。可以重新检查。');
  }
 }
 if(isPublicAccess){
  const session=controller;
  if(!session?.identity)throw new Error('请先连接电路持有人钱包');
  const {signal}=session.abort;
  reportRelease('public-access','progress',action==='enable-public-access'?'正在重新核对费用，随后请在钱包确认。':'正在读取链上公开状态。');
  const access=action==='enable-public-access'
   ? await enablePublicAccess(session,publicAccess)
   : await inspectPublicAccess(session);
  signal.throwIfAborted();
  publicAccess=access;
  if(access.status==='open')siteAddress='tape://'+session.identity.account+'/';
  reportRelease('public-access',access.quoteChanged?'error':'success',access.quoteChanged?'报价已更新，请核对后再确认。':access.status==='open'?'已核对链上公开有效期。':'已读取链上公开状态。');
 }
 if(action==='refund-hosted'){
  const session=controller;
  if(!session?.identity)throw new Error('请连接持有此容器的钱包');
  const identity=await session.assert(),signal=session.abort.signal;
  reportRelease(action,'progress','正在查询临时发布钱包的余额…');
  const refunded=await withContainerLock('hosted',identity,()=>refundHosted({identity,assertActive:()=>signal.throwIfAborted()}));
  reportRelease(action,'success',refunded>0n?'剩余余额已退回主钱包。':'临时发布钱包暂无可退余额。');
 }
 }catch(error){
  let message=error.code===4001?'已取消钱包操作。':error.code===-32002?'钱包中有等待确认的请求，请打开钱包处理后重试。':error.code===4902?'请在钱包添加 X Layer 主网（Chain ID 196）后重试。':error.message||'操作失败';
  if(lastPublishedPath&&/^写完后/.test(message))message=lastPublishedPath+' · '+message;
  if(isPublishing){plan=null;releaseFiles=null;releaseFeedback.delete('plan');}
  if(isRelease)reportRelease(isPublishing?'publish':isPublicAccess?'public-access':action==='check-spool'?'save-spool':action,'error',message+(isPublishing?' 请检查钱包交易状态，再生成发布计划继续。':''));
  else status(message);
 }finally{clearTimeout(directTimer);busy=false;button.disabled=false;if(isRelease){
  panel();
  document.querySelector('#publication-workspace [data-integrate="'+action+'"]:enabled')?.focus({preventScroll:true});
 }else if(isCircuitLogin)panel();
 if(!wall.hidden)status(lastStatus);}}
 );
 window.addEventListener('pagehide',()=>{
  stopRestore();
  clearTimeout(sessionTimer);
  controller?.dispose();
  controller=null;
 });
 window.addEventListener('pageshow',event=>{if(event.persisted)void restore();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&controller?.identity)controller.assert().catch(()=>{});});
 void restore();
 panel();
 return {catalogChanged(){if(releaseFeedback.get('catalog')?.tone==='success')releaseFeedback.delete('catalog');},deleteFilm,uploadResource,uploadFilmAsset,publishCatalogFromUpload,convertResource,ready:()=>!!controller?.identity,uploadSignal:()=>controller?.identity?controller.abort.signal:null};
}
