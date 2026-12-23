import {CONFIG} from '../config.public.mjs';
import {auth,api} from './client.mjs';
import {accessDecision,ROLE_PAGE,classifyCallback,callbackRole,CALLBACK_ROLE_KEY} from './access-core.mjs';
let role='coach',busy=false;
const q=s=>document.querySelector(s),form=q('#access-form'),status=q('#access-status');
function notice(message,error=false){status.textContent=message;status.dataset.error=String(error);status.hidden=false;}
function selectRole(next){
 if(busy)return;role=next;
 for(const button of document.querySelectorAll('[data-role]'))button.setAttribute('aria-pressed',String(button.dataset.role===role));
 q('#access-title').textContent=role==='coach'?'Acesso do professor':'Acesso do aluno';
 q('#role-help').textContent=role==='coach'?'Gerencie seus alunos e treinos. O cadastro não libera acesso: aguarde a autorização profissional.':'Entre com o e-mail informado ao seu professor. Seu convite vincula o acompanhamento.';
 q('#demo-enter').href='./'+ROLE_PAGE[role];q('#demo-enter').textContent='Abrir prévia como '+(role==='coach'?'Professor':'Aluno');
 status.hidden=true;form.elements.password.value='';
}
for(const button of document.querySelectorAll('[data-role]'))button.addEventListener('click',()=>selectRole(button.dataset.role));
if(CONFIG.mode==='demo'){document.body.classList.add('hub-demo');}
else {
 const controls=q('#credential-controls');
 const run=async work=>{if(busy)return;busy=true;for(const button of form.querySelectorAll('button'))button.disabled=true;try{await work();}catch(error){notice(error.message||'Não foi possível entrar. Tente novamente.',true);}finally{busy=false;for(const button of form.querySelectorAll('button'))button.disabled=false;}};
 const credentials=()=>{if(!form.reportValidity())throw Error('Confira seu e-mail e senha.');return [form.elements.email.value,form.elements.password.value];};
 const route=async()=>{const result=await api('studio_snapshot'),decision=accessDecision(role,result.role);if(decision.allowed){location.assign('./'+decision.page);return;}q('#switch-account').hidden=false;notice(decision.message,true);};
 form.addEventListener('submit',e=>{e.preventDefault();void run(async()=>{await auth.signIn(...credentials());await route();});});
 q('#sign-up').addEventListener('click',()=>void run(async()=>{const [email,password]=credentials();const result=await auth.signUp(email,password,ROLE_PAGE[role]);if(result.signedIn)await route();else notice(role==='coach'?'Confirme seu e-mail. O cadastro não concede acesso profissional; aguarde a autorização.':'Confira a confirmação no seu e-mail e entre para vincular seu convite.');}));
 q('#recover').addEventListener('click',()=>void run(async()=>{const email=form.elements.email;if(!email.reportValidity())return;await auth.recover(email.value,ROLE_PAGE[role]);notice('Se o e-mail estiver cadastrado, você receberá instruções para recuperar a senha.');}));
 q('#switch-account').addEventListener('click',()=>void run(async()=>{await auth.signOut();form.reset();q('#switch-account').hidden=true;notice('Agora você pode entrar com outra conta.');}));
 const callback=classifyCallback(location.hash);
 if(callback==='error'){history.replaceState(null,'',location.pathname);notice('O link de acesso expirou ou não pôde ser confirmado. Entre ou solicite um novo link.',true);}
 else if(callback!=='none'){
  try{
   const recovery=await auth.handleRedirect();
   let preferred=null;try{preferred=localStorage.getItem(CALLBACK_ROLE_KEY);localStorage.removeItem(CALLBACK_ROLE_KEY);}catch{}
   let actual=null;try{actual=(await api('studio_snapshot')).role;}catch{}
   const selected=callbackRole(actual,preferred);
   if(recovery){location.replace('./'+ROLE_PAGE[selected||'student']+'#nova-senha');}
   else if(selected){const decision=accessDecision(selected,actual);if(decision.allowed)location.replace('./'+decision.page);else{selectRole(selected);q('#switch-account').hidden=false;notice(decision.message,true);}}
   else{history.replaceState(null,'',location.pathname);notice('E-mail confirmado. Escolha sua área e entre com sua conta.');}
  }catch{history.replaceState(null,'',location.pathname);notice('Não foi possível confirmar este acesso. Entre novamente ou solicite um novo link.',true);}
 }
 controls.disabled=false;
}
if(CONFIG.mode==='production'&&new URL('.',location.href).pathname==='/'&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
