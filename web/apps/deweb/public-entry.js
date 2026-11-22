import '../../shared/theme.js';
globalThis.__OYT_PUBLIC__=true;
try{await import('./app.js');}catch(error){document.querySelector('#app').textContent='公开片库加载失败：'+error.message;}
