import {validateRef,httpsUrl} from './media.js';
import {readManagedSite,validateSiteSettings} from './site-settings.js';
const photo = (id, w=1000) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=85`;
export const defaults = [
 {id:'mountains',title:'山野之间',en:'BETWEEN THE MOUNTAINS',type:'纪录片',year:2025,length:48,director:'林远',image:photo('photo-1464822759023-fed622ff2c3b',2000),tag:'自然与人',color:'#839582',desc:'走过山脊，穿过云雾，在辽阔的山野里，寻找生活原本的节奏。跟随一位山间守望者，听见风、土地，以及那些不曾被讲述的故事。'},
 {id:'sea',title:'向海而生',en:'WHERE THE SEA BEGINS',type:'纪录片',year:2025,length:36,director:'陈沐',image:photo('photo-1475924156734-496f6cac6ec1'),tag:'海洋日记',color:'#698e91',desc:'潮汐来来往往，小镇上的人依旧与海为伴。一段关于归乡、等待和重新出发的海岸日记。'},
 {id:'city',title:'城市未眠',en:'AFTER THE LAST TRAIN',type:'短片',year:2024,length:22,director:'周祈',image:photo('photo-1519608487953-e999c86e7455'),tag:'城市切片',color:'#b98380',desc:'末班车驶离站台，城市的另一面才刚刚醒来。三个陌生人的夜晚，在路灯下短暂交汇。'},
 {id:'forest',title:'森林来信',en:'LETTERS FROM THE FOREST',type:'自然',year:2025,length:54,director:'许知',image:photo('photo-1448375240586-882707db888b'),tag:'万物有声',color:'#97a875',desc:'把脚步放轻一些，森林正在说话。沿着一条古老的小径，走进树木、溪流与四季的秘密。'},
 {id:'road',title:'一路向远',en:'THE ROAD UNFOLDS',type:'旅行',year:2024,length:41,director:'江野',image:photo('photo-1469474968028-56623f02e42e'),tag:'在路上',color:'#bda87b',desc:'没有预设的终点，只有不断延伸的地平线。一次慢下来的旅行，一场与自己的重逢。'},
 {id:'snow',title:'雪落之前',en:'BEFORE THE FIRST SNOW',type:'短片',year:2025,length:18,director:'苏白',image:photo('photo-1418985991508-e47386d96a71'),tag:'季节诗篇',color:'#a7b5c2',desc:'冬天来临前，女孩回到久别的故乡。在最后一片落叶飘下时，她决定完成一封没有寄出的信。'},
 {id:'desert',title:'风的形状',en:'THE SHAPE OF WIND',type:'独立电影',year:2024,length:86,director:'顾川',image:photo('photo-1509316785289-025f5b846b35'),tag:'旷野之声',color:'#cb9a62',desc:'风从沙丘经过，也从人的记忆中经过。一位录音师独自踏上旅途，收集逐渐消失的声音。'},
 {id:'light',title:'微光之处',en:'A LITTLE LIGHT',type:'独立电影',year:2025,length:72,director:'沈青',image:photo('photo-1470071459604-3b5ec3a7fe05'),tag:'平凡生活',color:'#8f9f8b',desc:'在平凡的日子里，有人默默守护着一束光。一部关于善意、陪伴与微小勇气的温柔电影。'}
];

export const KEY='oyt-catalog-v1';
export const sampleVideo='https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
export const types=['纪录片','短片','自然','旅行','独立电影'];
export function selectFeaturedFilms(films){
 const featured=films.filter(film=>film.featured);
 return featured.length?featured:films.slice(0,1);
}
let publicFilms=[],publicSite={};
let publicContent,publicCatalogStatus='ready';
export function setPublicCatalogStatus(status){publicCatalogStatus=status;}
export function getPublicCatalogStatus(){return publicCatalogStatus;}
export function setPublicCatalog(data){
 if(data?.version!==1)throw new Error('公开片库格式无效');
 const catalog=publicCatalog(data.films,data.site),content=JSON.stringify(catalog);
 if(content===publicContent)return false;
 publicFilms=catalog.films;
 publicSite=catalog.site??{};
 publicContent=content;
 return true;
}
export function readSiteSettings(circuit=''){return globalThis.__OYT_PUBLIC__?publicSite:readManagedSite(circuit)?.settings??{};}
export function publicCatalog(films,site){return {version:1,films:validateCatalog(films).filter(f=>f.status==='published').map(({updatedAt,...f})=>f),...(site===undefined?{}:{site:validateSiteSettings(site)})};}
export function validateCatalog(input){
 if(!Array.isArray(input)||input.length>500)throw new Error('片库必须是最多 500 部影片的数组');
 const ids=new Set();
 return input.map(f=>{
  if(!f||typeof f!=='object'||!/^[-a-z0-9]{1,64}$/.test(f.id)||ids.has(f.id))throw new Error('影片编号必须唯一，且只含小写字母、数字及连字符');
  ids.add(f.id);
  const out={id:f.id};
  for(const key of ['title','en','director','tag','desc']){out[key]=String(f[key]??'').trim();if(out[key].length>(key==='desc'?3000:150))throw new Error('影片文本过长');}
  const list=[];for(const item of Array.isArray(f.types)?f.types:[f.type]){const name=String(item??'').trim();if(name&&!list.includes(name))list.push(name);}
  if(!list.length)throw new Error('请至少填写一个分类');
  if(list.length>8)throw new Error('每部影片最多 8 个分类');
  if(list.some(name=>name.length>150))throw new Error('影片文本过长');
  out.types=list;out.type=list[0];                                      // type 保留首个分类，兼容旧数据与公开接口
  if(!out.title)throw new Error('请填写片名');
  out.year=Number(f.year);out.length=Number(f.length);
  if(!Number.isInteger(out.year)||out.year<1888||out.year>2100||!Number.isFinite(out.length)||out.length<=0||out.length>2000)throw new Error('请检查年份与时长');
  for(const key of ['image','video']){const value=String(f[key]??'').trim();if(value.length>2000)throw new Error('资源链接过长');if(value){let u;try{u=new URL(value);}catch{throw new Error('请填写完整 HTTPS 资源链接');}if(u.protocol!=='https:'||u.username||u.password)throw new Error('资源仅支持无凭据的 HTTPS 地址');}out[key]=value;}
  out.color=/^#[a-f0-9]{6}$/i.test(f.color||'')?f.color:'#839582';
  for(const key of ['relay','posterRelay'])if(f[key])out[key]=validateRef(f[key]);
  if(f.sources!==undefined){if(!Array.isArray(f.sources)||f.sources.length>8)throw new Error('每部影片最多配置 8 个清晰度');const sourceIds=new Set();out.sources=f.sources.map(source=>{if(!source||!/^[-a-z0-9]{1,24}$/.test(source.id)||source.id==='original'||sourceIds.has(source.id))throw new Error('清晰度编号无效或重复');sourceIds.add(source.id);const label=String(source.label||'').trim();if(!label||label.length>40)throw new Error('清晰度名称须为 1～40 字');const video=httpsUrl(String(source.video||''));if(!source.relay&&!video)throw new Error('清晰度缺少视频引用');return {id:source.id,label,...(source.relay?{relay:validateRef(source.relay)}:{video})};});}
  if(f.subtitles!==undefined){if(!Array.isArray(f.subtitles)||f.subtitles.length>12)throw new Error('每部影片最多配置 12 种字幕');const languages=new Set();out.subtitles=f.subtitles.map(sub=>{if(!sub||!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(sub.lang)||languages.has(sub.lang))throw new Error('字幕语言无效或重复');languages.add(sub.lang);const label=String(sub.label||'').trim();if(!label||label.length>40)throw new Error('字幕名称须为 1～40 字');return {lang:sub.lang,label,relay:validateRef(sub.relay)};});}
  out.status=['published','draft','offline'].includes(f.status)?f.status:'published';out.demo=f.demo===true;out.featured=f.featured===true;out.updatedAt=typeof f.updatedAt==='string'?f.updatedAt:new Date().toISOString();
  return out;
 });
}
export function catalogKey(circuit=''){return circuit?`${KEY}:${circuit}`:KEY;}
export function readStoredCatalog(circuit=''){
 try{
  const raw=localStorage.getItem(catalogKey(circuit));
  return raw===null?null:validateCatalog(JSON.parse(raw));
 }catch{return null;}
}
export function readCatalog(circuit=''){
 if(globalThis.__OYT_PUBLIC__)return publicFilms;
 return readStoredCatalog(circuit)??(circuit?[]:validateCatalog(defaults.map((film,index)=>({...film,status:'published',featured:index===0,demo:true}))));
}
export function writeCatalog(films,circuit=''){
 const checked=validateCatalog(films);
 localStorage.setItem(catalogKey(circuit),JSON.stringify(checked));
 return checked;
}
