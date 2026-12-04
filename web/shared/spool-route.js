// Optional upload route through a Spool gateway (https://github.com/miracle352/spool).
//
// Spool speaks the S3 API and stores every object as a TapeRelay public file on the circuit it runs on, with the
// manifest object uploaded too (the same format TapeStore.upload writes). So a film uploaded here gets the usual
// {manifest, account, servers} reference and plays exactly like one uploaded through the SDK.
// The gateway's keys stay in this browser (localStorage); they never go into the catalog or the published site.
// The bucket must be public (created with x-amz-acl: public-read), otherwise Spool encrypts the objects and viewers
// cannot read them.

const STORE_KEY='oyt-spool-route';
const PART=8*1024*1024;
const enc=new TextEncoder();
const hex=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
const sha256=async data=>hex(await crypto.subtle.digest('SHA-256',typeof data==='string'?enc.encode(data):data));
async function hmac(key,msg){
 const k=await crypto.subtle.importKey('raw',typeof key==='string'?enc.encode(key):key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return crypto.subtle.sign('HMAC',k,enc.encode(msg));
}
const awsEnc=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const pathOf=(bucket,key)=>'/'+[bucket,...(key?key.split('/'):[])].map(awsEnc).join('/');
const queryOf=q=>Object.keys(q).sort().map(k=>`${awsEnc(k)}=${awsEnc(String(q[k]))}`).join('&');

export function readSpoolRoute(){
 try{
  const saved=JSON.parse(localStorage.getItem(STORE_KEY)||'null');
  return saved&&typeof saved==='object'?saved:null;
 }catch{return null;}
}

export function saveSpoolRoute(route){
 const clean=normalizeRoute(route);
 localStorage.setItem(STORE_KEY,JSON.stringify(clean));
 return clean;
}

export function clearSpoolRoute(){try{localStorage.removeItem(STORE_KEY);}catch{}}

export function normalizeRoute({endpoint,accessKey,secretKey,bucket,enabled}={}){
 let url;
 try{url=new URL(String(endpoint||'').trim());}catch{throw new Error('Spool 网关地址无效，例如 https://spoolhq.xyz');}
 if(url.protocol!=='https:'&&!/^(localhost|127\.0\.0\.1)$/.test(url.hostname))throw new Error('Spool 网关需要 https 地址');
 const ak=String(accessKey||'').trim(),sk=String(secretKey||'').trim(),b=String(bucket||'').trim();
 if(!ak||!sk)throw new Error('请填写 Spool 的 Access key 和 Secret key');
 if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b))throw new Error('桶名无效（小写字母、数字、点和连字符）');
 return {endpoint:url.origin,accessKey:ak,secretKey:sk,bucket:b,enabled:!!enabled};
}

