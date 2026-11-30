import {build} from 'esbuild';
import {mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {siteConfig} from '../shared/catalog-relay.js';
import {encodeSiteCatalog,siteAssets} from '../shared/site-files.js';
import {clearPublicSeo,publicSiteOrigin,writePublicSeo} from './seo.mjs';
import {writeFeaturedPosters} from './featured-posters.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));process.chdir(root);
const arg=process.argv.indexOf('--circuit');
if(arg>=0&&!process.argv[arg+1])throw new Error('--circuit 需要网站电路编号');
const siteArg=process.argv.indexOf('--site-url');
if(siteArg>=0&&!process.argv[siteArg+1])throw new Error('--site-url 需要 HTTPS 站点网址');
const origin=siteArg>=0?publicSiteOrigin(process.argv[siteArg+1]):null;
const catalogArg=process.argv.indexOf('--catalog');
if(catalogArg>=0&&!process.argv[catalogArg+1])throw new Error('--catalog 需要网站片库快照路径');
const snapshot=catalogArg>=0?JSON.parse(await readFile(process.argv[catalogArg+1],'utf8')):null;
const config=siteConfig(arg>=0?process.argv[arg+1]:snapshot?.circuit);
const catalog=snapshot?encodeSiteCatalog(config.circuit,snapshot,snapshot.relayVersion):null;
const hostedAdminViewer=process.argv.includes('--hosted-admin-viewer');
if(hostedAdminViewer&&!catalog)throw new Error('--hosted-admin-viewer 需要 --catalog 公开片库快照');
const requestedFeaturedPosters=process.argv.includes('--cache-featured-posters');
if(requestedFeaturedPosters&&!catalog)throw new Error('--cache-featured-posters 需要 --catalog 片库快照');
if(snapshot&&snapshot.circuit!==config.circuit)throw new Error('片库快照与网站电路不匹配');
for(const directory of ['dist/admin/release-template','dist/deweb'])await mkdir(directory,{recursive:true});
const common={bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,external:['node:*','./sdk.bundle.js']};
const managedMediaSourceAttachment={
 name:'managed-media-source-object-url',
 setup(builder){
  builder.onLoad({filter:/[\\/]mediasource\.mjs$/},async({path})=>{
   if(!/[@]taperelay[\\/]client[\\/]src[\\/]mediasource\.mjs$/.test(path))return;
   // WebKit documents attaching ManagedMediaSource with an object URL.
   // The existence of HTMLMediaElement.srcObject does not guarantee that its setter accepts it.
   const source=await readFile(path,'utf8');
   const attach=/if \(managed && 'srcObject' in media\) media\.srcObject = ms;\s*else \{ url = URL\.createObjectURL\(ms\); media\.src = url; \}/;
   const detach="if (managed) media.srcObject = null; else media.removeAttribute('src');";
   if(!attach.test(source)||!source.includes(detach))throw new Error('TapeRelay 媒体源适配需重新核对 SDK');
   return {contents:source.replace(attach,'url = URL.createObjectURL(ms); media.src = url;')
    .replace(detach,"media.removeAttribute('src');"),loader:'js'};
  });
 },
};
await build({...common,entryPoints:['shared/sdk-entry.js'],outfile:'dist/admin/sdk.bundle.js',plugins:[managedMediaSourceAttachment]});
await build({...common,entryPoints:['apps/admin/admin.js'],outfile:'dist/admin/admin.js'});
await build({...common,entryPoints:['apps/deweb/app.js'],outfile:'dist/admin/app.js'});
await build({...common,entryPoints:['apps/deweb/public-entry.js'],outfile:'dist/deweb/app.js'});
await copyFile('apps/admin/index.html','dist/admin/admin.html');await copyFile('apps/admin/admin.css','dist/admin/admin.css');
const sourceHtml=await readFile('apps/deweb/index.html','utf8');
const publicHtml=sourceHtml.replace('</head>',[
 '<link rel="preload" href="catalog.json" as="fetch" crossorigin>',
 '<link rel="preload" href="site-config.json" as="fetch" crossorigin>',
 '<link rel="modulepreload" href="sdk.bundle.js">',
 '</head>',
].join('\n'));
const adminPreview=sourceHtml.replace('</head>','<meta name="robots" content="noindex, nofollow"></head>');
const publicHomeScript=`<script type="module">
 const circuit=new URLSearchParams(location.search).get('circuit')||'';
 const preview=/^\\d+\\.2\\.\\d+\\.tape$/.test(circuit);
 await import(preview?'./app.js':'./release-template/app.js');
</script>`;
await writeFile('dist/admin/index.html',hostedAdminViewer
 ? adminPreview.replace('<script type="module" src="app.js"></script>',publicHomeScript)
 : adminPreview);
for(const [name,contents] of [['site-config.json',JSON.stringify(config,null,2)],['catalog.json',catalog]]){
 const file='dist/admin/'+name;
 if(hostedAdminViewer)await writeFile(file,contents);
 else await rm(file,{force:true});
}
await copyFile('apps/deweb/style.css','dist/admin/style.css');
// A deployed admin needs the generic public template beside its own assets.
const templateDirectory='dist/admin/release-template/';
await Promise.all(Object.keys(siteAssets).map(asset=>asset==='index.html'
 ?writeFile(templateDirectory+asset,publicHtml)
 :copyFile(asset==='app.js'?'dist/deweb/app.js':'dist/admin/'+asset,templateDirectory+asset)));
await writeFile(templateDirectory+'site-config.json',JSON.stringify(siteConfig(),null,2));
const films=catalog?JSON.parse(new TextDecoder().decode(catalog)).films:[];
const featuredPosters=await writeFeaturedPosters('dist/deweb',films,{enabled:!!catalog&&(!!origin||requestedFeaturedPosters)});
const html=featuredPosters.length
 ? publicHtml.replace('<html lang="zh-CN"','<html lang="zh-CN" data-featured-posters="'+featuredPosters.join(' ')+'"')
 : publicHtml;
await clearPublicSeo();
if(origin)await writePublicSeo({template:html,origin,films});
else await writeFile('dist/deweb/index.html',html);
await copyFile('apps/deweb/style.css','dist/deweb/style.css');await copyFile('dist/admin/sdk.bundle.js','dist/deweb/sdk.bundle.js');await writeFile('dist/deweb/site-config.json',JSON.stringify(config,null,2));
if(catalog)await writeFile('dist/deweb/catalog.json',catalog);
else await rm('dist/deweb/catalog.json',{force:true});
console.log(`Built dist/admin and dist/deweb. Catalog pointer: ${config.circuit||'(configure in admin)'} / catalog.`);
