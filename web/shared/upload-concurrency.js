const STALL_MS=12000;
const FAST_CHUNK_MS=4000;
const MIN_SERIAL_MS=12000;
const FAST_CHUNKS_TO_RESUME=3;
const VIDEO_CHUNK_MIN=256*1024;

// Gate each SDK upload before it signs the request and starts its timeout.
export function adaptiveNodeUploads(client,signal,onModeChange){
 const waiting=[],active=new Set();
 let limit=2,stallTimer,serialSince=0,fastChunks=0;

 function watchForStall(){
  clearTimeout(stallTimer);
  if(limit!==2||signal.aborted||active.size!==2)return;
  const chunks=[...active].filter(job=>job.videoChunk);
  if(chunks.length!==2)return;
  const oldest=Math.min(...chunks.map(job=>job.started));
  stallTimer=setTimeout(()=>{
   if(signal.aborted)return;
   limit=1;
   serialSince=Date.now();
   fastChunks=0;
   onModeChange?.(1);
  },Math.max(0,oldest+STALL_MS-Date.now()));
 }

 async function send(job){
  job.started=Date.now();
  job.serial=limit===1;
  active.add(job);
  let succeeded=false;
  try{
   job.resolve(await client.upload(...job.args));
   succeeded=true;
  }catch(error){job.reject(error);}
  finally{
   active.delete(job);
   if(limit===1&&job.serial&&job.videoChunk){
    const quick=succeeded&&Date.now()-job.started<=FAST_CHUNK_MS;
    fastChunks=quick?fastChunks+1:0;
    if(fastChunks>=FAST_CHUNKS_TO_RESUME&&Date.now()-serialSince>=MIN_SERIAL_MS&&waiting.length&&!signal.aborted){
     limit=2;
     onModeChange?.(2);
    }
   }
   dispatch();
  }
 }

 function dispatch(){
  while(!signal.aborted&&waiting.length&&active.size<limit)void send(waiting.shift());
  watchForStall();
 }

 function stop(){
  clearTimeout(stallTimer);
  for(const {reject} of waiting.splice(0))reject(signal.reason??new Error('上传已停止'));
 }

 signal.addEventListener('abort',stop,{once:true});
 return {
  client:{...client,upload(...args){
   signal.throwIfAborted();
   return new Promise((resolve,reject)=>{
    waiting.push({args,resolve,reject,videoChunk:args[2]?.byteLength>=VIDEO_CHUNK_MIN});
    dispatch();
   });
  }},
  close(){signal.removeEventListener('abort',stop);stop();},
 };
}
