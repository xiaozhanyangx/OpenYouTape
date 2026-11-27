import {validateRef} from './media.js';

export const DEFAULT_SITE_TITLE='YouTape';
export const DEFAULT_SITE_COLOR='#c94a24';
export const MAX_LOGO_BYTES=2*1024*1024;
export const siteSettingsKey=(circuit='')=>circuit?`oyt-site-v1:${circuit}`:'oyt-site-v1';

export function validateSiteSettings(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('站点设置格式无效');
 const {title='',accent='',logo}=value;
 if(typeof title!=='string'||title.length>60)throw new Error('站点标题最多 60 个字符');
 if(typeof accent!=='string'||accent&&!/^#[a-f0-9]{6}$/i.test(accent))throw new Error('请选择有效的主题色');
 const settings={};
 if(title.trim())settings.title=title.trim();
 if(logo){
  settings.logo=validateRef(logo);
  if(!settings.logo.manifest)throw new Error('站点 Logo 必须是公开图片');
 }
 if(accent)settings.accent=accent.toLowerCase();
 return settings;
}

export function readManagedSite(circuit){
 try{
  const raw=localStorage.getItem(siteSettingsKey(circuit));
  if(raw===null)return null;
  const {settings,dirty}=JSON.parse(raw);
  return {settings:validateSiteSettings(settings),dirty:dirty===true,raw};
 }catch{return null;}
}

export function writeManagedSite(circuit,settings,{dirty=false}={}){
 localStorage.setItem(siteSettingsKey(circuit),JSON.stringify({settings:validateSiteSettings(settings),dirty}));
}
