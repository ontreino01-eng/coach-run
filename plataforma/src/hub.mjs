import {CONFIG} from '../config.public.mjs';
if(CONFIG.mode!=='demo')document.querySelector('#hub-mode')?.remove();

if(CONFIG.mode==='production'&&new URL('.',location.href).pathname==='/'&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
