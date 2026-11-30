import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rmdir,unlink,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeFeaturedPosters} from '../scripts/featured-posters.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const build=(...args)=>spawnSync(process.execPath,['scripts/build.mjs',...args],{cwd:root,encoding:'utf8'});
const directory=await mkdtemp(join(tmpdir(),'oyt-snapshot-'));
const file=join(directory,'catalog.json');
try{
 const result=build('--circuit','123.2.0');assert.equal(result.status,0,result.stderr);
 assert.deepEqual((await readdir(new URL('../dist/deweb/',import.meta.url))).sort(),['app.js','site-config.json','index.html','sdk.bundle.js','style.css'].sort());
 const config=JSON.parse(await readFile(new URL('../dist/deweb/site-config.json',import.meta.url),'utf8'));assert.deepEqual(config,{version:1,circuit:'123.2.0.tape',pointer:'catalog'});
 assert.ok(!(await readFile(new URL('../dist/deweb/index.html',import.meta.url),'utf8')).includes('admin.html'));
 assert.notEqual(build('--circuit','https://example.com').status,0);
 assert.notEqual(build('--circuit').status,0);
 assert.notEqual(build('--catalog','backup.json').status,0);
 assert.notEqual(build('--hosted-admin-viewer').status,0);
 assert.notEqual(build('--cache-featured-posters').status,0);
 const film={id:'film',title:'公开影片',type:'短片',year:2026,length:12};
 await writeFile(file,JSON.stringify({version:1,circuit:'123.2.0.tape',relayVersion:2,films:[film,{...film,id:'draft',title:'草稿',status:'draft'}]}));
 const packaged=build('--catalog',file);
 assert.equal(packaged.status,0,packaged.stderr);
 const catalog=JSON.parse(await readFile(new URL('../dist/deweb/catalog.json',import.meta.url),'utf8'));
 assert.equal(catalog.relayVersion,2);
 assert.deepEqual(catalog.films.map(item=>item.id),['film']);
 assert.notEqual(build('--circuit','321.2.0','--catalog',file).status,0);
 const hosted=build('--catalog',file,'--hosted-admin-viewer');
 assert.equal(hosted.status,0,hosted.stderr);
 const adminPath=name=>new URL('../dist/admin/'+name,import.meta.url);
 assert.match(await readFile(adminPath('index.html'),'utf8'),/import\(preview\?'\.\/app\.js':'\.\/release-template\/app\.js'\)/);
 assert.deepEqual(await readFile(adminPath('catalog.json')),await readFile(new URL('../dist/deweb/catalog.json',import.meta.url)));
 assert.equal(JSON.parse(await readFile(adminPath('site-config.json'),'utf8')).circuit,'123.2.0.tape');
 const indexed=build('--catalog',file,'--site-url','https://example.com/');
 assert.equal(indexed.status,0,indexed.stderr);
 await assert.rejects(()=>readFile(adminPath('catalog.json')),error=>error.code==='ENOENT');
 const seoPath=path=>new URL('../dist/deweb/'+path,import.meta.url);
 const homepage=await readFile(seoPath('index.html'),'utf8');
 assert.ok(homepage.includes('首个完全去中心化的影视系统'));
 assert.ok(homepage.includes('property="og:image" content="https://example.com/og.png"'));
 assert.ok(homepage.includes('<a href="/films/film/">公开影片</a>'));
 const detail=await readFile(seoPath('films/film/index.html'),'utf8');
 assert.ok(detail.includes('<link rel="canonical" href="https://example.com/films/film/">'));
 assert.match(detail,/<head><base href="\/">.*?<link rel="stylesheet" href="style\.css">/s);
 assert.match(detail,/<link rel="preload" href="catalog\.json" as="fetch" crossorigin>/);
 assert.match(detail,/<link rel="modulepreload" href="sdk\.bundle\.js">/);
 assert.ok(detail.includes('href="/films/film/#/watch/film"'));
 assert.ok(detail.includes('<h1>公开影片</h1>'));
 assert.deepEqual(await readdir(seoPath('films/')),['film']);
 assert.ok((await readFile(seoPath('og.png'))).length>0);
 assert.ok((await readFile(seoPath('sitemap.xml'),'utf8')).includes('<loc>https://example.com/films/film/</loc>'));
 assert.ok((await readFile(seoPath('robots.txt'),'utf8')).includes('Sitemap: https://example.com/sitemap.xml'));
 assert.ok((await readFile(new URL('../dist/admin/admin.html',import.meta.url),'utf8')).includes('noindex'));
 const template=asset=>new URL('../dist/admin/release-template/'+asset,import.meta.url);
 for(const asset of ['app.js','sdk.bundle.js','style.css'])assert.deepEqual(await readFile(template(asset)),await readFile(seoPath(asset)));
 const templateHtml=await readFile(template('index.html'),'utf8');
 assert.match(templateHtml,/<!doctype html>/i);
 assert.ok(!templateHtml.includes('https://example.com'),'The admin template stays portable');
 assert.deepEqual(JSON.parse(await readFile(template('site-config.json'),'utf8')),{version:1,circuit:'',pointer:'catalog'});
 await assert.rejects(()=>readFile(template('catalog.json')),error=>error.code==='ENOENT');
 const poster={manifest:'a'.repeat(64),account:'123.2.0.tape',servers:['relay1.taperelay.com:443']};
 const bytes=Uint8Array.of(255,216,255,217);
 const requested=[];
 const names=await writeFeaturedPosters(directory,[
  {...film,featured:true,posterRelay:poster},
  {...film,featured:true,posterRelay:poster},
  {...film,featured:false,posterRelay:{...poster,manifest:'b'.repeat(64)}},
 ],{enabled:true,load:async ref=>{requested.push(ref.manifest);return new Blob([bytes],{type:'image/jpeg'});}});
 assert.deepEqual(names,[poster.manifest+'.jpg']);
 assert.deepEqual(requested,[poster.manifest]);
 assert.deepEqual(await readFile(join(directory,'featured-posters',names[0])),Buffer.from(bytes));

 assert.notEqual(build('--site-url','https://example.com/subpath').status,0);
 console.log('PASS: independent build outputs, optional scoped snapshot, and public-only catalog.');
}finally{
 await writeFeaturedPosters(directory,[]);
 const reset=build();
 await unlink(file).catch(()=>{});
 await rmdir(directory);
 if(reset.status!==0)throw new Error(reset.stderr);
}
