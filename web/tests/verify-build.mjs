import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rmdir,unlink,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
 const film={id:'film',title:'公开影片',type:'短片',year:2026,length:12};
 await writeFile(file,JSON.stringify({version:1,circuit:'123.2.0.tape',relayVersion:2,films:[film,{...film,id:'draft',title:'草稿',status:'draft'}]}));
 const packaged=build('--catalog',file);
 assert.equal(packaged.status,0,packaged.stderr);
 const catalog=JSON.parse(await readFile(new URL('../dist/deweb/catalog.json',import.meta.url),'utf8'));
 assert.equal(catalog.relayVersion,2);
 assert.deepEqual(catalog.films.map(item=>item.id),['film']);
 assert.notEqual(build('--circuit','321.2.0','--catalog',file).status,0);
 console.log('PASS: independent build outputs, optional scoped snapshot, and public-only catalog.');
}finally{
 const reset=build();
 await unlink(file).catch(()=>{});
 await rmdir(directory);
 if(reset.status!==0)throw new Error(reset.stderr);
}
