import {DomainError,normalizeAssessment,validateAssessment,screeningDecision,DAY_NAMES} from './assessment.mjs';
import {CATALOG,CATALOG_BY_ID,MUSCLE_LABELS} from './catalog.mjs';
import {createProposal,validatePlan,weeklyVolume,eligibleCatalog,progressionSuggestion} from './engine.mjs';

export const STUDIO_VERSION='base.studio.2.0';
export const ITEM_TYPES=['assessment','routine','session','measurement','message','appointment','invoice','offer','form','submission','resource','exercise','notification'];
export const PRIVATE_TYPES=new Set(['exercise','form']);
export const STUDENT_WRITABLE=new Set(['assessment','session','message','submission']);
export const clone=x=>JSON.parse(JSON.stringify(x));
export const clean=(x,max=600)=>typeof x==='string'?x.trim().slice(0,max):'';
export const uid=()=>crypto.randomUUID();
const fail=(message,details=[])=>{throw new DomainError('studio_invalid',message,422,details);};
const number=(x,min,max,label)=>{if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max)fail(`Confira ${label}.`);return x;};
const text=(x,min,max,label)=>{if(typeof x!=='string'||x.trim().length<min||x.length>max)fail(`Confira ${label}.`);return x.trim();};
const date=(x,label)=>{if(typeof x!=='string'||!Number.isFinite(Date.parse(x)))fail(`Confira ${label}.`);return new Date(x).toISOString();};
export function httpsUrl(x,{optional=true}={}){if(!x&&optional)return '';try{const u=new URL(x);if(u.protocol!=='https:'||u.username||u.password)throw Error();return u.href;}catch{fail('Use um endereço HTTPS válido.');}}
export function studentInput(raw={}){
  const name=text(raw.name,2,100,'o nome'),email=text(raw.email,5,180,'o e-mail').toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Confira o e-mail do aluno.');
  const phone=clean(raw.phone,25);if(phone&&!/^[+\d ()-]{8,25}$/.test(phone))fail('Confira o telefone.');
  const status=raw.status||'active';if(!['active','paused','archived'].includes(status))fail('Status inválido.');
  return {name,email,phone,status,tags:Array.isArray(raw.tags)?raw.tags.slice(0,8).map(x=>clean(x,30)):[],privateNotes:clean(raw.privateNotes,1000)};
}
export function publicStudent(s){if(!s)return null;return {id:s.id,name:s.name,status:s.status,tags:s.tags||[],created_at:s.created_at};}
export function coachPreferences(raw={}){
  const maxSets=raw.maxSets??3,minRir=raw.minRir??3;
  if(!Number.isInteger(maxSets)||maxSets<1||maxSets>4||!Number.isInteger(minRir)||minRir<1||minRir>5)fail('Confira os limites de séries e esforço.');
  const ids=key=>{const list=raw[key]||[];if(!Array.isArray(list)||list.length>62||list.some(id=>!CATALOG_BY_ID.has(id)))fail('Há exercícios desconhecidos nas preferências.');return [...new Set(list)];};
  return {maxSets,minRir,excludedExerciseIds:ids('excludedExerciseIds'),preferredExerciseIds:ids('preferredExerciseIds'),style:['conservative','balanced'].includes(raw.style)?raw.style:'conservative'};
}
export function historySummary(items=[],assessment){
  const rows=items.filter(i=>i.kind==='session').map(i=>({...i.data,completedAt:i.created_at})).sort((a,b)=>new Date(b.completedAt)-new Date(a.completedAt)).slice(0,30);
  const painReports=rows.filter(x=>x.pain).length;
  return {sessionsRecorded:rows.length,painReports,techniqueConcerns:rows.filter(x=>x.techniqueOk===false).length,meanRpe:rows.length?Math.round(rows.reduce((n,l)=>n+l.sessionRpe,0)/rows.length*10)/10:null,latestExposure:rows[0]?.completedAt||null,
    exercises:CATALOG.filter(e=>rows.some(l=>l.entries?.some(x=>x.exerciseId===e.id))).slice(0,30).map(e=>{const records=rows.flatMap(l=>l.entries.filter(x=>x.exerciseId===e.id));return {exerciseId:e.id,exposures:records.length,lastSets:records[0]?.sets||[]};})};
}
export function studioProposal(assessment,preferences={},items=[],options={}){
  const prefs=coachPreferences(preferences),screen=screeningDecision(assessment);
  const history=historySummary(items,assessment);
  const unresolved=historySummary(options.historyReviewedAt?items.filter(i=>new Date(i.created_at)>new Date(options.historyReviewedAt)):items,assessment);
  if(unresolved.painReports||unresolved.techniqueConcerns)throw new DomainError('history_review','Há relato recente de dor ou dificuldade de execução. Revise o histórico e registre a decisão antes de gerar.',422);
  const plan=createProposal(assessment,{clearance:options.clearance===true,restrictions:prefs,now:options.now||new Date()});
  const allowed=new Set(eligibleCatalog(assessment,prefs).map(e=>e.id));
  for(const w of plan.weeks)for(const s of w.sessions)for(const x of s.exercises){
    const original=CATALOG_BY_ID.get(x.exerciseId);
    const replacement=prefs.preferredExerciseIds.map(id=>CATALOG_BY_ID.get(id)).find(e=>allowed.has(e.id)&&e.pattern===original.pattern&&e.unit===original.unit&&e.laterality===original.laterality&&!s.exercises.some(y=>y.exerciseId===e.id));
    if(replacement)x.exerciseId=replacement.id;
  }
  let errors=validatePlan(plan,assessment,{restrictions:prefs});
  if(errors.length)return {plan:createProposal(assessment,{clearance:options.clearance===true,restrictions:prefs,now:options.now||new Date()}),history,preferences:prefs};
  plan.source='professional_template';plan.status='pending_review';
  plan.rationale=`Proposta a partir da avaliação, das preferências do professor e de ${history.sessionsRecorded} sessões registradas. Limites de programação conservadores; confirmar resposta e execução antes da liberação.`;
  return {plan,history,preferences:prefs};
}
export function metricResult(data){
  const result={};
  if(data.weightKg&&data.heightCm)result.bmi=Math.round(data.weightKg/(data.heightCm/100)**2*10)/10;
  const folds=data.skinfolds||{};
  const keys=['chest','midaxillary','triceps','subscapular','abdomen','suprailiac','thigh'];
  if(keys.every(k=>Number.isFinite(folds[k]))){
    result.skinfoldSumMm=keys.reduce((n,k)=>n+folds[k],0);
    if(data.protocol==='jp7'){
      const a=data.age,sum=result.skinfoldSumMm;
      if(!['male','female'].includes(data.equationSex)||!Number.isInteger(a)||a<18||a>(data.equationSex==='male'?61:55))fail('Jackson–Pollock 7 exige seleção da equação e idade dentro da amostra original (homens 18–61; mulheres 18–55).');
      const density=data.equationSex==='male'?1.112-.00043499*sum+.00000055*sum**2-.00028826*a:1.097-.00046971*sum+.00000056*sum**2-.00012828*a;
      const bf=495/density-450;if(!Number.isFinite(bf)||bf<2||bf>60)fail('O resultado estimado está fora do intervalo operacional. Confira as medidas e a adequação do protocolo.');
      result.bodyDensity=Math.round(density*100000)/100000;result.estimatedFatPct=Math.round(bf*10)/10;
      result.method='Jackson–Pollock 7 + Siri';result.warning='Estimativa indireta, dependente da técnica e adequação da equação. Não é diagnóstico. Cautela adicional para mulheres acima de 40 anos.';
    }
  }else if(data.protocol==='jp7')fail('Preencha as sete dobras em milímetros.');
  return result;
}
export function validateItem(kind,raw,{role='coach',assessment=null,restrictions={}}={}){
  if(!ITEM_TYPES.includes(kind)||!raw||typeof raw!=='object'||Array.isArray(raw))fail('Tipo de registro inválido.');
  const finite=(value,depth=0)=>{if(depth>15)fail('Registro muito complexo.');if(typeof value==='number'&&!Number.isFinite(value))fail('Há um número inválido no registro.');if(value&&typeof value==='object')for(const v of Object.values(value))finite(v,depth+1);};finite(raw);
  let d=clone(raw);
  if(role==='student'&&!STUDENT_WRITABLE.has(kind))throw new DomainError('forbidden','Esta ação pertence ao professor.',403);
  switch(kind){
    case 'assessment':{const a=normalizeAssessment(d.assessment||d),errors=validateAssessment(a);if(errors.length)fail('Confira a avaliação.',errors);return {assessment:a,review:{status:'pending',note:'',reviewedAt:null}};}
    case 'routine':{
      d={title:text(d.title,3,100,'o nome da rotina'),startsOn:date(d.startsOn,'o início'),endsOn:date(d.endsOn,'o término'),plan:d.plan,assessmentId:text(d.assessmentId,5,80,'a avaliação'),reviewNote:clean(d.reviewNote,1000),origin:['ai','professional_template','manual','copy'].includes(d.origin)?d.origin:'manual'};
      if(new Date(d.endsOn)<=new Date(d.startsOn)||new Date(d.endsOn)-new Date(d.startsOn)>366*864e5)fail('Confira a duração da rotina.');
      if(!assessment)fail('Associe uma avaliação atual à rotina.');
      const errors=validatePlan(d.plan,assessment,{restrictions,manual:d.origin==='manual'||(d.origin==='copy'&&d.plan?.source==='manual')});if(errors.length)fail('A rotina precisa de ajustes.',errors);
      return d;
    }
    case 'session':{
      text(d.routineId,5,80,'a rotina');date(d.performedAt,'a data');
      if(typeof d.pain!=='boolean'||typeof d.techniqueOk!=='boolean')fail('Informe dor e execução.');
      number(d.sessionRpe,1,10,'o esforço');number(d.durationMinutes,1,180,'a duração');
      d.notes=clean(d.notes,600);return d;
    }
    case 'measurement':{
      d.date=date(d.date,'a data');d.protocol=d.protocol||'raw';if(!['raw','jp7'].includes(d.protocol))fail('Protocolo inválido.');
      for(const [k,max]of [['weightKg',400],['heightCm',250],['age',100]])if(d[k]!==null&&d[k]!==undefined)number(d[k],k==='age'?18:1,max,k);
      for(const key of ['circumferences','skinfolds','tests']){if(!d[key])d[key]={};if(typeof d[key]!=='object'||Array.isArray(d[key])||Object.keys(d[key]).length>30)fail('Medidas inválidas.');for(const [k,v]of Object.entries(d[key])){if(!/^[a-zA-Z][\w]{0,40}$/.test(k))fail('Campo de medida inválido.');number(v,key==='tests'?0:1,key==='skinfolds'?80:key==='circumferences'?300:10000,k);}}
      d.notes=clean(d.notes,1000);d.result=metricResult(d);return d;
    }
    case 'message':return {text:text(d.text,1,2000,'a mensagem'),replyTo:clean(d.replyTo,80)};
    case 'appointment':{
      const start=date(d.startsAt,'o horário'),end=date(d.endsAt,'o término');if(new Date(end)<=new Date(start)||new Date(end)-new Date(start)>8*3600e3)fail('Confira o intervalo da aula.');
      if(!['scheduled','completed','cancelled'].includes(d.status||'scheduled'))fail('Status da aula inválido.');
      return {title:text(d.title,3,120,'o compromisso'),startsAt:start,endsAt:end,status:d.status||'scheduled',location:clean(d.location,200),notes:clean(d.notes,600)};
    }
    case 'invoice':{
      if(!Number.isInteger(d.amountCents)||d.amountCents<100||d.amountCents>10000000)fail('Confira o valor em centavos.');
      if(!['open','paid','cancelled'].includes(d.status||'open'))fail('Status da cobrança inválido.');
      return {title:text(d.title,3,100,'a descrição'),amountCents:d.amountCents,dueOn:date(d.dueOn,'o vencimento'),status:d.status||'open',checkoutUrl:httpsUrl(d.checkoutUrl),paymentMethod:clean(d.paymentMethod,30),paidAt:d.status==='paid'?date(d.paidAt,'o pagamento'):null,notes:clean(d.notes,500)};
    }
    case 'offer':{
      if(!Number.isInteger(d.amountCents)||d.amountCents<100)fail('Defina o valor da oferta.');
      if(!Number.isInteger(d.periodDays))fail('A validade da oferta deve ser um número inteiro de dias.');
      return {title:text(d.title,3,100,'o plano'),description:text(d.description,10,1000,'a descrição'),amountCents:d.amountCents,periodDays:number(d.periodDays,1,366,'a validade'),checkoutUrl:httpsUrl(d.checkoutUrl),features:Array.isArray(d.features)?d.features.slice(0,8).map(x=>text(x,2,150,'os benefícios')):[],imageUrl:httpsUrl(d.imageUrl),buttonText:clean(d.buttonText,60)||'Conhecer o plano'};
    }
    case 'form':{
      if(!Array.isArray(d.questions)||d.questions.length<1||d.questions.length>25)fail('Crie de 1 a 25 perguntas.');
      const seen=new Set();d.questions=d.questions.map((q,i)=>{const id=clean(q.id,40)||`q${i+1}`;if(seen.has(id)||!/^[a-zA-Z0-9_-]+$/.test(id))fail('Identificador de pergunta inválido.');seen.add(id);if(!['text','number','yesno'].includes(q.type))fail('Tipo de pergunta inválido.');return {id,label:text(q.label,3,200,'a pergunta'),type:q.type,required:q.required===true};});
      return {title:text(d.title,3,100,'o formulário'),questions:d.questions};
    }
    case 'submission':{text(d.formId,5,80,'o formulário');if(!d.answers||typeof d.answers!=='object'||Array.isArray(d.answers)||Object.keys(d.answers).length>25)fail('Respostas inválidas.');return {formId:d.formId,answers:d.answers};}
    case 'resource':{if(!['pdf','image'].includes(d.fileType))fail('Formato inválido.');return {title:text(d.title,3,100,'o documento'),fileType:d.fileType,mime:d.mime,size:number(d.size,1,1048576,'o tamanho'),storagePath:text(d.storagePath,5,260,'o arquivo'),consent:d.consent===true};}
    case 'exercise':{
      return {name:text(d.name,3,120,'o exercício'),pattern:text(d.pattern,2,50,'o padrão'),equipment:clean(d.equipment,160),cues:text(d.cues,10,2000,'as orientações'),videoUrl:httpsUrl(d.videoUrl),imageUrl:httpsUrl(d.imageUrl),status:'professional_only'};
    }
    case 'notification':return {title:text(d.title,3,120,'o título'),text:text(d.text,3,1000,'o aviso')};
  }
}
export function validateSubmission(data,form){
  const answers={};for(const q of form.questions){const v=data.answers[q.id];if(q.required&&(v===undefined||v===null||v===''))fail(`Responda: ${q.label}`);if(v===undefined||v===null||v==='')continue;if(q.type==='number')answers[q.id]=number(Number(v),-100000,100000,q.label);else if(q.type==='yesno'){if(!['sim','não'].includes(v))fail('Responda sim ou não.');answers[q.id]=v;}else answers[q.id]=text(v,0,1500,q.label);}
  return {formId:data.formId,answers};
}
export function financeSummary(items,now=new Date()){
  const rows=items.filter(x=>x.kind==='invoice'),sum=rs=>rs.reduce((s,x)=>s+x.data.amountCents,0);
  return {received:sum(rows.filter(x=>x.data.status==='paid')),open:sum(rows.filter(x=>x.data.status==='open')),overdue:sum(rows.filter(x=>x.data.status==='open'&&new Date(x.data.dueOn)<now)),count:rows.length};
}
export function upcomingNotices(students,items,now=new Date()){
  const result=[];for(const s of students.filter(s=>s.status==='active')){
    const own=items.filter(i=>i.student_id===s.id),sessions=own.filter(i=>i.kind==='session');
    const latest=sessions.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
    if(!latest||now-new Date(latest.created_at)>7*864e5)result.push({studentId:s.id,name:s.name,type:'attendance',text:latest?'Sem sessão registrada nos últimos 7 dias.':'Ainda não há sessão registrada.'});
    for(const r of own.filter(i=>i.kind==='routine'&&i.published&&new Date(i.data.endsOn)>now&&new Date(i.data.endsOn)-now<7*864e5))result.push({studentId:s.id,name:s.name,type:'renewal',text:'Rotina termina nos próximos 7 dias.'});
    if(own.some(i=>i.kind==='session'&&(i.data.pain||!i.data.techniqueOk)))result.push({studentId:s.id,name:s.name,type:'review',text:'Há feedback de dor ou dificuldade de execução para revisar.'});
  }return result;
}
export function sessionSummary(items,exerciseId){return items.filter(i=>i.kind==='session').sort((a,b)=>new Date(a.data.performedAt)-new Date(b.data.performedAt)).flatMap(i=>(i.data.entries||[]).filter(e=>e.exerciseId===exerciseId).map(e=>({date:i.data.performedAt,load:Math.max(...e.sets.map(s=>s.load)),reps:e.sets.reduce((n,s)=>n+s.reps,0),pain:i.data.pain})));}
export function routineVolume(routine){return weeklyVolume(routine.plan.weeks[0].sessions);}

