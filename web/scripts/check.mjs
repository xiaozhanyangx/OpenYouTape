import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('..',import.meta.url)));
let count=0;
async function check(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=`${dir}/${item.name}`;if(item.isDirectory())await check(path);else if(/\.(m?js)$/.test(item.name)){const result=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});if(result.status!==0)process.exit(result.status||1);count++;}}}
for(const path of ['apps','shared','scripts','tests','vendor'])await check(path);
console.log(`Syntax checked ${count} source and test files.`);
