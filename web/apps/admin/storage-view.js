import {icon} from './login-view.js';

const CONSOLE_URL='https://taperelay.com/console/';
const esc=value=>String(value??'').replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));
const number=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});

function size(bytes){
 const units=['B','KiB','MiB','GiB','TiB','PiB'];
 let index=0;
 while(bytes>=1024&&index<units.length-1){bytes/=1024;index++;}
 return `${number.format(bytes)} ${units[index]}`;
}

function byteCount(value){
 if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+$/.test(value)))return null;
 const result=Number(value);
 return Number.isSafeInteger(result)&&result>=0?result:null;
}

function usageRow(server,result,loading){
 const used=byteCount(result?.storedBytes),quota=byteCount(result?.quota?.storageBytes);
 const available=used!==null&&quota!==null;
 const percentage=available&&quota>0?Math.min(100,used/quota*100):null;
 const message=loading?'正在读取…':result?.error==='unreachable'?'暂时连不上节点':'用量暂不可用';
 return `<li class="storage-node"><strong>${esc(server)}</strong><div>${available?`
  <dl><div><dt>已使用</dt><dd>${size(used)}</dd></div><div><dt>总配额</dt><dd>${quota?size(quota):'不限'}</dd></div><div><dt>剩余</dt><dd>${quota?size(Math.max(0,quota-used)):'不限'}</dd></div></dl>
  ${percentage===null?'':`<progress aria-label="${esc(server)} 存储使用率" max="100" value="${percentage}"></progress>`}
  ${quota&&used>quota?`<p class="storage-over-quota">已超出配额 ${size(used-quota)}</p>`:''}`:`<p>${message}</p>`}</div></li>`;
}

export function syncUploadSelection(panel){
 const inputs=[...panel.querySelectorAll('input[name=upload-node]')];
 const selected=inputs.filter(input=>input.checked).map(input=>input.value);
 const dirty=inputs.some(input=>input.checked!==(input.dataset.saved==='true'));
 panel.querySelector('#storage-upload-count').textContent=`已选 ${selected.length} / ${inputs.length} 台`;
 panel.querySelector('[data-upload-selection-state]').textContent=!inputs.length?'当前电路没有配置存储节点。':!selected.length?'请至少选择一台节点。':dirty?'有未保存的更改':'当前设置已保存';
 panel.querySelector('[data-integrate=save-upload-nodes]').disabled=inputs[0]?.matches(':disabled')||!dirty||!selected.length;
 return selected;
}

function uploadNodeOption(server,selected,draft){
 const split=server.lastIndexOf(':');
 return `<label class="upload-node-option"><span class="upload-node-icon">${icon('storage')}</span>
  <span class="upload-node-address"><strong>${esc(server.slice(0,split))}</strong><small>端口 ${esc(server.slice(split+1))}</small></span>
  <input type="checkbox" name="upload-node" value="${esc(server)}" aria-label="${esc(server)}" data-saved="${selected.includes(server)}" ${draft.includes(server)?'checked':''}>
 </label>`;
}

export function storageView({identity,usage,selected=[],draft=selected,busy}){
 const servers=identity?.servers??[];
 const unavailable=busy||!identity||!servers.length;
 return `<header class="release-hero"><div><h1>存储节点</h1><p>查看当前电路在各 TapeRelay 节点的用量和配额。</p></div>${identity?`<div class="release-target"><span class="release-target-label">当前电路 <span>X Layer 主网</span></span><strong>${esc(identity.account)}</strong></div>`:''}</header>
 <section class="release-panel release-workflow storage-panel" aria-labelledby="storage-heading">
  <div class="release-panel-title"><div><h2 id="storage-heading">存储用量与配额</h2><p>配额含免费额度与已购套餐。每个节点独立计算。</p></div><div class="release-step-actions"><button type="button" class="button glass" data-integrate="refresh-storage" ${!identity||usage?.loading?'disabled':''}>刷新用量</button><a class="button primary" href="${CONSOLE_URL}" target="_blank" rel="noopener">打开 TapeRelay 控制台 ↗</a></div></div>
  ${!identity?'<p class="storage-note">连接钱包并选择电路后即可查看。</p>':!servers.length?'<p class="storage-note">当前电路没有配置存储节点。</p>':`<ul class="storage-nodes" aria-busy="${!!usage?.loading}">${servers.map(server=>usageRow(server,usage?.rows?.[server],usage?.loading??!usage)).join('')}</ul>`}
  ${usage?.error?'<p class="storage-note" role="status">暂时无法读取用量，请刷新重试。</p>':''}
 </section>
 ${identity? `
 <section class="release-panel release-workflow storage-panel upload-nodes-panel" aria-labelledby="upload-nodes-heading" data-upload-nodes-panel>
  <div class="release-panel-title">
   <div><h2 id="upload-nodes-heading">上传节点</h2><p>为新上传的视频、海报、字幕和 Logo 选择存储节点。</p></div>
   <output id="storage-upload-count" class="upload-node-count"></output>
  </div>
  <fieldset class="storage-picks" ${unavailable?'disabled':''}><legend class="sr-only">选择上传节点</legend>
   ${servers.map(server=>uploadNodeOption(server,selected,draft)).join('')}
  </fieldset>
  <p class="upload-node-hint">每台选中的节点各存一份，占用各自的配额。片库清单仍同步到所有配置节点。</p>
  <div class="storage-controls"><p data-upload-selection-state aria-live="polite"></p><button type="button" class="button primary" data-integrate="save-upload-nodes" disabled>保存上传设置</button></div>
  <p class="release-feedback" data-release-feedback="save-upload-nodes" role="status" hidden></p>
 </section>
`:''}`;
}
