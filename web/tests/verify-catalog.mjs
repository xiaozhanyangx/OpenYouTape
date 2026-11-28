import assert from 'node:assert/strict';
import * as real from '@taperelay/client';
import {siteConfig,loadRelayCatalog,publishRelayCatalog,MAX_CATALOG_BYTES} from '../shared/catalog-relay.js';
import {publicCatalog} from '../shared/catalog.js';
import {fileKeyStorage} from '../shared/file-keys.js';
import {releaseRetiredCatalog,releaseFilmAssets} from '../apps/admin/catalog-cleanup.js';

// Public deterministic test key. No real wallet, RPC or relay requests are made.
const wallet=real.keyWallet(new Uint8Array(32).fill(1));
const account='123.2.0.tape',servers=['a.example.com:443','b.example.com:443'];
const fallback='backup.example.com:443';
const session=await real.authorizeSession({wallet,account,servers,now:Math.floor(Date.now()/1000),seconds:3600,scopes:['objects','pointers']});
const film={id:'public-film',title:'公开影片',type:'短片',year:2026,length:12,status:'published'};
const catalog=publicCatalog([film,{...film,id:'draft',title:'PRIVATE_DRAFT_MARKER',status:'draft'}]);
assert.equal(catalog.films.length,1);
assert.ok(!JSON.stringify(catalog).includes('PRIVATE_DRAFT_MARKER'));
assert.deepEqual(siteConfig('123.2.0'),{version:1,circuit:account,pointer:'catalog'});
assert.throws(()=>siteConfig('https://example.com'),/电路编号/);

function fixture(){
 let bytes=new TextEncoder().encode(JSON.stringify(catalog)),signed,mode='',writes=0,signs=0,uploads=0;
 const reads=[];
 const provider={request:async()=>{throw new Error('Catalog update unexpectedly called the wallet');}};
 const identity={account,address:wallet.address,servers,resolved:{status:'ok',holder:wallet.address}};
 const client={
  async getPointer(server){
   reads.push(server);
   if(mode==='unreachable'||(mode==='primary-offline'&&server===servers[1])|| (mode==='replica-offline'&&[servers[1],fallback].includes(server)))throw Object.assign(new Error('offline'),{code:'unreachable'});
   if(!signed||(mode==='partial'&&server===servers[1]))throw Object.assign(new Error('missing'),{code:'not-found'});
   if(mode==='conflict'&&server===servers[1])return JSON.parse((await real.signPointer(real.walletAuth(wallet,account),{...signed.pointer,target:'0x'+'b'.repeat(64)})).body);
   return mode==='tamper'?{...signed,pointer:{...signed.pointer,target:'0x'+'b'.repeat(64)}}:signed;
  },
  async putPointer(server,auth,actualAccount,name,body){
   assert.ok(servers.includes(server),'Only primary names are used for writes');
   assert.equal(actualAccount,account);assert.equal(name,'catalog');if(mode==='write-failure'&&server===servers[1])throw new Error('offline');writes++;signed=JSON.parse(new TextDecoder().decode(body));if(mode==='switch')controller.epoch++;
  },
 };
 const kernel={resolve:async()=>({...identity.resolved,status:mode==='unpaid'?'unpaid':'ok',holder:mode==='transfer'?'0x'+'2'.repeat(40):wallet.address})};
 const sdk={...real,createKernel:()=>kernel,readDiscovery:async()=>({status:'ok',primaryNames:servers,serverNames:[...servers,fallback],fallbackOf:{[servers[1]]:fallback}}),createStoreClient:()=>client,sessionAuth:()=>({}),createTapeStore:()=>({upload:async value=>{uploads++;bytes=value;return {manifest:(uploads===1?'a':'c').repeat(64),settled:Promise.resolve()};},check:async()=>({servers:Object.fromEntries(servers.map(server=>[server,{ok:mode!=='missing-replica',missing:mode==='missing-replica'?1:0}]))})}),readObject:async()=>new Uint8Array(),parseManifest:()=>({size:mode==='oversize'?MAX_CATALOG_BYTES+1:bytes.length}),readFile:async()=>mode==='corrupt'?new Uint8Array(bytes.length):bytes};
 sdk.sessionAuth=real.sessionAuth;
 sdk.signPointer=async(auth,pointer)=>{
  signs++;
  if(mode==='expired-session')pointer={...pointer,createdAt:session.delegation.delegation.expires+1};
  return real.signPointer(auth,pointer);
 };
 const controller={identity,kernel,provider,epoch:1,session,abort:new AbortController(),assert:async()=>identity};
 return {sdk,controller,reads,setMode:value=>mode=value,publish:(snapshot=catalog)=>publishRelayCatalog({sdk,controller,catalog:snapshot}),load:()=>loadRelayCatalog({sdk,config:siteConfig(account)}),counts:()=>({writes,signs,uploads}),
  async useHolderSignature(){signed=JSON.parse((await real.signPointer(real.walletAuth(wallet,account),signed.pointer)).body);}
 };
}

