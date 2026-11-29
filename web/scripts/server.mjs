import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {adminAssets,siteAssets} from '../shared/site-files.js';
const root = fileURLToPath(new URL('../dist/admin/', import.meta.url));
const publicRoot=fileURLToPath(new URL('../dist/deweb/',import.meta.url));
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const allowed=new Set([...adminAssets,'site-config.json','catalog.json',...[...Object.keys(siteAssets),'site-config.json'].map(asset=>'release-template/'+asset)]);
http.createServer(async (req,res) => {
  try {
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const relative=pathname==='/'?'index.html':pathname.slice(1);
    if(!allowed.has(relative)){res.writeHead(404).end();return;}
    const path=resolve(root,relative);
    if(!path.startsWith(root.endsWith(sep)?root:root+sep)){res.writeHead(403).end();return;}
    const bytes = await readFile(path);
    res.writeHead(200, {'Content-Type': types[extname(path)] || 'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}).end(req.method==='HEAD'?undefined:bytes);
  } catch {res.writeHead(404).end('Not found');}
}).listen(5173,'127.0.0.1',()=>console.log('OpenYouTape: http://127.0.0.1:5173'));
