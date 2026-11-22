import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const build=(...args)=>spawnSync(process.execPath,['scripts/build.mjs',...args],{cwd:root,encoding:'utf8'});
try{
 const result=build('--circuit','123.2.0');assert.equal(result.status,0,result.stderr);
 assert.deepEqual((await readdir(new URL('../dist/deweb/',import.meta.url))).sort(),['app.js','site-config.json','index.html','sdk.bundle.js','style.css'].sort());
 const config=JSON.parse(await readFile(new URL('../dist/deweb/site-config.json',import.meta.url),'utf8'));assert.deepEqual(config,{version:1,circuit:'123.2.0.tape',pointer:'catalog'});
 assert.ok(!(await readFile(new URL('../dist/deweb/index.html',import.meta.url),'utf8')).includes('admin.html'));
 assert.notEqual(build('--circuit','https://example.com').status,0);
 assert.notEqual(build('--circuit').status,0);
 assert.notEqual(build('--catalog','backup.json').status,0);
 console.log('PASS: independent build outputs, fixed circuit config, catalog JSON excluded, invalid config rejected.');
}finally{const reset=build();if(reset.status!==0)throw new Error(reset.stderr);}
