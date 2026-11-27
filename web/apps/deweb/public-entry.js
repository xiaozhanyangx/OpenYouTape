import '../../shared/theme.js';
import {setPublicCatalog} from '../../shared/catalog.js';
import {loadRelayCatalogRevision,siteConfig} from '../../shared/catalog-relay.js';
globalThis.__OYT_PUBLIC__=true;

async function readJSON(path){
 const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error('无法读取 '+path);
 return response.json();
}

try{
 const [snapshotResult,configResult]=await Promise.allSettled([readJSON('./catalog.json'),readJSON('./site-config.json')]);
 const snapshot=snapshotResult.value,config=configResult.value;
 let shown=false;
 if(snapshot&&Number.isSafeInteger(snapshot.relayVersion)&&snapshot.relayVersion>=0){
  try{
   const {circuit}=siteConfig(snapshot.circuit);
   if(circuit&&circuit===snapshot.circuit&&(!config||config.circuit===circuit)){
    setPublicCatalog(snapshot);shown=true;
   }
  }catch{/* Recover by reading TapeRelay. */}
 }
 if(shown)await import('./app.js');
 try{
  const sdk=await import('./sdk.bundle.js');
  const latest=await loadRelayCatalogRevision({sdk,config:config??(shown?siteConfig(snapshot.circuit):null),afterVersion:shown?snapshot.relayVersion:-1});
  if(latest&&setPublicCatalog(latest.catalog)&&shown)document.dispatchEvent(new Event('oyt-public-catalog'));
  if(!shown)await import('./app.js');
 }catch(error){if(!shown)throw error;}
}catch(error){document.querySelector('#app').textContent='公开片库加载失败：'+error.message;}
