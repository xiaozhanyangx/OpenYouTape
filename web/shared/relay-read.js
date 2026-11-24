const officialNode = /^relay[1-5]\.taperelay\.com:(443|4246)$/;
const retryableRead = new Set(['unreachable', 'http-0', 'http-502', 'http-503', 'http-504']);
const OBJECT_READ_TIMEOUT_MS = 180000;
const IDLE_TIMEOUT_MS = 15000;
const CACHED_OBJECTS = 8;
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
      if (size >= 256 * 1024) onProgress?.({received,size});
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
export function createRelayObjectClient(sdk, {signal, onRead, onReadError, onProgress} = {}) {
 const fetchImpl = (...args) => globalThis.fetch(...args);
 const fetchWithProgress = relayObjectFetch(fetchImpl,{signal,onProgress});
 const client = sdk.createStoreClient({mirrors:'auto',fetch:fetchWithProgress});
 if (typeof client.getObject !== 'function') return client;
 const objectClient = sdk.createStoreClient({mirrors:'auto',timeoutMs:OBJECT_READ_TIMEOUT_MS,fetch:fetchWithProgress});
 const preferredPorts = new Map();
 return {...client, async getObject(server, hash, options) {
  signal?.throwIfAborted();
  const primary = preferredPorts.get(server) ?? server;
  try {
   const bytes = await objectClient.getObject(primary, hash, options);
   onRead?.(server);
   return bytes;
  } catch (error) {
   signal?.throwIfAborted();
   if (!officialNode.test(primary) || !retryableRead.has(error.code)) {
    onReadError?.(server, error);
    throw error;
   }
   const fallback = primary.endsWith(':443') ? primary.replace(/:443$/, ':4246') : primary.replace(/:4246$/, ':443');
   let bytes;
   try { bytes = await objectClient.getObject(fallback, hash, options); }
   catch (fallbackError) { onReadError?.(server, fallbackError); throw fallbackError; }
   preferredPorts.set(server, fallback);
   onRead?.(server);
   return bytes;
  }
 }};
}

export async function openRelayVideo(sdk, ref, {signal,onProgress} = {}) {
 const servers = [...ref.servers];
 const client = createRelayObjectClient(sdk, {signal,onProgress,onRead(server) {
  const index = servers.indexOf(server);
  if (index > 0) servers.unshift(...servers.splice(index, 1));
 }});
 const bytes = await sdk.readObject(client, servers, ref.manifest, {maxBytes: 16384});
 signal?.throwIfAborted();
 const manifest = sdk.parseManifest(new TextDecoder().decode(bytes));
 // readFile requests the same immutable index and data objects repeatedly while
 // the media parser probes and extracts fragments. Keep only recent objects.
 const cache = new Map();
 const pending = new Map();
 const cachedClient = {...client, async getObject(server,hash,options) {
  signal?.throwIfAborted();
  if (cache.has(hash)) {
   const verified = cache.get(hash);
   cache.delete(hash);
   cache.set(hash,verified);
   return verified;
  }
  const key = `${server}/${hash}`;
  if (pending.has(key)) return pending.get(key);
  const read = client.getObject(server,hash,options).then(verified=>{
   cache.set(hash,verified);
   if (cache.size > CACHED_OBJECTS) cache.delete(cache.keys().next().value);
   return verified;
  }).finally(()=>pending.delete(key));
  pending.set(key,read);
  return read;
 }};
 return {size: manifest.size, read(start, end) {
  signal?.throwIfAborted();
  // The SDK verifies all index and data objects against their hashes.
  return sdk.readFile(cachedClient, [...servers], manifest, {start, end});
 }};
}
