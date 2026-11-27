import {createRelayObjectClient} from '../../shared/relay-read.js';
import {deviceKeyPair} from './private-keys.js';

export function resourceEntries(film){
 const entries=[];
 if(film.relay||film.video||film.demo)entries.push({key:'original',kind:'video',label:'原始片源',ref:film.relay,url:film.video,demo:!film.relay&&!film.video&&film.demo});
 for(const source of film.sources||[])entries.push({key:'source:'+source.id,kind:'video',label:source.label,ref:source.relay,url:source.video});
 if(film.posterRelay||film.image)entries.push({key:'poster',kind:'poster',label:'海报',ref:film.posterRelay,url:film.image});
 for(const sub of film.subtitles||[])entries.push({key:'subtitle:'+sub.lang,kind:'subtitle',label:sub.label+'字幕',ref:sub.relay});
 return entries;
}

export function removeAsset(film,key){
 if(key==='poster'){const {posterRelay,...rest}=film;return {...rest,image:''};}
 if(key==='original'){const {relay,...rest}=film;return {...rest,video:'',demo:false};}
 if(key.startsWith('source:'))return {...film,sources:(film.sources||[]).filter(s=>s.id!==key.slice(7))};
 if(key.startsWith('subtitle:'))return {...film,subtitles:(film.subtitles||[]).filter(s=>s.lang!==key.slice(9))};
 throw new Error('资源类型无效');
}
export function withServers(film,servers){const patch=ref=>ref?{...ref,servers:[...servers]}:ref;return {...film,posterRelay:patch(film.posterRelay),relay:patch(film.relay),sources:(film.sources||[]).map(s=>({...s,relay:patch(s.relay)})),subtitles:(film.subtitles||[]).map(s=>({...s,relay:patch(s.relay)}))};}
function replicaState(server, state) {
 if (state?.ok) return server+' 齐全';
 if (Number.isInteger(state?.missing)) return server+' 缺 '+state.missing;
 return server+' 核对失败（'+(state?.code||'无结果')+'）';
}

async function assetReplicas(sdk,{client,servers,auth,ref}){
 if(!ref.envelope){
  const store=sdk.createTapeStore({account:ref.account,servers,auth,client});
  return {check:()=>store.check(ref.manifest),repair:()=>store.repair(ref.manifest)};
 }
 const keys=deviceKeyPair(sdk,ref.account);
 if(!keys)throw new Error('此浏览器缺少上传时的加密私钥，请在原上传设备核对副本');
 let objects;
 try{objects=await sdk.fileObjects(client,ref.servers,'envelope',ref.envelope,[keys]);}
 finally{keys.secretKey.fill(0);}
 const report=()=>sdk.checkReplicas(client,servers,auth,objects);
 return {
  async check(){
   const state=await report();
   return {objects:new Set(objects).size,servers:Object.fromEntries(servers.map(server=>{
    const {missing,code}=state[server];
    return [server,missing===null?{ok:false,code}:{ok:!missing.length,missing:missing.length}];
   }))};
  },
  async repair(){return sdk.repairReplicas(client,await report(),auth);},
 };
}

export async function checkAssets({sdk,controller,film}) {
 const refs=resourceEntries(film).filter(entry=>entry.ref);
 if (!refs.length) throw new Error('该影片暂无 TapeRelay 资源');
 const identity=await controller.assert();
 const auth=sdk.sessionAuth(controller.session);
 const servers=[...new Set(identity.servers)], report=[];
 let complete=true;
 for (const {label,ref} of refs) {
  await controller.assert();
  if (identity.account!==ref.account) {
   report.push(label+'：需使用此资源所属电路的钱包核对');
   complete=false;
   continue;
  }
  const sourceFailures=new Map();
  const client=createRelayObjectClient(sdk,{
   signal:controller.abort?.signal,
   onReadError:(server,error)=>sourceFailures.set(server,error.code||error.message),
  });
  try {
   const store=await assetReplicas(sdk,{client,servers,auth,ref});
   const initial=await store.check();
   let current=initial, repairSummary='';
   if (servers.some(server=>!initial.servers[server]?.ok && Number.isInteger(initial.servers[server]?.missing))) {
    await controller.assert();
    const repaired=await store.repair();
    const changes=Object.entries(repaired).filter(([,state])=>state.repaired||state.failed?.length||state.code);
    if (changes.length) repairSummary='；补齐：'+changes.map(([server,state])=>{
     const failure=state.code||[...sourceFailures].map(([node,code])=>node+' 读取失败 '+code).join('，');
     return server+' 补 '+state.repaired+(state.failed?.length?'，失败 '+state.failed.length:'')+(failure?'（'+failure+'）':'');
    }).join('；');
    current=await store.check();
   }
   if (servers.some(server=>!current.servers[server]?.ok)) complete=false;
   report.push(label+'：对象 '+initial.objects+'；'+servers.map(server=>replicaState(server,current.servers[server])).join('；')+repairSummary);
  } catch(error) {
   complete=false;
   report.push(label+'：'+error.message);
  }
 }
 return {report:report.join(' | '),servers:complete?servers:null};
}
