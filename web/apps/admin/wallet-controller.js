import {abortable} from '../../shared/abortable.js';
export class SessionInvalidError extends Error {}
const identityChanged=()=>new SessionInvalidError('钱包、网络或电路持有人已变化，请重新登录');
const unavailable=()=>new Error('暂时无法核验电路，请检查网络后重试');
const inactiveCircuits=new Set(['not-opened','no-such-cpu','no-such-token','not-tapeout','blocked','store-changed']);

function checkCircuit(resolved,address,container){
 if(inactiveCircuits.has(resolved.status))throw identityChanged();
 if(!['ok','unpaid'].includes(resolved.status)||!resolved.holder||!resolved.container)throw unavailable();
 if(resolved.holder.toLowerCase()!==address.toLowerCase()||
    (container&&resolved.container.toLowerCase()!==container.toLowerCase()))throw identityChanged();
}

export class WalletController {
 constructor({sdk,provider,onLock=()=>{}}){this.sdk=sdk;this.provider=provider;this.onLock=onLock;this.abort=new AbortController();this.epoch=0;this.session=null;this.identity=null;this.kernel=sdk.createKernel();this.invalidate=accounts=>{if(Array.isArray(accounts)&&accounts[0]?.toLowerCase()===this.identity?.address?.toLowerCase())return;if(this.preparing&&!this.identity){this.epoch++;return;}this.lock();};provider?.on?.('accountsChanged',this.invalidate);provider?.on?.('chainChanged',this.invalidate);this.disconnect=()=>this.lock();provider?.on?.('disconnect',this.disconnect);}
 lock(notify=true,reason=new Error('查询期间钱包或网络发生变化，请重新加载电路')){this.abort.abort(reason);this.abort=new AbortController();this.epoch++;this.session?.privateKey?.fill(0);this.session=null;this.identity=null;if(notify)this.onLock();}
 dispose(){this.provider?.removeListener?.('accountsChanged',this.invalidate);this.provider?.removeListener?.('chainChanged',this.invalidate);this.provider?.removeListener?.('disconnect',this.disconnect);this.lock(false);}
 async discover(recent=[],{timeoutMs=45000,onProgress=()=>{},forceScan=false,connectOnly=false,reuseConnection=false}={}){
  this.lock(false);if(!this.provider)throw new Error('未检测到浏览器钱包，请安装或启用兼容 EIP-1193 的钱包');
  const cancel=new AbortController(),parent=this.abort.signal;
  const stop=()=>cancel.abort(parent.reason||new Error('查询期间钱包或网络发生变化，请重新加载电路'));
  parent.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(()=>cancel.abort(new Error('连接或电路查询超时，请检查钱包提示和网络后重试')),timeoutMs);
  const signal=cancel.signal,wait=promise=>abortable(promise,signal);
  try{
   this.preparing=true;onProgress('请在钱包中确认连接请求。');
   if(!reuseConnection)await wait(this.provider.request({method:'eth_requestAccounts'}));
   if(Number(await wait(this.provider.request({method:'eth_chainId'})))!==196){onProgress('请在钱包中切换到 X Layer 主网。');await wait(this.provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0xc4'}]}));}
   // Chain/account events during wallet approval are expected. Start the guarded query afterward.
   this.preparing=false;const epoch=this.epoch,queryParent=this.abort.signal;
   parent.removeEventListener('abort',stop);queryParent.addEventListener('abort',stop,{once:true});
   try{
    const addresses=await wait(this.provider.request({method:'eth_accounts'})),address=addresses[0];
    if(!address)throw new Error('钱包尚未连接');
    if(connectOnly)return {address,circuits:[]};
    const circuits=[],checked=new Set();let verificationFailed=false;
    const verify=async names=>{for(const input of names){signal.throwIfAborted();const name=this.sdk.normalizeCircuitInput(input);if(!/^\d+\.2\.\d+\.tape$/.test(name)||checked.has(name))continue;try{const resolved=await wait(this.kernel.resolve(name,{chainId:196}));checked.add(name);if(resolved.holder?.toLowerCase()===address.toLowerCase())circuits.push(name);}catch(error){signal.throwIfAborted();verificationFailed=true;}}};
    onProgress('钱包已连接，正在核验本机已用电路。');
    await verify(recent.filter(name=>typeof name==='string').slice(0,20));
    let scan;
    if(this.sdk.findCurrentCircuits||forceScan||!circuits.length){
     onProgress('钱包已连接，正在查询 X Layer 最近电路记录…');
     let current;
     if(this.sdk.findCurrentCircuits){try{onProgress('正在读取当前持有的容器…');current=await wait(this.sdk.findCurrentCircuits(this.kernel,address,{signal,onProgress:value=>{if(!signal.aborted)onProgress('正在核验当前持有电路，已检查 '+value.checked+' 项…');}}));await verify(current.circuits.map(item=>item.name));}catch(error){signal.throwIfAborted();}}
     if(!current?.complete){
     const starter=this.sdk.STARTERS?.[196];
     const found=await wait(this.sdk.findCircuits(this.kernel,address,{signal,chainIds:[196],known:starter?{196:[{cpu:starter.cpu,index:starter.cpuIndex}]}:{},onScan:value=>scan=value,onProgress:value=>{if(!signal.aborted)onProgress('钱包已连接，已查询 '+value.blocks+' 个区块，正在查找电路…');}}));
     await verify(found.map(item=>item.name));
     }else{scan={source:'holdings',complete:true};}
    }
    const current=await wait(this.provider.request({method:'eth_accounts'}));
    if(epoch!==this.epoch||current[0]?.toLowerCase()!==address.toLowerCase()||Number(await wait(this.provider.request({method:'eth_chainId'})))!==196)throw new Error('查询期间钱包或网络发生变化，请重新加载电路');
    if(!circuits.length&&verificationFailed)throw new Error('电路持有人核验失败，请检查网络后重新加载');
    return {address,circuits,scan};
   }finally{queryParent.removeEventListener('abort',stop);}
  }finally{this.preparing=false;clearTimeout(timer);parent.removeEventListener('abort',stop);cancel.abort(new Error('查询已结束'));}
 }
 async connect(circuit){this.lock(false);const signal=this.abort.signal,wait=promise=>abortable(promise,signal);if(!this.provider)throw new Error('未检测到浏览器钱包，请安装或启用兼容 EIP-1193 的钱包');const containerInput=/^0x[a-fA-F0-9]{40}$/.test(String(circuit).trim())?String(circuit).trim():null;let account=this.sdk.normalizeCircuitInput(circuit);if(!containerInput&&!/^\d+\.2\.\d+\.tape$/.test(account))throw new Error('请输入 X Layer 电路编号或完整的 0x 容器地址');this.preparing=true;try{const existing=await wait(this.provider.request({method:'eth_accounts'}));if(!existing.length)await wait(this.provider.request({method:'eth_requestAccounts'}));if(Number(await wait(this.provider.request({method:'eth_chainId'})))!==196)await wait(this.provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0xc4'}]}));}finally{this.preparing=false;}
 // Switching chains invalidates any previous session. Start a fresh verification epoch.
 signal.throwIfAborted();const currentEpoch=this.epoch;const addresses=await wait(this.provider.request({method:'eth_accounts'}));const address=addresses[0];if(!address)throw new Error('钱包尚未连接');const kernel=this.sdk.createKernel();const resolved=await wait(kernel.resolve(containerInput||account,{chainId:196}));if(containerInput){account=this.sdk.circuitOfResolved(resolved);if(Number(resolved.chainId)!==196||resolved.container?.toLowerCase()!==containerInput.toLowerCase()||!/^\d+\.2\.\d+\.tape$/.test(account))throw new Error('该地址不是有效的 X Layer 电路容器');}if(resolved.status==='not-opened')throw new Error('此电路的容器尚未开通，请先到 TapeRelay 控制台开通');if(!['ok','unpaid'].includes(resolved.status))throw new Error('无法管理此电路：链上状态为 '+(resolved.status||'未知')+'，请检查电路配置后重试');if(resolved.holder?.toLowerCase()!==address.toLowerCase())throw new Error('当前钱包不是此电路持有人，请切换到持有该电路的钱包');const discovery=await wait(this.sdk.readDiscovery(kernel,resolved,account));if(discovery.status!=='ok'||!discovery.primaryNames?.length)throw new Error('电路缺少有效节点发现文件，请先到 TapeRelay 官方控制台完成开通');const pendingSession=this.sdk.authorizeSession({wallet:this.sdk.eip1193Wallet(this.provider,address),account,servers:discovery.serverNames,now:Math.floor(Date.now()/1000),seconds:8*60*60,scopes:['objects','pointers']});pendingSession.then(value=>{if(signal.aborted)value.privateKey.fill(0);},()=>{});const session=await wait(pendingSession);if(['objects','pointers'].some(scope=>this.sdk.delegationSigner(session.delegation,account,scope)?.toLowerCase()!==address.toLowerCase())){session.privateKey.fill(0);throw new Error('钱包授权签名校验失败');}if(currentEpoch!==this.epoch){session.privateKey.fill(0);throw new Error('连接期间钱包发生变化，请重新连接');}this.kernel=kernel;this.session=session;this.identity={account,address,servers:discovery.primaryNames,resolved};await this.assert();return this.identity;}
 async checkWallet(address,wait,{restoring=false}={}){
  if(!this.provider)throw new Error('钱包扩展尚未就绪，请打开钱包后重试');
  const [accounts,chain]=await wait(Promise.all([
   this.provider.request({method:'eth_accounts'}),
   this.provider.request({method:'eth_chainId'}),
  ]));
  const current=accounts?.[0],chainId=Number(chain);
  if(restoring&&!current)throw new Error('钱包尚未就绪，请解锁钱包后重试');
  if(current?.toLowerCase()!==address.toLowerCase()||(chainId&&chainId!==196))throw identityChanged();
  if(chainId!==196)throw new Error('暂时无法读取钱包网络，请重试');
 }
 async restore({session,address,servers,signal}){
  this.lock(false);
  const checkSignal=signal?AbortSignal.any([this.abort.signal,signal]):this.abort.signal;
  const wait=promise=>abortable(promise,checkSignal);
  if(!session?.privateKey?.length||!/^\d+\.2\.\d+\.tape$/.test(session.account)||
     !/^0x[0-9a-f]{40}$/i.test(address)||!Array.isArray(servers)||!servers.length){
   throw new SessionInvalidError('本地管理会话无效，请重新登录');
  }
  if(!Number.isFinite(session.expires)||session.expires<=Date.now()/1000){
   throw new SessionInvalidError('管理授权已过期，请重新登录');
  }
  await this.checkWallet(address,wait,{restoring:true});
  const resolved=await wait(this.kernel.resolve(session.account,{chainId:196}));
  checkSignal.throwIfAborted();
  checkCircuit(resolved,address);
  if(['objects','pointers'].some(scope=>this.sdk.delegationSigner(session.delegation,session.account,scope)?.toLowerCase()!==address.toLowerCase())){
   throw new SessionInvalidError('已保存的授权签名无效，请重新登录');
  }
  if(session.expires<=Date.now()/1000)throw new SessionInvalidError('管理授权已过期，请重新登录');
  this.session=session;
  this.identity={account:session.account,address,servers,resolved};
  return this.identity;
 }
 async assert(){
  const {identity,session,epoch}=this;
  const signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(10000)]);
  const wait=promise=>abortable(promise,signal);
  try{
   if(!identity||!session||session.expires<=Date.now()/1000){
    throw new SessionInvalidError('管理授权已失效，请重新连接钱包');
   }
   await this.checkWallet(identity.address,wait);
   const resolved=await wait(this.sdk.createKernel().resolve(identity.account,{chainId:196}));
   signal.throwIfAborted();
   if(session.expires<=Date.now()/1000)throw new SessionInvalidError('管理授权已失效，请重新连接钱包');
   checkCircuit(resolved,identity.address,identity.resolved.container);
   return identity;
  }catch(error){
   if(error instanceof SessionInvalidError&&this.epoch===epoch)this.lock();
   throw error;
  }
 }
 async chain(){
  const identity=await this.assert(),signal=this.abort.signal;
  return {
   call:(tx,blockTag='latest')=>this.provider.request({method:'eth_call',params:[tx,blockTag]}),
   send:async({to,data,value,onSubmitted})=>{
    signal.throwIfAborted();
    await this.assert();
    signal.throwIfAborted();
    const tx={from:identity.address,to,chainId:'0xc4'};
    if(data)tx.data=data;
    if(value!=null)tx.value='0x'+value.toString(16);
    const hash=await this.provider.request({method:'eth_sendTransaction',params:[tx]});
    onSubmitted?.(hash);
    const until=Date.now()+180000;
    while(Date.now()<until){
     const receipt=await this.provider.request({method:'eth_getTransactionReceipt',params:[hash]});
     if(receipt){
      if(Number(receipt.status)!==1)throw new Error('链上交易执行失败：'+hash);
      return receipt;
     }
     await new Promise(resolve=>setTimeout(resolve,1500));
    }
    throw new Error('交易确认超时，请在钱包检查交易后重新生成发布计划：'+hash);
   },
  };
 }
}