const happy=fixture();const first=await happy.publish();assert.equal(first.complete,true);assert.equal(happy.counts().signs,1);assert.deepEqual(await happy.load(),catalog);
await happy.useHolderSignature();assert.deepEqual(await happy.load(),catalog,'Existing wallet-signed catalogs remain readable');
const duplicate=await happy.publish();assert.equal(duplicate.unchanged,true);assert.equal(duplicate.version,first.version);
assert.deepEqual(happy.counts(),{writes:2,signs:1,uploads:1},'Unchanged complete catalogs cause no upload, pointer write or signature');
const second=await happy.publish(publicCatalog([{...film,title:'更新后的影片'}]));
assert.ok(second.version>first.version,'Changes advance the pointer even within a second');
assert.equal(second.superseded,first.manifest);
happy.setMode('conflict');await assert.rejects(happy.load,/冲突/);
happy.setMode('transfer');await assert.rejects(happy.load,/验证/);happy.setMode('tamper');await assert.rejects(happy.load,/验证/);happy.setMode('oversize');await assert.rejects(happy.load,/大小/);
const absent=fixture();await assert.rejects(absent.load,/尚未发布/);absent.setMode('unreachable');await assert.rejects(absent.publish,/完整核验/);assert.equal(absent.counts().uploads,0);
const alternate=fixture();alternate.setMode('primary-offline');
assert.equal((await alternate.publish()).complete,true,'A missing pointer read on the fallback permits initial publication');
assert.equal(alternate.reads.filter(server=>server===servers[1]).length,1,'Readback reuses the reachable endpoint');
assert.deepEqual(await alternate.load(),catalog,'The online site also uses the declared fallback');
alternate.setMode('unpaid');assert.deepEqual(await alternate.load(),catalog,'A resolved container can read TapeRelay before website hosting is paid');
const offlineReplica=fixture();offlineReplica.setMode('replica-offline');
await assert.rejects(offlineReplica.publish,/b\.example\.com:443.*backup\.example\.com:443.*连接失败/);
assert.deepEqual(offlineReplica.counts(),{writes:0,signs:0,uploads:0});
for(const mode of ['missing-replica','corrupt','expired-session']){const f=fixture();f.setMode(mode);await assert.rejects(f.publish);assert.equal(f.counts().writes,0,mode+' cannot update pointer');}
const switched=fixture();switched.setMode('switch');await assert.rejects(switched.publish,/授权变化/);assert.equal(switched.counts().writes,1,'Account change stops subsequent node writes');
const partial=fixture();partial.setMode('partial');assert.equal((await partial.publish()).complete,false,'Readback missing replica is not full success');
assert.equal((await partial.publish()).complete,false,'An unchanged catalog with a missing pointer is still retried');
assert.equal(partial.counts().signs,2);
const failed=fixture();failed.setMode('write-failure');assert.equal((await failed.publish()).complete,false);
await assert.rejects(()=>loadRelayCatalog({sdk:happy.sdk,config:siteConfig()}),/尚未配置/);

