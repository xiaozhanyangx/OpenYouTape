const resources=[
 {kind:'video',label:'视频',accept:'.mp4,.webm,video/mp4,video/webm'},
 {kind:'poster',label:'海报',accept:'.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'},
 {kind:'subtitle',label:'字幕',accept:'.srt,.vtt,text/vtt'},
];

export function createBulkEditor({getSession,canStart,getFilmCount,upload,saveFilm,confirmPublish,publish,readDuration,onStateChange}){
 const element=document.createElement('section');
 element.className='editor-page bulk-editor';
 element.setAttribute('aria-labelledby','bulk-heading');
 element.innerHTML=`
  <header class="editor-page-heading"><div><a class="editor-back" href="#films">← 返回列表</a><h1 id="bulk-heading" tabindex="-1">批量新增影片</h1><p class="muted">每行一部影片。填写片名并选择视频，海报和字幕可选。</p></div><a class="button glass" href="#films/new">切换到单部新增</a></header>
  <form class="bulk-form">
   <div class="bulk-table-wrap"><table class="bulk-table">
    <thead><tr><th scope="col">片名</th><th scope="col">视频</th><th scope="col">海报</th><th scope="col">字幕</th><th scope="col">任务状态</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead>
    <tbody></tbody>
   </table></div>
   <div class="bulk-row-actions"><button type="button" class="button glass" data-bulk-add>＋ 添加一行</button></div>
   <div class="bulk-footer"><div><p class="bulk-summary" role="status"></p><p class="field-note">上传完成后，可选择把成功的影片同步到公开片库。请保持此标签页打开。</p></div>
    <button type="submit" class="button primary">批量上传</button>
   </div>
  </form>`;
 const form=element.querySelector('form'),body=form.querySelector('tbody');
 const summary=form.querySelector('.bulk-summary'),submit=form.querySelector('[type=submit]');
 const rows=[];
 let count=0,running=false,needsPublish=false;

 function addRow(){
  const number=++count,node=document.createElement('tr');
  node.innerHTML=`
   <td data-column="片名"><input type="text" maxlength="150" aria-label="第 ${number} 行片名" placeholder="输入片名"></td>
   ${resources.map(({kind,label,accept})=>`<td data-column="${label}"><input type="file" data-file="${kind}" aria-label="第 ${number} 行${label}" accept="${accept}">
    ${kind==='subtitle'?'<select aria-label="字幕语言"><option value="zh-CN">简体中文</option><option value="zh-TW">繁體中文</option><option value="en">English</option><option value="ja">日本語</option></select>':''}</td>`).join('')}
   <td data-column="任务状态"><p class="bulk-row-status">待填写</p><progress aria-label="第 ${number} 行上传进度" hidden></progress></td>
   <td><button type="button" class="bulk-remove" aria-label="移除第 ${number} 行">移除</button></td>`;
  const row={number,node,title:node.querySelector('[type=text]'),language:node.querySelector('select'),status:node.querySelector('.bulk-row-status'),
   progress:node.querySelector('progress'),uploaded:new Map()};
  node.querySelector('.bulk-remove').addEventListener('click',()=>{
   rows.splice(rows.indexOf(row),1);node.remove();
   if(!rows.length)addRow();
  });
  rows.push(row);body.append(node);
  return row;
 }

 function filesOf(row){
  return resources.flatMap(resource=>{
   const file=row.node.querySelector('[data-file='+resource.kind+']').files[0];
   return file?[{...resource,file}]:[];
  });
 }
 function status(row,message,tone=''){
  row.status.textContent=message;
  row.status.dataset.tone=tone;
 }
 function lockControls(){
  form.querySelector('[data-bulk-add]').disabled=running;
  submit.disabled=running;
  submit.textContent=running?'正在处理…':needsPublish?'继续上传并更新片库':'批量上传';
  for(const row of rows){
   for(const field of row.node.querySelectorAll('input,select'))field.disabled=running||!!row.done;
   row.node.querySelector('.bulk-remove').disabled=running;
  }
 }
 form.querySelector('[data-bulk-add]').addEventListener('click',()=>addRow().title.focus());
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(running)return;
  const session=getSession();
  if(!session||session.aborted){summary.textContent='请先连接钱包并打开要发布的片库。';return;}
  if(!canStart()){summary.textContent='还有影片资源正在上传，请等当前队列完成。';return;}
  const jobs=rows.filter(row=>!row.done).map(row=>({row,title:row.title.value.trim(),files:filesOf(row)}))
   .filter(job=>job.title||job.files.length);
  if(!jobs.length&&!needsPublish){summary.textContent='请先填写片名并选择视频。';return;}
  const invalid=jobs.find(job=>!job.title||!job.files.some(file=>file.kind==='video'));
  if(invalid){
   status(invalid.row,'请填写片名并选择视频。','error');
   summary.textContent=`第 ${invalid.row.number} 行缺少必填内容。`;
   (invalid.title?invalid.row.node.querySelector('[data-file=video]'):invalid.row.title).focus();
   return;
  }
  if(getFilmCount()+jobs.length>500){summary.textContent='当前批次会超出片库 500 部影片的上限。';return;}
  running=true;
  lockControls();
  onStateChange();
  let succeeded=0,failed=0;
  for(const {row} of jobs)status(row,'排队中');
  try{
   for(const {row,title,files} of jobs){
    session.throwIfAborted();
    summary.textContent=`已处理 ${succeeded+failed} / ${jobs.length} 部影片`;
    try{
     const film={id:'film-'+crypto.randomUUID(),title,types:['短片'],year:new Date().getFullYear(),length:20,status:'published'};
     const partialNodes=new Set();
     let durationMissing=false;
     for(const {kind,label,file} of files){
      let entry=row.uploaded.get(kind);
      if(entry?.file!==file){
       status(row,`正在准备上传${label}…`);
       row.progress.hidden=false;
       row.progress.removeAttribute('value');
       const duration=kind==='video'?await readDuration(file,session):null;
       let nodeLimit=2;
       const result=await upload({kind,file,signal:session,onProgress:({done,total})=>{
        if(total>0){row.progress.max=total;row.progress.value=done;}
        status(row,`${nodeLimit===1?'轮流上传':'正在上传'}${label} · ${done} / ${total}`);
       },onModeChange:limit=>{
        nodeLimit=limit;
        status(row,limit===1?'双节点上传较慢，已切换为轮流上传。':'上传恢复稳定，正在尝试双节点并发。');
       },onChecking:()=>status(row,`正在核对${label}副本…`)});
       entry={...result,file,duration};
       row.uploaded.set(kind,entry);
      }
      for(const [server,state] of Object.entries(entry.checks.servers??{}))if(!state?.ok)partialNodes.add(server);
      if(kind==='video'){film.relay=entry.ref;film.length=entry.duration??film.length;durationMissing=entry.duration==null;}
      if(kind==='poster')film.posterRelay=entry.ref;
      if(kind==='subtitle')film.subtitles=[{lang:row.language.value,label:row.language.selectedOptions[0].textContent,relay:entry.ref}];
     }
     session.throwIfAborted();
     if(!saveFilm(film,session))throw new Error('本地保存失败，请重试。');
     row.done=true;
     needsPublish=true;
     succeeded++;
     const notes=[durationMissing?'请核对影片时长':'',partialNodes.size?'部分节点副本待补':''].filter(Boolean);
     row.savedMessage='已上架'+(notes.length?' · '+notes.join(' · '):'');
     status(row,'已保存到本地片库','success');
     row.uploaded.clear();
     for(const input of row.node.querySelectorAll('[type=file]'))input.value='';
    }catch(error){
     if(session.aborted)throw error;
     failed++;
     status(row,error.message||'上传失败，可重试。','error');
    }finally{row.progress.hidden=true;}
   }
   if(needsPublish){
    const added=succeeded?'本次新增 '+succeeded+' 部。':'';
    const errors=failed?' '+failed+' 行失败，可修正后重试。':'';
    const message=succeeded?added+errors+'更新后，观众可以看到已上架的影片。':'已上传的影片可同步到公开片库。';
    const accepted=await confirmPublish(message);
    session.throwIfAborted();
    if(!accepted){
     needsPublish=false;
     summary.textContent=added+errors+'可稍后在影片管理更新片库。';
     return;
    }
    const outcome=await publish(session,(_tone,message)=>{summary.textContent=message;});
    needsPublish=!outcome.complete;
    if(!outcome.complete){summary.textContent=outcome.message+' 可重试更新片库。';return;}
    for(const row of rows)if(row.done)status(row,row.savedMessage,'success');
    summary.textContent='片库已更新。'+added+errors;
   }else if(failed)summary.textContent=`${failed} 行失败，可修正后重试。`;
  }catch(error){
   const message=session.aborted?'钱包会话已结束，队列已停止。':error.message||'更新片库失败。';
   for(const {row} of jobs)if(!row.done&&row.status.dataset.tone!=='error')status(row,'任务中断，可重试。','error');
   summary.textContent=message+(needsPublish?' 已保存的影片可重试更新片库。':'');
  }finally{
   running=false;
   lockControls();
   onStateChange();
  }
 });
 addRow();
 return {element,get running(){return running;}};
}
