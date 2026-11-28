import '../../shared/theme.js';
import {setPublicCatalog,setPublicCatalogStatus} from '../../shared/catalog.js';
import {loadRelayCatalogRevision,siteConfig} from '../../shared/catalog-relay.js';
globalThis.__OYT_PUBLIC__=true;
setPublicCatalogStatus('loading');

async function readJSON(path){
 const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error('无法读取 '+path);
 return response.json();
}

const app=document.querySelector('#app');
if(/^#\/(film|watch)\//.test(location.hash)){
 app.innerHTML='<div class="empty-state" role="status"><h1>正在查找影片</h1></div>';
}
let config,hasSnapshot=false,rendered=false,checking=false,revision=-1;
const resolveImport=promise=>promise.then(sdk=>({sdk}),error=>({error}));
let sdkModule=resolveImport(import('./sdk.bundle.js'));

async function checkCatalog(){
 if(checking)return;
 checking=true;
 setPublicCatalogStatus('loading');
 if(rendered)document.dispatchEvent(new Event('oyt-catalog-check-state'));
 else if(app.querySelector('[data-retry-catalog]'))app.textContent='正在核对最新片库…';
 try{
  if(!sdkModule){
   const path=new URL('./sdk.bundle.js',import.meta.url);
   path.searchParams.set('retry',Date.now());
   sdkModule=resolveImport(import(path.href));
  }
  const {sdk,error}=await sdkModule;
  if(error){sdkModule=null;throw error;}
  const latest=await loadRelayCatalogRevision({sdk,config,afterVersion:revision});
  const changed=latest&&setPublicCatalog(latest.catalog);
  if(latest)revision=latest.relayVersion;
  setPublicCatalogStatus('ready');
  if(!rendered){await import('./app.js');rendered=true;}
  else document.dispatchEvent(new Event(changed?'oyt-public-catalog':'oyt-catalog-check-state'));
 }catch(error){
  setPublicCatalogStatus('error');
  if(rendered)document.dispatchEvent(new Event('oyt-catalog-check-state'));
  else{
   app.innerHTML='<div class="empty-state"><p role="status"></p><button type="button" class="button glass" data-retry-catalog>重试</button></div>';
   app.querySelector('[role=status]').textContent='公开片库加载失败：'+error.message;
  }
 }finally{checking=false;}
}

app.addEventListener('click',event=>{if(event.target.closest('[data-retry-catalog]'))void checkCatalog();});
const [snapshotResult,configResult]=await Promise.allSettled([readJSON('./catalog.json'),readJSON('./site-config.json')]);
const snapshot=snapshotResult.value;
config=configResult.value;
if(snapshot&&Number.isSafeInteger(snapshot.relayVersion)&&snapshot.relayVersion>=0){
 try{
  const fallback=siteConfig(snapshot.circuit);
  if(fallback.circuit&&fallback.circuit===snapshot.circuit&&(!config||config.circuit===fallback.circuit)){
   setPublicCatalog(snapshot);
   hasSnapshot=true;
   revision=snapshot.relayVersion;
   config??=fallback;
  }
 }catch{/* Recover by reading TapeRelay. */}
}
if(hasSnapshot){await import('./app.js');rendered=true;}
await checkCatalog();