async function cleanupFixture({shared=false,behind=false,drift=false,newObject=false,unknownEnvelope=false,encrypted=false,alternateRead=false,unreadableObject=false}={}){
 const archive=new Map(),released=[];
 async function upload(data,name){
  const bytes=new TextEncoder().encode(JSON.stringify(data));
  const plan=await real.planPublicFile(bytes,{name,contentType:'application/json',withManifest:true});
  for(const object of [...plan.indexObjects,plan.manifestObject])archive.set(object.sha256,object.bytes);
  archive.set(plan.chunkHashes[0],bytes);
  return plan;
 }
 const old=await upload(catalog,'catalog.json');
 const latest=await upload(publicCatalog([{...film,title:'新版影片'}]),'catalog.json');
 if(shared)await upload(catalog,'still-used-backup.json');
 if(unknownEnvelope){
  const bytes=new Uint8Array(160);
  bytes.set(new TextEncoder().encode(real.C.envelopeMagic));
  archive.set(real.sha256Hex(bytes),bytes);
 }
 let encryptedFile;
 if(encrypted){
  const pair=real.generateKeyPair();
  try{
   const plan=await real.planEncryptedFile(new TextEncoder().encode('旧加密附件'),{from:account,selfKey:pair.publicKey});
   try{
    for(const object of [plan.envelope,...plan.indexObjects])archive.set(object.sha256,object.bytes);
    archive.set(plan.chunkHashes[0],await plan.chunkBytes(0));
    encryptedFile={hash:plan.envelope.sha256,key:Buffer.from(plan.fileKey).toString('base64url'),objects:[plan.envelope.sha256,...plan.indexObjects.map(object=>object.sha256),...plan.chunkHashes]};
   }finally{plan.dispose();}
  }finally{pair.secretKey.fill(0);}
 }
 let unreadableHash;
 if(unreadableObject){
  const bytes=new TextEncoder().encode('只能在文件清单中看到的对象');
  unreadableHash=real.sha256Hex(bytes);
  archive.set(unreadableHash,bytes);
 }
 const options={account,name:'catalog',holder:wallet.address};
 const now=Math.floor(Date.now()/1000);
 async function entry(plan,time){
  const pointer=real.makePointer({...options,target:plan.manifestObject.sha256,now:time});
  return JSON.parse((await real.signPointer(real.walletAuth(wallet,account),pointer)).body);
 }
 const newest=await entry(latest,now),previous=await entry(old,now-1);
 let active=newest;
 const authRequests=[],reads=[];
 const primaryPort='relay5.taperelay.com:4246',backupPort='relay5.taperelay.com:443';
 const identity={account,address:wallet.address,servers,resolved:{status:'ok',holder:wallet.address}};
 const client={
  getPointer:async server=>behind&&server===servers[1]?previous:active,
  list:async()=>({items:[...archive].map(([sha256,bytes])=>({sha256,size:bytes.length}))}),
  async getObject(server,hash){
   reads.push(server);
   if(hash===unreadableHash||(alternateRead&&server!==backupPort))throw new real.TapeRelayError('unreachable',{server});
   return archive.get(hash);
  },
  async release(server,auth,objects){
   assert.equal(auth.delegationHeader,null);
   const body=new TextEncoder().encode(JSON.stringify({objects}));
   await real.signedHeaders(auth,{server,method:'POST',path:'/v1/objects/release',body,now});
   released.push({server,objects});
  },
 };
 const provider={request:async({method,params})=>{
  assert.equal(method,'eth_signTypedData_v4');
  authRequests.push(method);
  if(drift)active=previous;
  if(newObject){
   const bytes=new TextEncoder().encode('另一个标签页刚上传的内容');
   archive.set(real.sha256Hex(bytes),bytes);
  }
  return wallet.signTypedData(JSON.parse(params[1]));
 }};
 const sdk={...real,readDiscovery:async()=>({status:'ok',primaryNames:servers,serverNames:alternateRead?[primaryPort]:servers}),createStoreClient:()=>client,
  sessionAuth:()=>({account}),createTapeStore:()=>({check:async()=>({servers:Object.fromEntries(servers.map(server=>[server,{ok:true,missing:0}]))})}),
 };
 const controller={identity,kernel:{},provider,session:{},abort:new AbortController(),assert:async()=>identity};
 return {old,latest,released,authRequests,reads,encryptedFile,unreadableHash,sdk,controller,run:(confirm=async()=>true,manifest=old.manifestObject.sha256,confirmUnverified)=>releaseRetiredCatalog({sdk,controller,manifest,confirm,confirmUnverified,onProgress:()=>{}})};
}

