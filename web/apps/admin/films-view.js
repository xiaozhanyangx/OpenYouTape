import {icon} from './login-view.js';
import {posterMarker,posterSource} from '../../shared/relay-posters.js';
import {resourceEntries} from './resources.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const filmStatusLabels={published:'已上架',draft:'草稿',offline:'已下架'};
export const filmTypes=film=>film.types?.length?film.types:[film.type];

function filmPoster(film){
 return film.image||film.posterRelay
  ? `<img ${posterMarker(film)} src="${escape(posterSource(film))}" alt="" loading="lazy">`
  : `<span class="film-manager-poster-empty">${icon('video')}</span>`;
}

function filmCategories(film){
 const types=filmTypes(film);
 return `<div class="film-manager-genres" title="${escape(types.join(' / '))}">${types.slice(0,2).map(type=>`<span>${escape(type)}</span>`).join('')}${types.length>2?`<span>+${types.length-2}</span>`:''}</div>`;
}

export function resourceItem(film,{key,label,ref,url,demo},{details=false}={}){
 const source=ref?.envelope?'TapeRelay · 待转公开':ref?'TapeRelay':demo?'演示视频':'外部链接';
 return `<div class="resource-item">
  <div class="resource-item-info"><div><strong>${escape(label)}</strong>${url&&!ref?`<a href="${escape(url)}" target="_blank" rel="noopener">${source} ↗</a>`:`<span>${source}</span>`}</div>
   ${details&&ref?`<code>${escape(ref.envelope||ref.manifest)}</code>`:''}
  </div>
  <button type="button" class="resource-remove" data-remove-resource="${escape(key)}" data-resource-film="${film.id}" aria-label="移除${escape(label)}">移除</button>
 </div>`;
}

function assetIndicators(film,expanded){
 const ready=[['video','视频',Boolean(film.relay||film.video||film.demo||film.sources?.length)],['image','海报',Boolean(film.posterRelay||film.image)],['captions','字幕',Boolean(film.subtitles?.length)]];
 const hint=ready.map(([,label,exists])=>label+(exists?'已配置':'未配置')).join('，');
 return `<button type="button" class="film-manager-assets" data-film-resources="${film.id}" aria-controls="film-resources-${film.id}" aria-expanded="${expanded}" aria-label="${escape(film.title)}资源清单，${hint}" title="${hint}">${ready.map(([name,,exists])=>`<span class="${exists?'is-ready':''}">${icon(name)}</span>`).join('')}<small>资源清单</small></button>`;
}

function filmRow(film,expanded){
 const title=escape(film.title),date=new Date(film.updatedAt);
 const updated=Number.isNaN(date.valueOf())?'—':date.toLocaleDateString('zh-CN');
 const entries=resourceEntries(film);
 return `<tr role="row">
  <td class="film-manager-title-cell" role="cell"><div class="film-manager-film">${filmPoster(film)}<div class="film-manager-name"><div><a href="#films/edit/${film.id}" data-edit-film-link="${film.id}" title="影片编号 ${film.id}">${title}</a>${film.featured?'<span class="film-manager-featured">首页精选</span>':''}</div><p>${film.year} · ${film.length} 分钟${film.director?' · '+escape(film.director):''}</p></div></div></td>
  <td class="film-manager-type-cell" role="cell">${filmCategories(film)}</td>
  <td class="film-manager-asset-cell" role="cell">${assetIndicators(film,expanded)}</td>
  <td class="film-manager-status-cell" role="cell"><span class="film-manager-status is-${film.status}"><i aria-hidden="true"></i>${filmStatusLabels[film.status]}</span></td>
  <td class="film-manager-date-cell" role="cell" aria-label="最近修改 ${updated}">${updated}</td>
  <td class="film-manager-action-cell" role="cell"><div class="film-manager-actions">
   <button type="button" data-edit="${film.id}">编辑</button>
   <button type="button" data-toggle="${film.id}">${film.status==='published'?'下架':'上架'}</button>
   <button type="button" class="film-manager-delete" data-delete="${film.id}" aria-label="删除${title}" title="删除影片">${icon('trash')}</button>
  </div></td>
 </tr>
 <tr class="film-resource-row" id="film-resources-${film.id}" role="row" ${expanded?'':'hidden'}><td colspan="6">
  <section class="resource-directory-card" data-resource-card="${film.id}" aria-label="${title}资源清单">
   <header><p>${entries.length} 项资源</p><button type="button" class="button glass" data-manage-film-resources="${film.id}">管理资源</button></header>
   ${entries.length?`<div class="resource-list">${entries.map(entry=>resourceItem(film,entry,{details:true})).join('')}</div>`:'<p class="field-note">暂无影片资源</p>'}
  </section>
 </td></tr>`;
}