/** fetch with an S3 SigV4 signature (UNSIGNED-PAYLOAD), the same way any S3 tool talks to Spool. */
async function s3(route,method,rawPath,{query={},body,headers={},signal}={}){
 const url=new URL(route.endpoint);
 const amz=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const date=amz.slice(0,8),region='us-east-1';
 const scope=`${date}/${region}/s3/aws4_request`;
 const all={host:url.host,'x-amz-content-sha256':'UNSIGNED-PAYLOAD','x-amz-date':amz,...headers};
 const names=Object.keys(all).map(h=>h.toLowerCase()).sort();
 const lower=Object.fromEntries(Object.entries(all).map(([k,v])=>[k.toLowerCase(),String(v).trim()]));
 const qs=queryOf(query);
 const canonical=[method,rawPath,qs,names.map(n=>`${n}:${lower[n]}\n`).join(''),names.join(';'),'UNSIGNED-PAYLOAD'].join('\n');
 const toSign=['AWS4-HMAC-SHA256',amz,scope,await sha256(canonical)].join('\n');
 let key=await hmac('AWS4'+route.secretKey,date);
 for(const part of [region,'s3','aws4_request'])key=await hmac(key,part);
 const signature=hex(await hmac(key,toSign));
 const sent={...all};delete sent.host;
 sent.authorization=`AWS4-HMAC-SHA256 Credential=${route.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
 const response=await fetch(`${route.endpoint}${rawPath}${qs?'?'+qs:''}`,{method,headers:sent,body,signal});
 if(!response.ok){
  const text=await response.text().catch(()=>'');
  const message=/<Message>([\s\S]*?)<\/Message>/.exec(text)?.[1]||(/"error":"([^"]+)"/.exec(text)?.[1])||`${response.status}`;
  throw Object.assign(new Error('Spool：'+message),{status:response.status});
 }
 return response;
}

/** Create a bucket (public: readable by viewers, stored unencrypted). Handy for setup and tests. */
export async function createBucket(route,{public:isPublic=false,signal}={}){
 route=normalizeRoute(route);
 await s3(route,'PUT',pathOf(route.bucket,''),{headers:isPublic?{'x-amz-acl':'public-read'}:{},signal});
}

/** Where this gateway stores files: its circuit and servers (public, no keys needed). */
async function gatewayInfo(route,signal){
 const response=await fetch(`${route.endpoint}/_spool/public`,{signal});
 if(!response.ok)throw new Error('无法读取 Spool 网关信息');
 const info=await response.json();
 if(info.kind!=='taperelay')throw new Error('这个 Spool 网关没有连到 TapeRelay（可能是本地测试模式）');
 return {account:info.account,servers:info.servers};
}

/** Check the gateway, the keys and that the bucket is public. */
export async function checkSpoolRoute(route,{signal}={}){
 route=normalizeRoute(route);
 const {account,servers}=await gatewayInfo(route,signal);
 const probe=`openyoutape/.check-${Date.now()}`;
 await s3(route,'PUT',pathOf(route.bucket,probe),{body:new Uint8Array([1]),signal});
 const info=await (await s3(route,'GET','/_spool/object',{query:{bucket:route.bucket,key:probe},signal})).json();
 await s3(route,'DELETE',pathOf(route.bucket,probe),{signal}).catch(()=>{});
 if(info.sealed)throw new Error(`桶 ${route.bucket} 是加密的私有桶，观众无法读取。请新建公开桶（x-amz-acl: public-read）`);
 return {account,servers};
}

async function uploadObject(route,key,file,contentType,{signal,onProgress}){
 const path=pathOf(route.bucket,key);
 if(file.size<=PART){
  await s3(route,'PUT',path,{body:file,headers:{'content-type':contentType},signal});
  onProgress?.({done:1,total:1});
  return;
 }
 const xml=await (await s3(route,'POST',path,{query:{uploads:''},headers:{'content-type':contentType},signal})).text();
 const uploadId=/<UploadId>([^<]+)<\/UploadId>/.exec(xml)?.[1];
 if(!uploadId)throw new Error('Spool 没有返回分段上传编号');
 const total=Math.ceil(file.size/PART),etags=[];
 try{
  for(let n=1;n<=total;n++){
   const part=file.slice((n-1)*PART,Math.min(file.size,n*PART));
   const response=await s3(route,'PUT',path,{query:{partNumber:n,uploadId},body:part,signal});
   etags.push(response.headers.get('etag'));
   onProgress?.({done:n,total});
  }
  const body=`<CompleteMultipartUpload>${etags.map((etag,i)=>`<Part><PartNumber>${i+1}</PartNumber><ETag>${etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
  // S3 may answer 200 at once and keep the connection open while it assembles the parts, so read the whole body:
  // an error can still arrive inside it.
  const done=await (await s3(route,'POST',path,{query:{uploadId},body,headers:{'content-type':'application/xml'},signal})).text();
  if(/<Error>/.test(done))throw new Error('Spool：'+(/<Message>([\s\S]*?)<\/Message>/.exec(done)?.[1]||'分段合并失败'));
 }catch(error){
  await s3(route,'DELETE',path,{query:{uploadId}}).catch(()=>{});
  throw error;
 }
}

/**
 * Upload one prepared asset through Spool. Returns what uploadAsset returns: {ref:{manifest,account,servers}, checks}.
 * `onProgress` gets {server:'spool', done, total} so the existing progress UI keeps working.
 */
export async function spoolUploadAsset({route,file,kind,contentType,signal,onProgress,onChecking}){
 route=normalizeRoute(route);
 const {account,servers}=await gatewayInfo(route,signal);
 const month=new Date().toISOString().slice(0,7);
 const safe=file.name.replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'').slice(-80)||kind;
 const key=`openyoutape/${kind}/${month}/${crypto.randomUUID().slice(0,8)}-${safe}`;
 await uploadObject(route,key,file,contentType,{signal,onProgress:p=>onProgress?.({server:'spool',...p})});
 signal?.throwIfAborted();
 onChecking?.();
 const info=await (await s3(route,'GET','/_spool/object',{query:{bucket:route.bucket,key,health:'1'},signal})).json();
 if(info.sealed)throw new Error(`桶 ${route.bucket} 会加密文件，观众无法读取。请改用公开桶`);
 if(!/^[a-f0-9]{64}$/.test(info.ref||''))throw new Error('Spool 没有返回 TapeRelay 清单');
 const checks={objects:info.health?.objects??info.storedObjects,servers:Object.fromEntries(servers.map(server=>{
  const s=info.health?.servers?.[server];
  return [server,{ok:s?!!s.ok:true,missing:s?.missing??0}];
 }))};
 return {ref:{manifest:info.ref,account,servers},checks,spool:{bucket:route.bucket,key}};
}
