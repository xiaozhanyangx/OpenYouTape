const KEY='oyt-relay-startup-v1';
const MAX_AGE=30*60*1000;
const MAX_NODES=16;

export function startupPreference(servers,alternatePort){
 let samples=new Map();
 try{
  const saved=JSON.parse(globalThis.sessionStorage?.getItem(KEY)??'[]');
  samples=new Map(saved.filter(([,sample])=>Date.now()-sample.time<MAX_AGE));
 }catch{/* The current reader can still learn within this playback. */}
 const preferredPorts=new Map();
 for(const server of servers){
  const endpoint=samples.get(server)?.endpoint;
  if(endpoint===server||endpoint===alternatePort(server))preferredPorts.set(server,endpoint);
 }
 return {
  preferredPorts,
  order:()=>servers.slice().sort((a,b)=>(samples.get(a)?.ms??Infinity)-(samples.get(b)?.ms??Infinity)),
  record(server,endpoint,ms){
   const previous=samples.get(server);
   samples.delete(server);
   samples.set(server,{endpoint,ms:previous?.endpoint===endpoint?0.7*previous.ms+0.3*ms:ms,time:Date.now()});
   if(samples.size>MAX_NODES)samples.delete(samples.keys().next().value);
   try{globalThis.sessionStorage?.setItem(KEY,JSON.stringify([...samples]));}catch{/* Storage is optional. */}
  },
 };
}
