import {mkdir,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {readObject,readFile,parseManifest} from '@taperelay/client';
import {createStoreClient} from '@tapestore/client';
import {selectFeaturedFilms} from '../shared/catalog.js';
import {createRelayObjectClient} from '../shared/relay-read.js';
import {readRelayPoster} from '../shared/relay-posters.js';

const sdk={readObject,readFile,parseManifest,createStoreClient};
const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
const maxBytes=16*1024*1024;

export async function writeFeaturedPosters(output,films,{enabled=false,load}={}){
 const directory=resolve(output,'featured-posters');
 if(dirname(directory)!==resolve(output))throw new Error('精选海报路径不在构建目录内');
 await rm(directory,{recursive:true,force:true});
 if(!enabled)return [];
 const loadPoster=load??(ref=>readRelayPoster(sdk,ref,maxBytes,createRelayObjectClient(sdk,{signal:AbortSignal.timeout(12000)})));
 const refs=new Map(selectFeaturedFilms(films)
  .map(film=>film.posterRelay)
  .filter(ref=>!ref?.envelope&&/^[a-f0-9]{64}$/.test(ref?.manifest??''))
  .map(ref=>[ref.manifest,ref]));
 const names=[];
 for(const [hash,ref] of [...refs].slice(0,32)){
  let blob;
  try{blob=await loadPoster(ref);}
  catch(error){console.warn('精选海报将在观众端从 TapeRelay 加载：'+hash.slice(0,12)+' '+error.message);continue;}
  const extension=extensions[blob.type];
  if(!extension||blob.size<1||blob.size>maxBytes)continue;
  const name=hash+'.'+extension;
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,name),new Uint8Array(await blob.arrayBuffer()));
  names.push(name);
 }
 return names;
}
