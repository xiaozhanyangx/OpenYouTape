import {imageType,MAX_POSTER_BYTES} from './relay-posters.js';
export async function uploadAsset({sdk,controller,file,kind,onProgress}){
 if(!file)throw new Error('请先选择文件');if(!['poster','video'].includes(kind))throw new Error('资源类型无效');
 let contentType;
 if(kind==='poster'){if(file.size<=0||file.size>MAX_POSTER_BYTES)throw new Error('海报不能超过 8 MiB，且不能为空');contentType=imageType(new Uint8Array(await file.slice(0,16).arrayBuffer()));}
 else{if(!/\.(mp4|webm)$/i.test(file.name))throw new Error('请选择 MP4 或 WebM 文件');contentType=/\.webm$/i.test(file.name)?'video/webm':'video/mp4';}
 const identity=await controller.assert(),epoch=controller.epoch;
 const store=sdk.createTapeStore({account:identity.account,servers:identity.servers,auth:sdk.sessionAuth(controller.session)});
 const result=await store.upload(file,{name:file.name,contentType,signal:controller.abort.signal,onProgress});await result.settled;
 if(controller.epoch!==epoch)throw new Error('上传过程中授权变化，未更新片库，请重新登录检查远程对象');await controller.assert();
 const checks=await store.check(result.manifest);
 return {ref:{manifest:result.manifest,account:identity.account,servers:[...identity.servers]},checks};
}
