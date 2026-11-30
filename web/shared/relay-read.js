import {decodeFileKey} from './file-keys.js';
import {readStartupCache,writeStartupCache} from './relay-startup-cache.js';
import {startupPreference} from './relay-startup-preference.js';

const officialNode = /^relay[1-5]\.taperelay\.com:(443|4246)$/;
const alternatePort=endpoint=>officialNode.test(endpoint)
 ? endpoint.replace(/:(443|4246)$/,(_,port)=>port==='443'?':4246':':443')
 : endpoint;
const retryableRead = new Set(['unreachable', 'http-0', 'http-502', 'http-503', 'http-504']);
export const canRetryRelayRead = error => retryableRead.has(error?.code);
const OBJECT_READ_TIMEOUT_MS = 180000;
const IDLE_TIMEOUT_MS = 15000;
const CACHED_OBJECTS = 8;
const PERSISTED_STARTUP_OBJECTS = 6;
const READ_BATCH_SIZE = 3;
const STARTUP_REPLICA_DELAY_MS = 650;
const objectPath = /\/v1\/objects\/[a-f0-9]{64}$/;

// Large blocks can take longer than the initial connection. Advance the idle
// deadline as bytes arrive, while the SDK still enforces an overall deadline.
export function relayObjectFetch(fetchImpl, {signal, idleMs = IDLE_TIMEOUT_MS, onProgress} = {}) {
 return async (url, options) => {
  const upstream = [signal, options?.signal].filter(Boolean);
  const requestSignal = upstream.length ? AbortSignal.any(upstream) : undefined;
  const isObjectRead = options?.method === 'GET' && objectPath.test(new URL(url).pathname);
  if (!isObjectRead) return fetchImpl(url, {...options, signal: requestSignal});
  const idle = new AbortController();
  let timer;
  const stop = () => clearTimeout(timer);
  const advance = () => {
   stop();
   timer = setTimeout(() => idle.abort(new Error('TapeRelay 数据读取停滞')), idleMs);
  };
  advance();
  try {
   const response = await fetchImpl(url, {...options, signal:AbortSignal.any([...upstream,idle.signal])});
   if (!response.ok || !response.body) { stop(); return response; }
   const reader = response.body.getReader();
   const size = Number(response.headers.get('content-length'));
   let received = 0;
   advance();
   const body = new ReadableStream({
    async pull(stream) {
     try {
      const {done,value} = await reader.read();
      if (done) { stop(); stream.close(); return; }
      advance();
      received += value.byteLength;
      if (size >= 256 * 1024 || (!size && received >= 64 * 1024)) onProgress?.({received,size});
      stream.enqueue(value);
     } catch (error) { stop(); stream.error(error); }
    },
    cancel(reason) { stop(); return reader.cancel(reason); },
   });
   return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
  } catch (error) { stop(); throw error; }
 };
}

// Official relay aliases serve the same objects. Keep the original node name for
// replica accounting and signed writes, and switch ports only for public reads.
export function createRelayObjectClient(sdk, {signal, onRead, onReadError, onProgress, mirrors='auto', preferredPorts=new Map()} = {}) {
 const fetchImpl = (...args) => globalThis.fetch(...args);
 const fetchWithProgress = relayObjectFetch(fetchImpl,{signal,onProgress});
 const client = sdk.createStoreClient({mirrors,fetch:fetchWithProgress});
 if (typeof client.getObject !== 'function') return client;
 const objectClient = sdk.createStoreClient({mirrors,timeoutMs:OBJECT_READ_TIMEOUT_MS,fetch:fetchWithProgress});
 return {...client, async getObject(server, hash, options) {
  signal?.throwIfAborted();
  const primary = preferredPorts.get(server) ?? server;
  let started=performance.now();
  try {
   const bytes = await objectClient.getObject(primary, hash, options);
   onRead?.(server,primary,performance.now()-started);
   return bytes;
  } catch (error) {
   signal?.throwIfAborted();
   if (!officialNode.test(primary) || !canRetryRelayRead(error)) {
    onReadError?.(server, error);
    throw error;
   }
   const fallback = alternatePort(primary);
   started=performance.now();
   let bytes;
   try { bytes = await objectClient.getObject(fallback, hash, options); }
   catch (fallbackError) { onReadError?.(server, fallbackError); throw fallbackError; }
   preferredPorts.set(server, fallback);
   onRead?.(server,fallback,performance.now()-started);
   return bytes;
  }
 }};
}

// At startup a slow replica should not hold up the first frame. Keep up to two
// replicas in flight for each object and stop the losing request after validation.
async function readStartupObject(sdk, candidates, hash, options, {signal,onProgress,preferredPorts,prefer,onRead}) {
 const abort = new AbortController();
 const raceSignal = signal ? AbortSignal.any([signal,abort.signal]) : abort.signal;
 const client = createRelayObjectClient(sdk,{signal:raceSignal,onProgress,preferredPorts,mirrors:null,onRead});
 let timer;
 const read = async () => {
  let lastError;
  while (candidates.length) {
   raceSignal.throwIfAborted();
   const server = candidates.shift();
   try { return {bytes:await client.getObject(server,hash,options),server}; }
   catch (error) { lastError=error; }
  }
  throw lastError ?? new Error('无可用的 TapeRelay 节点');
 };
 try {
  const backup = new Promise((resolve,reject)=>{
   timer=setTimeout(()=>read().then(resolve,reject),STARTUP_REPLICA_DELAY_MS);
  });
  const {bytes,server} = await Promise.any([read(),backup]);
  prefer(server);
  return bytes;
 } catch (error) {
  signal?.throwIfAborted();
  throw error.errors?.find(e=>e.code==='hash-mismatch') ?? error.errors?.[0] ?? error;
 } finally {
  clearTimeout(timer);
  abort.abort();
 }
}

