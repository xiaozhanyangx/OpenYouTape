const officialNode = /^relay[1-5]\.taperelay\.com:(443|4246)$/;
const retryableRead = new Set(['unreachable', 'http-0', 'http-502', 'http-503', 'http-504']);

// Official relay aliases serve the same objects. Keep the original node name for
// replica accounting and signed writes, and switch ports only for public reads.
export function createRelayObjectClient(sdk, {signal, onRead, onReadError} = {}) {
 const client = sdk.createStoreClient({
  mirrors: 'auto', timeoutMs: 12000,
  ...(signal && {fetch: (url, options) => globalThis.fetch(url, {
   ...options, signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal,
  })}),
 });
 if (typeof client.getObject !== 'function') return client;
 const preferredPorts = new Map();
 return {...client, async getObject(server, hash, options) {
  signal?.throwIfAborted();
  const primary = preferredPorts.get(server) ?? server;
  try {
   const bytes = await client.getObject(primary, hash, options);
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
   try { bytes = await client.getObject(fallback, hash, options); }
   catch (fallbackError) { onReadError?.(server, fallbackError); throw fallbackError; }
   preferredPorts.set(server, fallback);
   onRead?.(server);
   return bytes;
  }
 }};
}

export async function openRelayVideo(sdk, ref, {signal} = {}) {
 const servers = [...ref.servers];
 const client = createRelayObjectClient(sdk, {signal, onRead(server) {
  const index = servers.indexOf(server);
  if (index > 0) servers.unshift(...servers.splice(index, 1));
 }});
 const bytes = await sdk.readObject(client, servers, ref.manifest, {maxBytes: 16384});
 signal?.throwIfAborted();
 const manifest = sdk.parseManifest(new TextDecoder().decode(bytes));
 return {size: manifest.size, read(start, end) {
  signal?.throwIfAborted();
  // The SDK verifies all index and data objects against their hashes.
  return sdk.readFile(client, [...servers], manifest, {start, end});
 }};
}