export const PENDING_INVITE_KEY='base_studio_pending_invite';
export function clearPendingInvite(storage,location,history){
  storage.removeItem(PENDING_INVITE_KEY);
  if(location.hash.startsWith('#convite='))history.replaceState(null,'',location.pathname+location.search+'#inicio');
}
export async function resolvePendingInvite({invite,role,accept,clear}){
  if(!invite)return {message:'',accepted:false};
  if(role!=='unlinked'){clear();return {message:'',accepted:false};}
  try{await accept(invite);clear();return {message:'',accepted:true};}
  catch(error){if(!['invite_invalid','forbidden'].includes(error.code))throw error;clear();return {message:'Este convite não está mais válido. Confira o e-mail da sua conta e solicite um novo convite ao professor.',accepted:false};}
}

export function needsHistoryReview(items=[],assessmentRow){
  const approval=assessmentRow?.data?.review?.status==='approved',recorded=Date.parse(assessmentRow?.created_at),reviewed=Date.parse(assessmentRow?.data?.review?.reviewedAt);
  return items.some(row=>{if(row.kind!=='session'||(!row.data?.pain&&row.data?.techniqueOk!==false))return false;
    const at=Date.parse(row.created_at);
    return !approval||!Number.isFinite(recorded)||!Number.isFinite(reviewed)||!Number.isFinite(at)||recorded<=at||reviewed<recorded;
  });
}