const savedKeys=new Map();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:key=>savedKeys.get(key)??null,setItem:(key,value)=>savedKeys.set(key,value),removeItem:key=>savedKeys.delete(key)},configurable:true});
const shared=await cleanupFixture({shared:true});
assert.equal(await shared.run(async()=>false),null);
assert.deepEqual(shared.authRequests,[]);
assert.equal((await shared.run()).released.length,2);
assert.deepEqual(shared.released.map(({objects})=>objects),[[shared.old.manifestObject.sha256],[shared.old.manifestObject.sha256]],'Shared data and index blocks survive on both nodes');
const unique=await cleanupFixture();
assert.equal((await unique.run()).released.length,2);
assert.equal(unique.released[0].objects.length,3,'An unshared catalog releases its manifest, index and data');
await assert.rejects(()=>unique.run(undefined,unique.latest.manifestObject.sha256),/仍在使用/);
const behind=await cleanupFixture({behind:true});
await assert.rejects(behind.run,/同步/);
assert.deepEqual(behind.released,[]);
const drift=await cleanupFixture({drift:true});
assert.equal((await drift.run()).failed.length,2);
assert.deepEqual(drift.released,[],'An edition made active while the wallet prompt is open is protected');
const inventoryChanged=await cleanupFixture({newObject:true});
assert.equal((await inventoryChanged.run()).failed.length,2);
assert.deepEqual(inventoryChanged.released,[],'New references appearing during signing invalidate the scan');
const unknown=await cleanupFixture({unknownEnvelope:true});
await assert.rejects(unknown.run,/无法完整核对/);
assert.deepEqual(unknown.authRequests,[],'Unverifiable shared references block deletion before any signature');
const skipped=await cleanupFixture({encrypted:true});
assert.equal(await skipped.run(async()=>true,undefined,async()=>false),null,'Declining the skip keeps the old catalog');
assert.deepEqual(skipped.authRequests,[]);
assert.deepEqual((await skipped.run(undefined,undefined,async()=>true)).released,servers,'Skipping an unverifiable encrypted file releases the old catalog');
const retainedEncrypted=await cleanupFixture({encrypted:true});
await assert.rejects(retainedEncrypted.run,new RegExp(retainedEncrypted.encryptedFile.hash.slice(0,12)+'.*缺少可用密钥'));
assert.deepEqual(retainedEncrypted.authRequests,[]);
savedKeys.set(fileKeyStorage(retainedEncrypted.encryptedFile.hash),retainedEncrypted.encryptedFile.key);
assert.deepEqual((await retainedEncrypted.run()).released,servers);
assert.ok(retainedEncrypted.released.every(({objects})=>objects.includes(retainedEncrypted.old.manifestObject.sha256)));
assert.ok(retainedEncrypted.released.every(({objects})=>objects.every(hash=>!retainedEncrypted.encryptedFile.objects.includes(hash))));
const alternateCleanup=await cleanupFixture({alternateRead:true});
assert.deepEqual((await alternateCleanup.run()).released,servers);
assert.ok(alternateCleanup.reads.includes('relay5.taperelay.com:4246'));
assert.ok(alternateCleanup.reads.includes('relay5.taperelay.com:443'));
const unreadable=await cleanupFixture({unreadableObject:true});
await assert.rejects(unreadable.run,new RegExp(unreadable.unreadableHash.slice(0,12)+'.*unreachable'));
assert.deepEqual(unreadable.authRequests,[]);
const filmDeletion=await cleanupFixture({shared:true});
const movieManifest=filmDeletion.old.manifestObject.sha256;
const movieRef={manifest:movieManifest,account,servers};
const deletionOptions={sdk:filmDeletion.sdk,controller:filmDeletion.controller,filmId:'test-delete',refs:[movieRef],retainedRefs:[],discovery:{serverNames:servers},verify:async()=>{},onProgress:()=>{}};
await assert.rejects(()=>releaseFilmAssets({...deletionOptions,onReady:async()=>{throw new Error('Catalog not updated');}}),/Catalog not updated/);
assert.deepEqual(filmDeletion.released,[],'No object is released when updating the public catalog fails');
const keptFile=await releaseFilmAssets({...deletionOptions,retainedRefs:[movieRef],onReady:async()=>{}});
assert.equal(keptFile.kept,true);
assert.deepEqual(filmDeletion.released,[],'A manifest shared with another film is kept intact');
const filmResult=await releaseFilmAssets({...deletionOptions,onReady:async()=>{}});
assert.equal(filmResult.kept,true);
assert.deepEqual(filmDeletion.released.map(item=>item.objects),[[movieManifest],[movieManifest]],'Distinct files sharing movie chunks retain those chunks');
const filmDrift=await cleanupFixture({newObject:true});
await assert.rejects(()=>releaseFilmAssets({...deletionOptions,sdk:filmDrift.sdk,controller:filmDrift.controller,onReady:async()=>{}}),/节点文件在核对期间发生变化/);
assert.deepEqual(filmDrift.released,[]);
const partialFilm=await cleanupFixture({shared:true});
const releasedByNode=new Map(servers.map(server=>[server,new Set()]));
const makeClient=partialFilm.sdk.createStoreClient;
let failSecond=true;
partialFilm.sdk.createStoreClient=(...args)=>{
 const client=makeClient(...args);
 return {...client,
  async list(server,...rest){
   const result=await client.list(server,...rest);
   return {...result,items:result.items.filter(item=>!releasedByNode.get(server).has(item.sha256))};
  },
  async release(server,auth,objects){
   if(server===servers[1]&&failSecond)throw new Error('Node offline');
   await client.release(server,auth,objects);
   for(const hash of objects)releasedByNode.get(server).add(hash);
  },
 };
};
const partialOptions={...deletionOptions,sdk:partialFilm.sdk,controller:partialFilm.controller,onReady:async()=>{}};
await assert.rejects(()=>releaseFilmAssets(partialOptions),/Node offline/);
failSecond=false;
await releaseFilmAssets(partialOptions);
assert.deepEqual(partialFilm.released.map(item=>item.server),servers,'Retry only signs for nodes that still own the objects');
console.log('PASS: real EIP-712 signatures, catalog version and replica guards, authorized cleanup and shared object protection.');
