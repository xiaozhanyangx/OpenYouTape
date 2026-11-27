import {decodeFileKey,keysFromFragment} from '../../shared/file-keys.js';
import {encryptedRefs} from '../../shared/media.js';

const deviceStorage=account=>`oyt-encryption-device:${account}`;

export function deviceKeyPair(sdk,account){
 const saved=localStorage.getItem(deviceStorage(account));
 if(saved){const secretKey=decodeFileKey(saved);return {secretKey,publicKey:sdk.publicKeyOf(secretKey)};}
 return null;
}

export function filmKeysFromLink(film,value){
 const text=value.trim();
 if(!text||text.length>8192)throw new Error('请粘贴完整的私密链接');
 let fragment=text;
 if(!text.startsWith('#/')){
  try{
   const url=new URL(text);
   if(!['tape:','https:','http:','web+tape:'].includes(url.protocol))throw new Error();
   fragment=url.hash;
  }catch{throw new Error('请粘贴完整的私密链接');}
 }
 const split=fragment.indexOf('?');
 const route=split===-1?fragment:fragment.slice(0,split);
 if(route!==`#/watch/${film.id}`&&route!==`#/film/${film.id}`)throw new Error('这条私密链接与当前影片不匹配');
 const keys=keysFromFragment(split===-1?'':fragment.slice(split+1));
 const matched=encryptedRefs(film).filter(ref=>keys.has(ref.envelope)).map(ref=>({ref,key:keys.get(ref.envelope)}));
 if(!matched.length)throw new Error('链接里没有当前资源的密钥。请使用为这版影片生成的链接。');
 return matched;
}
