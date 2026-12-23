export const ROLE_PAGE={coach:'professor.html',student:'aluno.html'};
export const validRole=x=>Object.hasOwn(ROLE_PAGE,x);
export function accessDecision(selected,actual){
 if(!validRole(selected))return {allowed:false,message:'Escolha Professor ou Aluno.'};
 if(selected==='coach')return actual==='coach'?{allowed:true,page:ROLE_PAGE.coach}:{allowed:false,message:'Conta sem autorização de professor. Confirme seu e-mail e aguarde a liberação pelo responsável.'};
 return ['student','unlinked'].includes(actual)?{allowed:true,page:ROLE_PAGE.student}:{allowed:false,message:'Esta é uma conta de professor. Selecione Professor para entrar.'};
}

export const CALLBACK_ROLE_KEY='base-studio-callback-role';
export function classifyCallback(hash){
 const p=new URLSearchParams(String(hash||'').replace(/^#/,''));
 if(p.has('error')||p.has('error_code')||p.has('error_description'))return 'error';
 if(p.has('access_token'))return p.get('type')==='recovery'?'recovery':'confirmation';
 return 'none';
}
export function callbackRole(actual,remembered){
 if(actual==='coach'||actual==='student')return actual;
 return actual==='unlinked'&&validRole(remembered)?remembered:null;
}
export function rememberCallbackRole(storage,page){
 try{const role=Object.keys(ROLE_PAGE).find(k=>ROLE_PAGE[k]===page);if(role)storage.setItem(CALLBACK_ROLE_KEY,role);}catch{}
}
