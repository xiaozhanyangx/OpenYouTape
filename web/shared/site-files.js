import {MAX_CATALOG_BYTES,siteConfig} from './catalog-relay.js';
import {publicCatalog} from './catalog.js';

export const siteAssets={
 'app.js':'text/javascript',
 'style.css':'text/css',
 'sdk.bundle.js':'text/javascript',
 'index.html':'text/html',
};
export const adminAssets=['admin.html','admin.css','admin.js',...Object.keys(siteAssets)];

export function encodeSiteCatalog(circuit,catalog,relayVersion){
 const {circuit:account}=siteConfig(circuit);
 if(!account||catalog?.version!==1||!Number.isSafeInteger(relayVersion)||relayVersion<0)throw new Error('网站片库快照或版本无效');
 const snapshot=publicCatalog(catalog.films,catalog.site);
 const bytes=new TextEncoder().encode(JSON.stringify({...snapshot,circuit:account,relayVersion}));
 if(bytes.length>MAX_CATALOG_BYTES)throw new Error('网站片库超过 8 MiB');
 return bytes;
}

export async function releaseFiles(circuit,readAsset,{catalog,relayVersion}){
 const config=siteConfig(circuit);
 if(!config.circuit)throw new Error('请先选择 X Layer 片库电路');
 const files=await Promise.all(Object.entries(siteAssets).map(async([path,contentType])=>({
  path,contentType,bytes:await readAsset(path),
 })));
 files.push({path:'site-config.json',contentType:'application/json',bytes:new TextEncoder().encode(JSON.stringify(config))});
 files.push({path:'catalog.json',contentType:'application/json',bytes:encodeSiteCatalog(config.circuit,catalog,relayVersion)});
 return files;
}
