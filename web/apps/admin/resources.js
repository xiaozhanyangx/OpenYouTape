import {createRelayObjectClient} from '../../shared/relay-read.js';

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function resourceSummary(films){return `<h3>已配置资源</h3>${films.map(f=>{const entries=[...(f.posterRelay?[['poster','海报']]:[]),...(f.relay||f.video?[['original','原始片源']]:[]),...(f.sources||[]).map(s=>['source:'+s.id,s.label]),...(f.subtitles||[]).map(s=>['subtitle:'+s.lang,s.label+'字幕'])];return `<div class="resource-row"><div><strong>${esc(f.title)}</strong>${entries.length?entries.map(([key,label])=>`<p>${esc(label)} <button class="text-link" data-integrate="remove-asset" data-film="${f.id}" data-key="${key}">移除引用</button></p>`).join(''):'<p class="muted">暂无上传资源</p>'}</div><button class="button glass" data-integrate="check-assets" data-film="${f.id}">检查并补齐副本</button></div>`;}).join('')}<p class="admin-note">移除仅修改本地片库，不删除节点上的文件，点击“更新片库”后观众端才会更新。检查会按当前登录电路的全部节点核对副本，缺失的从已存全的节点补传；不代表完整视频已试播。</p>`;}
export function removeAsset(film,key){if(key==='poster'){const {posterRelay,...rest}=film;return rest;}if(key==='original'){const {relay,...rest}=film;return {...rest,video:'',demo:false};}if(key.startsWith('source:'))return {...film,sources:(film.sources||[]).filter(s=>s.id!==key.slice(7))};if(key.startsWith('subtitle:'))return {...film,subtitles:(film.subtitles||[]).filter(s=>s.lang!==key.slice(9))};throw new Error('资源类型无效');}
export function withServers(film,servers){const patch=ref=>ref?{...ref,servers:[...servers]}:ref;return {...film,posterRelay:patch(film.posterRelay),relay:patch(film.relay),sources:(film.sources||[]).map(s=>({...s,relay:patch(s.relay)})),subtitles:(film.subtitles||[]).map(s=>({...s,relay:patch(s.relay)}))};}
function replicaState(server, state) {
 if (state?.ok) return server+' 齐全';
 if (Number.isInteger(state?.missing)) return server+' 缺 '+state.missing;
 return server+' 核对失败（'+(state?.code||'无结果')+'）';
}

export async function checkAssets({sdk,controller,film}) {
 const refs=[
  ['海报',film.posterRelay], ['原始片源',film.relay],
  ...(film.sources||[]).map(s=>[s.label,s.relay]),
  ...(film.subtitles||[]).map(s=>[s.label,s.relay]),
 ].filter(([,ref])=>ref);
 if (!refs.length) throw new Error('该影片暂无 TapeRelay 资源');
 const identity=await controller.assert();
 const auth=sdk.sessionAuth(controller.session);
 const servers=[...new Set(identity.servers)], report=[];
 let complete=true;
 for (const [label,ref] of refs) {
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
  const store=sdk.createTapeStore({account:ref.account,servers,auth,client});
  try {
   const initial=await store.check(ref.manifest);
   let current=initial, repairSummary='';
   if (servers.some(server=>!initial.servers[server]?.ok && Number.isInteger(initial.servers[server]?.missing))) {
    await controller.assert();
    const repaired=await store.repair(ref.manifest);
    const changes=Object.entries(repaired).filter(([,state])=>state.repaired||state.failed?.length||state.code);
    if (changes.length) repairSummary='；补齐：'+changes.map(([server,state])=>{
     const failure=state.code||[...sourceFailures].map(([node,code])=>node+' 读取失败 '+code).join('，');
     return server+' 补 '+state.repaired+(state.failed?.length?'，失败 '+state.failed.length:'')+(failure?'（'+failure+'）':'');
    }).join('；');
    current=await store.check(ref.manifest);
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
