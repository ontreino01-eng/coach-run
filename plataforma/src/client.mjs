import {rememberCallbackRole,classifyCallback} from './access-core.mjs';
import {CONFIG} from '../config.public.mjs';
import {DomainError,normalizeAssessment,demoAssessment,screeningDecision,validateAssessment} from './assessment.mjs';
import {createProposal,validateSessionLog,cycleCanAdvance} from './engine.mjs';

const DEMO_KEY='bt_expansion_demo_v1',AUTH_KEY='bt_expansion_session_v1';
const blank=()=>({assessment:null,assessmentDate:null,assessmentStatus:null,plan:null,planStatus:null,logs:[],history:[],entitlement:null,isReviewer:false,user:null});
let data=blank(),session=null;
const isDemo=CONFIG.mode==='demo';
const clone=x=>JSON.parse(JSON.stringify(x));
const uid=()=>crypto.randomUUID();
function safeStore(storage,key,value){try{storage.setItem(key,JSON.stringify(value));}catch{throw new DomainError('storage_full','Não foi possível salvar neste navegador. Exporte seus dados antes de continuar.');}}
function readJSON(storage,key){try{return JSON.parse(storage.getItem(key)||'null');}catch{return null;}}
if(isDemo){const cached=readJSON(localStorage,DEMO_KEY);if(cached&&cached.version===1)data={...blank(),...cached.data};}
else session=readJSON(sessionStorage,AUTH_KEY);
function persistDemo(){if(isDemo)safeStore(localStorage,DEMO_KEY,{version:1,data});}
function checkConfig(){
  if(!/^https:\/\/[a-z0-9.-]+$/i.test(CONFIG.supabaseUrl)||!CONFIG.supabasePublishableKey)throw new DomainError('not_configured','A expansão ainda não foi conectada ao servidor.');
  if(!/^[a-z0-9-]+$/.test(CONFIG.functionName))throw new DomainError('not_configured','Nome de função inválido.');
}
async function fetchJSON(url,options={}){
  const response=await fetch(url,{...options,cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(options.timeout||45000)});
  let value={};try{value=await response.json();}catch{}
  if(!response.ok)throw new DomainError(value.code||'request_failed',value.message||value.error_description||value.msg||'Não foi possível concluir a solicitação.',response.status,value.details||[]);
  return value;
}
async function authRequest(path,body,method='POST',token=''){
  checkConfig();return fetchJSON(`${CONFIG.supabaseUrl}/auth/v1/${path}`,{method,headers:{apikey:CONFIG.supabasePublishableKey,'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
function keepSession(s){session={access_token:s.access_token,refresh_token:s.refresh_token,expires_at:s.expires_at||Math.floor(Date.now()/1000)+(s.expires_in||3600),user:s.user};safeStore(sessionStorage,AUTH_KEY,session);}
async function accessToken(){
  if(!session?.access_token)throw new DomainError('login_required','Entre na sua conta para continuar.',401);
  if(session.expires_at<Date.now()/1000+60){const refreshed=await authRequest('token?grant_type=refresh_token',{refresh_token:session.refresh_token});keepSession(refreshed);}
  return session.access_token;
}
export async function api(action,payload={}){
  checkConfig();const token=await accessToken();
  return fetchJSON(`${CONFIG.supabaseUrl}/functions/v1/${CONFIG.functionName}`,{method:'POST',headers:{apikey:CONFIG.supabasePublishableKey,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({action,...payload}),timeout:105000});
}
export const repository={
  isDemo,
  snapshot:()=>clone({...data,user:isDemo?null:session?.user||null}),
  async refresh(){
    if(isDemo)return this.snapshot();
    if(!session)return this.snapshot();
    const result=await api('snapshot');data={...blank(),...result};return this.snapshot();
  },
  async loadDemo(){
    if(!isDemo)throw new DomainError('demo_only','Exemplo disponível somente na demonstração.');
    const assessment=demoAssessment();const proposal=createProposal(assessment);
    data={...blank(),assessment,assessmentDate:new Date().toISOString(),assessmentStatus:'approved',plan:{...proposal,id:uid(),status:'approved',startedAt:new Date().toISOString()},planStatus:'approved',entitlement:{status:'demo',validUntil:null},logs:[]};persistDemo();return this.snapshot();
  },
  async saveAssessment(input){
    const assessment=normalizeAssessment(input),errors=validateAssessment(assessment);
    if(errors.length)throw new DomainError('assessment_invalid','Confira a avaliação.',422,errors);
    if(!isDemo){await api('save_assessment',{assessment});return this.refresh();}
    data.assessment=assessment;data.assessmentDate=new Date().toISOString();data.assessmentStatus=screeningDecision(assessment).status;persistDemo();return this.snapshot();
  },
  async generate(){
    if(!isDemo){await api('generate_plan');return this.refresh();}
    if(!data.assessment)throw new DomainError('assessment_required','Preencha a avaliação primeiro.');
    if(data.plan){const gate=cycleCanAdvance(data.plan,data.logs,data.assessmentDate);if(!gate.ok)throw new DomainError('cycle_not_ready',gate.reason);data.history.push(data.plan);}
    const proposal=createProposal(data.assessment,{cycle:(data.plan?.cycle||0)+1});
    data.plan={...proposal,id:uid(),status:'approved',startedAt:new Date().toISOString()};data.planStatus='approved';persistDemo();return this.snapshot();
  },
  async saveLog(input){
    if(!isDemo){await api('save_log',{log:input});return this.refresh();}
    if(!data.plan)throw new DomainError('plan_required','Nenhum plano disponível.');
    const errors=validateSessionLog(input,data.plan);if(errors.length)throw new DomainError('log_invalid','Confira o registro.',422,errors);
    const prescribed=data.plan.weeks.find(w=>w.number===input.week).sessions.find(s=>s.id===input.sessionId);
    const completed=input.entries.every(e=>e.sets.length===prescribed.exercises.find(x=>x.exerciseId===e.exerciseId).sets&&e.sets.every(s=>s.reps>0));
    const entry={...input,id:uid(),planId:data.plan.id,completedAt:new Date().toISOString(),completed};
    data.logs=data.logs.filter(x=>!(x.planId===entry.planId&&x.week===entry.week&&x.sessionId===entry.sessionId));data.logs.push(entry);persistDemo();return this.snapshot();
  },
  async exportData(){return isDemo?{format:'base-treino-export-v1',exportedAt:new Date().toISOString(),...this.snapshot()}:api('export_data');},
  async deleteData(){
    if(!isDemo){await api('delete_training_data');data=blank();return;}
    localStorage.removeItem(DEMO_KEY);data=blank();
  },
  async legacyAssessment(){
    if(!isDemo){const r=await api('legacy_assessment');return r.assessment;}
    // Leitura ocorre somente após o clique explícito. Nunca altera a chave cr_state.
    const old=readJSON(localStorage,'cr_state');
    if(!old?.profile)throw new DomainError('no_legacy','Não há avaliação do Base do Corre neste navegador. Você pode importar um arquivo seu ou preencher o formulário.');
    return normalizeAssessment({profile:old.profile,scores:old.scores,lesoes:old.lesoes,parqAlert:old.parqAlert,tests:old.tests?.[0]||old.tests});
  },
  async chat(question,exerciseId){
    if(!isDemo)return api('chat',{question,exerciseId});
    return {answer:'Neste exemplo, o assistente não consulta uma IA. Na versão conectada, ele pode explicar as orientações do exercício selecionado e do seu plano. Carga, dor e mudanças individuais devem ser discutidas com o profissional.',evidenceIds:['E01'],seekProfessional:false};
  },
  reviewQueue:()=>api('review_queue'),
  async pastPlan(id){if(!isDemo)return api('past_plan',{planId:id});const plan=[data.plan,...data.history].find(p=>p?.id===id);if(!plan)throw new DomainError('not_found','Ciclo indisponível.',404);return {plan:clone(plan),logs:data.logs.filter(l=>l.planId===id)};},
  reviewPlan:(payload)=>api('review_plan',payload),
  reviewAssessment:(payload)=>api('review_assessment',payload),
  rebuildDraft:(payload)=>api('rebuild_draft',payload),
  grantAccess:(payload)=>api('grant_access',payload)
};
export const auth={
  async signIn(email,password){
    if(isDemo)throw new DomainError('demo_mode','A demonstração não cria contas.');
    const s=await authRequest('token?grant_type=password',{email:email.trim().toLowerCase(),password});keepSession(s);return CONFIG.studioOnly?{signedIn:true}:repository.refresh();
  },
  async signUp(email,password,redirectPage='treino.html'){
    if(isDemo)throw new DomainError('demo_mode','A demonstração não cria contas.');
    if(CONFIG.studioOnly&&!['aluno.html','professor.html'].includes(redirectPage)||!['treino.html','aluno.html','professor.html'].includes(redirectPage))throw new DomainError('redirect_invalid','Destino inválido.');
    rememberCallbackRole(localStorage,redirectPage);const redirect=new URL('./'+redirectPage,document.baseURI).href.split('#')[0];
    const s=await authRequest(`signup?redirect_to=${encodeURIComponent(redirect)}`,{email:email.trim().toLowerCase(),password});
    if(s.access_token){keepSession(s);if(!CONFIG.studioOnly)await repository.refresh();return {signedIn:true};}
    return {signedIn:false};
  },
  async recover(email,redirectPage='treino.html'){if(!['treino.html','aluno.html','professor.html'].includes(redirectPage))throw new DomainError('redirect_invalid','Destino inválido.');rememberCallbackRole(localStorage,redirectPage);const redirect=new URL('./'+redirectPage,document.baseURI).href.split('#')[0];await authRequest(`recover?redirect_to=${encodeURIComponent(redirect)}`,{email:email.trim().toLowerCase()});},
  async handleRedirect(){
    if(isDemo)return false;
    const params=new URLSearchParams(location.hash.slice(1));
    if(classifyCallback(location.hash)==='error'){history.replaceState(null,'',location.pathname);throw new DomainError('invalid_session','O link de acesso não pôde ser confirmado.');}
    if(!params.has('access_token'))return false;
    const token=params.get('access_token'),recovery=params.get('type')==='recovery';
    history.replaceState(null,'',location.pathname);
    const user=await authRequest('user',null,'GET',token);
    keepSession({access_token:token,refresh_token:params.get('refresh_token'),expires_in:Number(params.get('expires_in')||3600),user});
    history.replaceState(null,'',location.pathname+(recovery?'#nova-senha':'#inicio'));return recovery;
  },
  async updatePassword(password){await authRequest('user',{password},'PUT',await accessToken());},
  async signOut(){
    try{if(!isDemo&&session)await authRequest('logout?scope=local',null,'POST',await accessToken());}finally{session=null;sessionStorage.removeItem(AUTH_KEY);if(!isDemo)data=blank();}
  }
};
