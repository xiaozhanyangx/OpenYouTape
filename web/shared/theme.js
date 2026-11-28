const KEY='oyt-theme';
const root=document.documentElement;
function preference(){
 try{
  const saved=localStorage.getItem(KEY);
  return saved==='dark'||saved==='light'?saved:root.dataset.defaultTheme==='dark'?'dark':'light';
 }catch{return root.dataset.theme==='dark'?'dark':'light';}
}
function apply(theme){
 const dark=theme==='dark';
 root.dataset.theme=dark?'dark':'light';
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#101110':'#f7f8fa');
 for(const button of document.querySelectorAll('[data-theme-toggle]')){
  const label=dark?'切换到日间模式':'切换到夜间模式';
  button.setAttribute('aria-label',label);button.setAttribute('title',label);
  button.setAttribute('aria-pressed',String(dark));
  const text=button.querySelector('[data-theme-label]'),icon=button.querySelector('[data-theme-icon]');
  if(text)text.textContent=dark?'日间':'夜间';
  if(icon)icon.textContent=dark?'☀':'☾';
 }
}
apply(preference());
document.addEventListener('click',event=>{
 if(!event.target.closest('[data-theme-toggle]'))return;
 const theme=root.dataset.theme==='dark'?'light':'dark';
 apply(theme);
 try{localStorage.setItem(KEY,theme);}catch{/* The current page can still switch when storage is unavailable. */}
});
window.addEventListener('storage',event=>{if(event.key===KEY||event.key===null)apply(preference());});
window.addEventListener('pageshow',event=>{if(event.persisted)apply(preference());});
