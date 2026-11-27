export const MAX_SUBTITLE_BYTES=2*1024*1024;
export function subtitleText(text){
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(!text.trim()||text.includes('\0'))throw new Error('字幕文件为空或编码不正确，请使用 UTF-8');
 if(/^WEBVTT(?:[ \t]|\n|$)/.test(text))return text;
 const converted=text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g,'$1.$2');
 if(!/\d{2}:\d{2}:\d{2}\.\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}\.\d{3}/.test(converted))throw new Error('字幕格式无效，请选择 WebVTT 或 SRT 文件');
 return 'WEBVTT\n\n'+converted;
}
export function sourcesOf(film){const items=[];if(film.relay||film.video||film.demo)items.push({id:'original',label:'原始片源',relay:film.relay,video:film.video,demo:film.demo});return [...items,...(film.sources||[])];}
export function encryptedRefs(film){
 const refs=[film.relay,film.posterRelay,...(film.sources||[]).map(source=>source.relay),...(film.subtitles||[]).map(subtitle=>subtitle.relay)];
 return [...new Map(refs.filter(ref=>ref?.envelope).map(ref=>[ref.envelope,ref])).values()];
}
export async function verifiedFile(ref,maxBytes){
 if(ref.envelope)throw new Error('资源等待发布公开版本');
 const sdk=await import('./sdk.bundle.js');
 const client=sdk.createStoreClient({mirrors:'auto'});
 const manifest=sdk.parseManifest(new TextDecoder().decode(await sdk.readObject(client,ref.servers,ref.manifest,{maxBytes:16384})));
 if(!Number.isSafeInteger(manifest.size)||manifest.size<1||manifest.size>maxBytes)throw new Error('文件大小不符合限制');
 const bytes=await sdk.readFile(client,ref.servers,manifest);
 if(bytes.length!==manifest.size)throw new Error('文件长度不符');
 return bytes;
}
export function validateRef(r){
 const hashed=r?.envelope!==undefined?'envelope':'manifest';
 if(!r||!/^[a-f0-9]{64}$/.test(r[hashed])||(hashed==='envelope'&&r.manifest!==undefined)||!/^\d+\.2\.\d+\.tape$/.test(r.account)||!Array.isArray(r.servers)||r.servers.length<1||r.servers.length>8||r.servers.some(s=>!/^([a-z0-9-]+\.)+[a-z0-9-]+:(443|4246)$/.test(s)))throw new Error('TapeRelay 文件引用无效');
 return {[hashed]:r[hashed],account:r.account,servers:[...r.servers]};
}
export function httpsUrl(value){if(!value)return '';const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||value.length>2000)throw new Error('资源仅支持无凭据的 HTTPS 地址');return value;}