function createMediaReaderClient(sdk,ref,{signal,onProgress,onObjectRead,persistStartup=false}={}){
 const servers = [...ref.servers];
 const preference=persistStartup?startupPreference(servers,alternatePort):null;
 const preferredPorts=preference?.preferredPorts??new Map();
 const prefer = server => {
  const index = servers.indexOf(server);
  if (index > 0) servers.unshift(...servers.splice(index, 1));
 };
 let startup=true,persistedObjects=0;
 const client = createRelayObjectClient(sdk,{signal,onProgress,preferredPorts,onRead:(server,endpoint,ms)=>{
  if(startup)preference?.record(server,endpoint,ms);
  prefer(server);
 }});
 const readObject = async (hash,options) => {
  const useCache=persistStartup&&startup&&persistedObjects<PERSISTED_STARTUP_OBJECTS;
  if(useCache){
   persistedObjects++;
   const cached=await readStartupCache(hash,options?.maxBytes);
   signal?.throwIfAborted();
   if(cached){
    onObjectRead?.();
    return cached;
   }
  }
  const bytes = startup && servers.length > 1
   ? await readStartupObject(sdk,preference?.order()??[...servers],hash,options,{
    signal,onProgress,preferredPorts,prefer,onRead:preference?.record,
   })
   : await sdk.readObject(client,[...servers],hash,options);
  if(useCache&&!signal?.aborted)writeStartupCache(hash,bytes);
  onObjectRead?.();
  return bytes;
 };
 // readFile requests the same immutable index and data objects repeatedly while
 // the media parser probes and extracts fragments. Keep only recent objects.
 const cache = new Map();
 const pending = new Map();
 const cachedClient = {async getObject(_server,hash,options) {
  signal?.throwIfAborted();
  if (cache.has(hash)) {
   const verified = cache.get(hash);
   cache.delete(hash);
   cache.set(hash,verified);
   return verified;
  }
  if (pending.has(hash)) return pending.get(hash);
  const read = readObject(hash,options).then(verified=>{
   cache.set(hash,verified);
   if (cache.size > CACHED_OBJECTS) cache.delete(cache.keys().next().value);
   return verified;
  }).finally(()=>pending.delete(hash));
  pending.set(hash,read);
  return read;
 }};
 return {client:cachedClient,servers:[ref.servers[0]],finishStartup(){startup=false;}};
}

export async function openRelayFileWithKey(sdk,ref,fileKey,options){
 const bytes=decodeFileKey(fileKey);
 try {
  const {client,servers,finishStartup}=createMediaReaderClient(sdk,ref,options);
  const file=await sdk.openEncryptedFileWithKey(client,servers,ref.envelope,bytes,{cacheChunks:4});
  return {...file,finishStartup};
 }catch(error){
  if(error.code==='commitment-mismatch')throw new Error('密钥与文件不匹配，请使用对应的旧版链接或重新上传原文件');
  throw error;
 }finally{bytes.fill(0);}
}

export async function openRelayVideo(sdk,ref,{signal,onProgress,onObjectRead}={}){
 const options={signal,onProgress,onObjectRead,persistStartup:true};
 if(ref.envelope)throw new Error('此片源等待发布公开版本');
 const {client,servers,finishStartup}=createMediaReaderClient(sdk,ref,options);
 const bytes=await sdk.readObject(client,servers,ref.manifest,{maxBytes:16384});
 signal?.throwIfAborted();
 const manifest=sdk.parseManifest(new TextDecoder().decode(bytes));
 const readRange = async (start,end) => {
  signal?.throwIfAborted();
  // Replica selection happens per object inside cachedClient.
  const bytes = await sdk.readFile(client,servers,manifest, {start, end});
  signal?.throwIfAborted();
  return bytes;
 };
 return {size: manifest.size, finishStartup, async read(start,end) {
  const {size,chunkSize} = manifest;
  if (!(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < end && end <= size)) {
   throw new Error('读取的视频范围无效');
  }
  const first = Math.floor(start / chunkSize), last = Math.floor((end - 1) / chunkSize);
  // Keep the SDK's whole-file checksum when the parser asks for the entire file.
  if (first === last || (start === 0 && end === size && manifest.sha256)) return readRange(start,end);
  const result = new Uint8Array(end - start);
  // A fragment can span several relay objects. Fetch only its blocks, in small
  // batches so a large media index cannot start hundreds of connections.
  for (let chunk = first; chunk <= last; chunk += READ_BATCH_SIZE) {
   const count = Math.min(READ_BATCH_SIZE,last - chunk + 1);
   await Promise.all(Array.from({length:count}, (_,offset)=>{
    const block = chunk + offset;
    const from = Math.max(start,block * chunkSize);
    const to = Math.min(end,(block + 1) * chunkSize);
    return readRange(from,to).then(bytes=>result.set(bytes,from - start));
   }));
  }
  return result;
 }};
}
