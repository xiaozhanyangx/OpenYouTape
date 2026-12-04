// Optional end-to-end check of the Spool upload route (not part of npm run verify: it needs a running Spool).
// Start a local Spool with three local TapeRelay-compatible nodes, no tokens needed:
//   git clone https://github.com/miracle352/spool && cd spool && npm install
//   SPOOL_DEVNODE_PORT=4246 node src/cli.js dev --port 9320 --data /tmp/spool-dev
// then, with the keys it prints:
//   node tests/verify-spool.mjs <access key> <secret key>
// It creates a public and a private bucket, uploads a 19 MiB video in parts through spool-route.js, and reads it back
// the way the viewer does (manifest object, parseManifest, whole and ranged readFile).
import { spoolUploadAsset, checkSpoolRoute } from '../shared/spool-route.js';
import { prepareAsset } from '../shared/upload-asset.js';

import { createRequire } from 'node:module';
import { randomBytes, createHash } from 'node:crypto';
const req = createRequire(import.meta.url);
const { readObject, parseManifest, readFile } = await import(req.resolve('@taperelay/client'));
const { createStoreClient } = await import(req.resolve('@tapestore/client'));
const [ak, sk] = process.argv.slice(2);
if (!ak || !sk) { console.log('skip: pass the access key and secret key of a running Spool dev gateway'); process.exit(0); }
const { createBucket } = await import('../shared/spool-route.js');
await createBucket({ endpoint: 'http://localhost:9320', accessKey: ak, secretKey: sk, bucket: 'films' }, { public: true }).catch(() => {});
await createBucket({ endpoint: 'http://localhost:9320', accessKey: ak, secretKey: sk, bucket: 'private-films' }).catch(() => {});
const route = { endpoint: 'http://localhost:9320', accessKey: ak, secretKey: sk, bucket: 'films', enabled: true };
let ok = true; const check = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) ok = false; };
const info = await checkSpoolRoute(route);
check(/^\d+\.2\.\d+\.tape$/.test(info.account) || info.account, `check passes on a public bucket (${info.account}, ${info.servers.length} servers)`);
let refused = false; try { await checkSpoolRoute({ ...route, bucket: 'private-films' }); } catch (e) { refused = /加密/.test(e.message); }
check(refused, 'an encrypted (private) bucket is refused with a clear message');
const bytes = randomBytes(19 * 1024 * 1024 + 4321); // > 8 MiB: multipart, 3 parts
const prepared = await prepareAsset(new File([bytes], 'trailer.mp4'), 'video');
let parts = 0;
const { ref, checks } = await spoolUploadAsset({ route, file: prepared.file, kind: 'video', contentType: prepared.contentType, onProgress: (p) => { parts = p.total; } });
check(parts === 3, `multipart upload in ${parts} parts`);
check(/^[a-f0-9]{64}$/.test(ref.manifest) && ref.servers.length === 3, `ref ${ref.manifest.slice(0, 12)}… on ${ref.servers.join(', ')}`);
check(Object.values(checks.servers).every((s) => s.ok), 'every server reports a complete copy');
// read it back like OpenYouTape's viewer: manifest object, parseManifest, readFile by range
const map = (u) => { const m = /^https:\/\/dev(\d)\.spool\.local:4246/.exec(String(u)); return m ? String(u).replace(m[0], `http://127.0.0.1:${4245 + Number(m[1])}`) : String(u); };
const client = createStoreClient({ fetch: (u, o) => fetch(map(u), o) });
const manifest = parseManifest(new TextDecoder().decode(await readObject(client, ref.servers, ref.manifest, { maxBytes: 16384 })));
check(manifest.size === bytes.length && manifest.contentType === 'video/mp4', `manifest: ${manifest.size} bytes, ${manifest.contentType}`);
const whole = await readFile(client, ref.servers, manifest);
check(createHash('sha256').update(whole).digest('hex') === createHash('sha256').update(bytes).digest('hex'), 'whole file read back byte for byte');
const mid = await readFile(client, ref.servers, manifest, { start: 9_000_000, end: 9_100_000 });
check(Buffer.from(mid).equals(bytes.subarray(9_000_000, 9_100_000)), 'range read (what the player does while streaming) matches');
const { validateCatalog } = await import('../shared/catalog.js');
let valid = true; try { validateCatalog([{ id: 'spool-test', title: 'Spool', type: '短片', year: 2026, length: 1, status: 'published', relay: ref }]); } catch (e) { valid = e.message; }
check(valid === true, `the ref passes OpenYouTape's catalog validation${valid === true ? '' : ': ' + valid}`);
process.exit(ok ? 0 : 1);
