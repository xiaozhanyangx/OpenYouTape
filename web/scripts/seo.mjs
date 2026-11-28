import {mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';

import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const output=fileURLToPath(new URL('../dist/deweb/',import.meta.url));
const title='YouTape｜首个完全去中心化的影视系统';
const description='YouTape 是基于 DeWEB 和 TapeRelay 的开源去中心化影视系统。影片、海报和字幕由分布式节点存储，观众无需注册或连接钱包即可观看。';
const imageAlt='YouTape 去中心化影视系统，橙色胶片与分布式节点';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const pathOf=id=>'/films/'+id+'/';
const json=data=>JSON.stringify(data).replaceAll('<','\\u003c');

export async function clearPublicSeo(){
 const filmsDirectory=resolve(output,'films');
 if(dirname(filmsDirectory)!==resolve(output))throw new Error('Generated films path is outside the build directory');
 const files=['og.png','robots.txt','sitemap.xml'];
 await Promise.all(files.map(file=>rm(output+file,{force:true})));
 // This is the fixed, generated films directory under this module's dist/deweb.
 await rm(filmsDirectory,{recursive:true,force:true});
}

export function publicSiteOrigin(siteUrl){
 const base=new URL(siteUrl);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw new Error('--site-url 必须是 HTTPS 站点根网址');
 return base.origin;
}

export async function writePublicSeo({template,origin,films}){
 const image=origin+'/og.png';
 const source='apps/deweb/og.png',png=await readFile(source);
 const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];
 const knownFilms=films.map(film=>film.id).join(' ');
 function page({film,pathname='/',content}){
  const canonical=origin+pathname;
  const label=film?film.title+'｜YouTape':title;
  const summary=film?(film.desc||[film.title,film.types.join(' / '),film.year+' 年',film.length+' 分钟','在 YouTape 观看'].join(' · ')).slice(0,180):description;
  const schema=film
   ? {'@context':'https://schema.org','@type':'Movie',name:film.title,url:canonical,description:summary,genre:film.types}
   : {'@context':'https://schema.org','@type':'WebSite',name:'YouTape',url:canonical,description,inLanguage:'zh-CN'};
  const tags=[
   ['property','og:type',film?'video.movie':'website'],
   ['property','og:site_name','YouTape'],['property','og:locale','zh_CN'],
   ['property','og:title',label],['property','og:description',summary],['property','og:url',canonical],
   ['property','og:image',image],['property','og:image:type','image/png'],
   ['property','og:image:width',dimensions[0]],['property','og:image:height',dimensions[1]],['property','og:image:alt',imageAlt],
   ['name','twitter:card','summary_large_image'],['name','twitter:title',label],
   ['name','twitter:description',summary],['name','twitter:image',image],['name','twitter:image:alt',imageAlt],
  ];
  const head=[
   '<link rel="canonical" href="'+escape(canonical)+'">',
   ...tags.map(([attribute,key,value])=>'<meta '+attribute+'="'+key+'" content="'+escape(value)+'">'),
   '<script type="application/ld+json">'+json(schema)+'</script>',
  ].join('\n');
  const attributes=' data-seo-films="'+escape(knownFilms)+'" data-home-title="'+escape(title)+'"'+(film?' data-seo-route="/film/'+escape(film.id)+'"':'');
  return template.replace('<html lang="zh-CN"', ()=>'<html lang="zh-CN"'+attributes)
   .replace('<head>',()=>film?'<head><base href="/">':'<head>')
   .replace(/<title>.*?<\/title>/,()=>'<title>'+escape(label)+'</title>')
   .replace(/<meta name="description" content="[^"]*">/,()=>'<meta name="description" content="'+escape(summary)+'">')
   .replace('</head>',()=>head+'\n</head>')
   .replace('<main id="app"></main>',()=>'<main id="app">'+content+'</main>');
 }

 const links=films.map(film=>'<li><a href="'+pathOf(film.id)+'">'+escape(film.title)+'</a></li>').join('');
 await writeFile(output+'index.html',page({content:'<section class="content-wrap library-page"><h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>'+ (links?'<h2>影片目录</h2><ul>'+links+'</ul>':'')+'</section>'}));
 for(const film of films){
  const pathname=pathOf(film.id),folder=output+pathname.slice(1);
  await mkdir(folder,{recursive:true});
  const content='<article class="content-wrap library-page"><h1>'+escape(film.title)+'</h1><p>'+escape(film.types.join(' / ')+' · '+film.year+' · '+film.length+' 分钟')+'</p>'+(film.desc?'<p>'+escape(film.desc)+'</p>':'')+'<a class="button primary" href="'+pathname+'#/watch/'+film.id+'">立即观看</a></article>';
  await writeFile(folder+'index.html',page({film,pathname,content}));
 }
 await copyFile(source,output+'og.png');
 await writeFile(output+'robots.txt','User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n');
 const urls=['/',...films.map(film=>pathOf(film.id))];
 await writeFile(output+'sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.map(path=>'<url><loc>'+escape(origin+path)+'</loc></url>').join('\n')+'\n</urlset>\n');
}
