const keyPattern=/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const envelopePattern=/^[a-f0-9]{64}$/;

export function decodeFileKey(key){
 if(typeof key!=='string'||!keyPattern.test(key))throw new Error('文件密钥格式无效');
 return Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),char=>char.charCodeAt(0));
}

export const fileKeyStorage=envelope=>`oyt-encryption-file:${envelope}`;
export function localFileKey(ref){
 if(!ref?.envelope)return '';
 try{return localStorage.getItem(fileKeyStorage(ref.envelope))||'';}catch{return '';}
}

export function keysFromFragment(params){
 const keys=new Map();
 for(const entry of new URLSearchParams(params).getAll('k').slice(0,22)){
  const [envelope,key,extra]=entry.split('.');
  if(!extra&&entry.length===108&&envelopePattern.test(envelope)&&keyPattern.test(key))keys.set(envelope,key);
 }
 return keys;
}
