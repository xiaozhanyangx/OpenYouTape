import {openRelayFileWithKey} from '../../shared/relay-read.js';

const MEMORY_LIMIT=64*1024*1024;
const READ_SIZE=4*1024*1024;

export async function withOriginalFile(sdk,ref,key,signal,onRead,useFile){
 const source=await openRelayFileWithKey(sdk,ref,key,{signal});
 const {name,contentType,size}=source.manifest;
 try{
  signal.throwIfAborted();
  if(size<=MEMORY_LIMIT){
   const bytes=await source.read(0,size);
   signal.throwIfAborted();
   return await useFile(new File([bytes],name,{type:contentType}));
  }
  const root=await navigator.storage?.getDirectory?.();
  if(!root)throw new Error('此浏览器无法暂存大型视频，请直接上传原文件');
  const temporary='oyt-public-'+crypto.randomUUID();
  try{
   const handle=await root.getFileHandle(temporary,{create:true});
   const writer=await handle.createWritable();
   try{
    for(let start=0;start<size;start+=READ_SIZE){
     signal.throwIfAborted();
     const end=Math.min(size,start+READ_SIZE);
     await writer.write(await source.read(start,end));
     onRead(end,size);
    }
    await writer.close();
   }catch(error){
    await writer.abort().catch(()=>{});
    throw error;
   }
   signal.throwIfAborted();
   return await useFile(new File([await handle.getFile()],name,{type:contentType}));
  }finally{await root.removeEntry(temporary).catch(()=>{});}
 }finally{source.close();}
}