export function filmsView({films,items,categories,years,search,status,categoryFilter,yearFilter,openResources}){
 const counts={all:films.length,published:0,draft:0,offline:0};
 for(const film of films)counts[film.status]++;
 const filtered=Boolean(search||status!=='all'||categoryFilter||yearFilter);
 const tabs=Object.entries({all:'全部影片',...filmStatusLabels}).map(([value,label])=>`<button type="button" class="film-manager-tab" data-status="${value}" aria-pressed="${status===value}"><span>${label}</span><strong>${counts[value]}</strong></button>`).join('');
 return `<section class="film-manager" aria-labelledby="film-manager-heading">
  <header class="film-manager-masthead"><div><h1 id="film-manager-heading">影片管理</h1><p>编辑影片、管理资源，并将已上架影片同步给观众。</p></div><div class="film-manager-heading-actions">
   <a href="#films/bulk" class="button glass">批量新增</a>
   <button type="button" data-action="new" class="film-manager-primary">${icon('plus')} 新增影片</button>
  </div></header>
  <div class="release-workspace film-catalog-workspace" id="publication-workspace" data-area="catalog"></div>
  <div class="film-manager-panel">
   <div class="film-manager-tabs" role="group" aria-label="按上架状态筛选">${tabs}</div>
   <div class="film-manager-filters">
    <label class="film-manager-search">${icon('search')}<input id="admin-search" type="search" placeholder="搜索片名、导演或编号" aria-label="搜索影片" value="${escape(search)}"></label>
    <div class="film-manager-select"><label for="admin-category">分类</label><select id="admin-category"><option value="">全部分类</option>${categories.map(type=>`<option value="${escape(type)}" ${categoryFilter===type?'selected':''}>${escape(type)}</option>`).join('')}</select></div>
    <div class="film-manager-select"><label for="admin-year">年份</label><select id="admin-year"><option value="">全部年份</option>${years.map(year=>`<option value="${year}" ${yearFilter===String(year)?'selected':''}>${year} 年</option>`).join('')}</select></div>
    <button type="button" class="film-manager-reset" data-action="reset-filters" ${filtered?'':'disabled'}>清除筛选</button>
   </div>
   <div class="film-manager-results" role="status">共 <strong>${items.length}</strong> 部影片${filtered?`<span>片库共 ${films.length} 部</span>`:''}</div>
   <table class="film-manager-table" aria-label="影片列表" role="table">
    <thead role="rowgroup"><tr role="row"><th scope="col">影片</th><th scope="col">分类</th><th scope="col">资源</th><th scope="col">状态</th><th scope="col">最近修改</th><th scope="col">操作</th></tr></thead>
    <tbody role="rowgroup">${items.map(film=>filmRow(film,openResources.has(film.id))).join('')}</tbody>
   </table>
   ${items.length?'':`<div class="film-manager-empty">${icon(filtered?'search':'video')}<h2>暂无符合条件的影片</h2><p>${filtered?'可以清除筛选或换一个关键词。':'点击「新增影片」添加第一部作品。'}</p></div>`}
  </div>
 </section>`;
}
