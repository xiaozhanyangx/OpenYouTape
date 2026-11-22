import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,readdir,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const temp=await mkdtemp(join(tmpdir(),'openyoutape-build-'));
try{
 const input=join(temp,'backup.json');await writeFile(input,JSON.stringify({films:[{id:'public',title:'公开影片',type:'短片',year:2026,length:12,status:'published'},{id:'draft',title:'PRIVATE_DRAFT_MARKER',type:'短片',year:2026,length:12,status:'draft'}]}));
 const build=spawnSync(process.execPath,['scripts/build.mjs','--catalog',input],{cwd:root,encoding:'utf8'});assert.equal(build.status,0,build.stderr);
 assert.deepEqual((await readdir(join(root,'dist/deweb'))).sort(),['app.js','catalog.json','index.html','sdk.bundle.js','style.css'].sort());
 const catalog=JSON.parse(await readFile(join(root,'dist/deweb/catalog.json'),'utf8'));assert.equal(catalog.films.length,1);assert.equal(catalog.films[0].id,'public');
 assert.ok(!(await readFile(join(root,'dist/deweb/index.html'),'utf8')).includes('admin.html'));
 for(const filename of await readdir(join(root,'dist/deweb')))assert.ok(!(await readFile(join(root,'dist/deweb',filename),'utf8')).includes('PRIVATE_DRAFT_MARKER'));
 console.log('PASS: independent build outputs, CLI catalog import, drafts excluded from public deployment.');
}finally{
 // Only files created by this test are removed; never recurse over a computed workspace path.
 await rm(join(temp,'backup.json'),{force:true});await rmdir(temp);
 const reset=spawnSync(process.execPath,['scripts/build.mjs'],{cwd:root,encoding:'utf8'});if(reset.status!==0)throw new Error(reset.stderr);
}
