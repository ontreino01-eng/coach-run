import {DomainError,normalizeAssessment,validateAssessment,screeningDecision,DAY_NAMES,EQUIPMENT} from './assessment.mjs';
import {CATALOG,CATALOG_BY_ID,MUSCLE_LABELS,PATTERN_LABELS} from './catalog.mjs';
import {createProposal,validatePlan,weeklyVolume,eligibleCatalog,progressionSuggestion} from './engine.mjs';

export const STUDIO_VERSION='base.studio.2.0';
export const ITEM_TYPES=['assessment','routine','session','measurement','message','appointment','invoice','offer','form','submission','resource','exercise','notification','cycle_followup'];
export const PRIVATE_TYPES=new Set(['exercise','form']);
export const STUDENT_WRITABLE=new Set(['assessment','session','message','submission','cycle_followup']);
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
  const ids=key=>{const list=raw[key]||[];if(!Array.isArray(list)||list.length>CATALOG.length||list.some(id=>!CATALOG_BY_ID.has(id)))fail('Há exercícios desconhecidos nas preferências.');return [...new Set(list)];};
  return {maxSets,minRir,excludedExerciseIds:ids('excludedExerciseIds'),preferredExerciseIds:ids('preferredExerciseIds'),style:['conservative','balanced'].includes(raw.style)?raw.style:'conservative'};
}
export function historySummary(items=[],assessment){
  const rows=items.filter(i=>i.kind==='session').map(i=>({...i.data,completedAt:i.created_at})).sort((a,b)=>new Date(b.completedAt)-new Date(a.completedAt)).slice(0,30);
  const painReports=rows.filter(x=>x.pain).length;
  return {sessionsRecorded:rows.length,painReports,techniqueConcerns:rows.filter(x=>x.techniqueOk===false).length,meanRpe:rows.length?Math.round(rows.reduce((n,l)=>n+l.sessionRpe,0)/rows.length*10)/10:null,latestExposure:rows[0]?.completedAt||null,
    exercises:CATALOG.filter(e=>rows.some(l=>l.entries?.some(x=>x.exerciseId===e.id&&!x.skipped&&x.sets?.some(s=>s.reps>0)))).slice(0,30).map(e=>{const records=rows.flatMap(l=>(l.entries||[]).filter(x=>x.exerciseId===e.id&&!x.skipped&&x.sets?.some(s=>s.reps>0)));return {exerciseId:e.id,exposures:records.length,lastSets:records[0]?.sets?.filter(s=>s.reps>0)||[]};})};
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
export function validateItem(kind,raw,{role='coach',assessment=null,restrictions={},custom=[]}={}){
  if(!ITEM_TYPES.includes(kind)||!raw||typeof raw!=='object'||Array.isArray(raw))fail('Tipo de registro inválido.');
  const finite=(value,depth=0)=>{if(depth>15)fail('Registro muito complexo.');if(typeof value==='number'&&!Number.isFinite(value))fail('Há um número inválido no registro.');if(value&&typeof value==='object')for(const v of Object.values(value))finite(v,depth+1);};finite(raw);
  let d=clone(raw);
  if(role==='student'&&!STUDENT_WRITABLE.has(kind))throw new DomainError('forbidden','Esta ação pertence ao professor.',403);
  switch(kind){
    case 'assessment':{const a=normalizeAssessment(d.assessment||d);if(d.cycle)a.consent.aiProcessing=false;const errors=validateAssessment(a);if(errors.length)fail('Confira a avaliação.',errors);return {assessment:a,review:{status:'pending',note:'',reviewedAt:null},...(d.cycle?{cycle:validateCycleAssessment(d.cycle,a,role)}:{})};}
    case 'cycle_followup':return validateCycleFollowup(d,role);
    case 'routine':{
      d={title:text(d.title,3,100,'o nome da rotina'),startsOn:date(d.startsOn,'o início'),endsOn:date(d.endsOn,'o término'),plan:d.plan,assessmentId:text(d.assessmentId,5,80,'a avaliação'),reviewNote:clean(d.reviewNote,1000),origin:['ai','professional_template','manual','copy'].includes(d.origin)?d.origin:'manual'};
      if(new Date(d.endsOn)<=new Date(d.startsOn)||new Date(d.endsOn)-new Date(d.startsOn)>366*864e5)fail('Confira a duração da rotina.');
      if(!assessment)fail('Associe uma avaliação atual à rotina.');
      if(!d.plan||typeof d.plan!=='object'||Array.isArray(d.plan))fail('Confira o plano.');
      const manual=d.origin==='manual'||(d.origin==='copy'&&d.plan?.source==='manual');
      // Ignore any client-supplied custom exercise metadata: use only owner-scoped rows passed by server.
      const used=new Set((d.plan?.weeks||[]).flatMap(w=>(w.sessions||[]).flatMap(s=>(s.exercises||[]).map(x=>x.exerciseId))));
      d.plan.customExercises=manual?custom.filter(e=>used.has(e.id)):[];
      const errors=validatePlan(d.plan,assessment,{restrictions,manual,custom:d.plan.customExercises});if(errors.length)fail('A rotina precisa de ajustes.',errors);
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
    case 'resource':{if(!['pdf','image'].includes(d.fileType))fail('Formato inválido.');return {title:text(d.title,3,100,'o documento'),fileType:d.fileType,mime:d.mime,size:number(d.size,1,1048576,'o tamanho'),storagePath:text(d.storagePath,5,260,'o arquivo'),consent:d.consent===true,assessmentId:clean(d.assessmentId,80)};}
    case 'exercise':{
      const name=text(d.name,3,120,'o exercício'),pattern=d.pattern;
      if(!Object.hasOwn(PATTERN_LABELS,pattern)||!Object.hasOwn(MUSCLE_LABELS,d.primary)||!Array.isArray(d.equipment)||!d.equipment.length||d.equipment.some(x=>!Object.hasOwn(EQUIPMENT,x)))fail('Informe grupo, padrão e equipamentos válidos.');
      if(!['reps','seconds','meters'].includes(d.unit)||!['bilateral','per_side'].includes(d.laterality)||!Number.isInteger(d.level)||d.level<0||d.level>2)fail('Informe unidade, lateralidade e dificuldade.');
      const videoUrl=httpsUrl(d.videoUrl);let video=null;
      if(videoUrl){const u=new URL(videoUrl),id=u.hostname==='youtu.be'?u.pathname.slice(1):['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)?u.searchParams.get('v')||u.pathname.match(/^\/(?:shorts|embed)\/([^/]+)$/)?.[1]:null;if(!/^[A-Za-z0-9_-]{11}$/.test(id||'')||d.mediaAuthorized!==true)fail('Vídeo precisa ser um link YouTube válido e autorizado.');video={youtubeId:id};}
      return {name,pattern,primary:[d.primary],secondary:[],equipment:[...new Set(d.equipment)],steps:text(d.cues,10,2000,'as orientações').split('\n').filter(Boolean),cues:[],level:d.level,unit:d.unit,laterality:d.laterality,video,status:'ready'};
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
export function historicalExercise(row,id){
 return (row?.data?.customExercises||[]).find(e=>e.id===id)||CATALOG_BY_ID.get(id)||null;
}
export function sessionSummary(items,exerciseId){return items.filter(i=>i.kind==='session').sort((a,b)=>new Date(a.data.performedAt)-new Date(b.data.performedAt)).flatMap(i=>(i.data.entries||[]).filter(e=>e.exerciseId===exerciseId&&!e.skipped&&e.sets?.some(s=>s.reps>0)).map(e=>({date:i.data.performedAt,load:Math.max(...e.sets.filter(s=>s.reps>0).map(s=>s.load)),reps:e.sets.filter(s=>s.reps>0).reduce((n,s)=>n+s.reps,0),pain:i.data.pain,name:historicalExercise(i,e.exerciseId)?.name||'Exercício próprio (ficha indisponível)'})));}
export function sessionEntriesFromForm(session,form){
 const getNum=k=>{const raw=form.get(k);if(raw===null||raw===undefined||String(raw).trim()==='')throw new DomainError('log_missing','Preencha os valores das séries marcadas como realizadas.');const n=Number(raw);if(!Number.isFinite(n))throw new DomainError('log_missing','Informe valores válidos.');return n;};
 return session.exercises.map((x,ei)=>{
  const skipped=form.has(`skipped_${ei}`),sets=[];
  for(let si=0;si<x.sets;si++)if(form.has(`performed_${ei}_${si}`)){
   if(skipped)throw new DomainError('log_conflict','Um exercício não realizado não pode ter séries marcadas.');
   const reps=getNum(`reps_${ei}_${si}`);if(reps<=0)throw new DomainError('log_missing','Quantidade realizada precisa ser maior que zero.');
   sets.push({setNumber:si+1,reps,load:getNum(`load_${ei}_${si}`),rir:x.rir===null?null:getNum(`rir_${ei}_${si}`)});
  }
  if(!skipped&&!sets.length)throw new DomainError('log_missing','Marque as séries que realizou ou indique exercício não realizado.');
  return {exerciseId:x.exerciseId,skipped,sets};
 });
}
export function checkCustomExerciseEdit(oldItem,newData){
 if(!oldItem||oldItem.data?.status!=='ready')return;
 const old=oldItem.data;
 const keys=['pattern','level','unit','laterality','primary','equipment'];
 const normalized=v=>Array.isArray(v)?JSON.stringify([...v].sort()):JSON.stringify(v);
 if(keys.some(k=>normalized(old[k])!==normalized(newData[k])))throw new DomainError('exercise_identity_changed','Mudança de grupo, equipamento, padrão, nível ou unidade exige cadastrar um novo exercício para preservar o histórico.',409);
}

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
  return items.some(row=>{if(!['session','cycle_followup'].includes(row.kind)||(!row.data?.pain&&row.data?.techniqueOk!==false&&row.data?.techniqueConcern!==true))return false;
    const at=Date.parse(row.created_at),rawPerformed=row.kind==='session'?row.data.performedAt:row.data.day,performed=Date.parse(rawPerformed);
    const reportDay=row.kind==='cycle_followup'&&row.data.day?row.data.day:Number.isFinite(performed)?cycleToday(new Date(performed)):Number.isFinite(at)?cycleToday(new Date(at)):'';
    const actualAssessmentDay=assessmentRow?.data?.cycle?.day||(Number.isFinite(recorded)?cycleToday(new Date(recorded)):'');
    return !actualAssessmentDay||!reportDay||actualAssessmentDay<reportDay||!approval||!Number.isFinite(recorded)||!Number.isFinite(reviewed)||!Number.isFinite(at)||recorded<=at||reviewed<recorded;
  });
}

// Avaliação de acompanhamento: entradas manuais, sem inferência de resultado.
export const CYCLE_PHASES={initial:'Avaliação inicial',day30:'Revisão do dia 30',day60:'Reavaliação do dia 60',weekly:'Check-in semanal'};
export const CIRCLE_FIELDS=[['chest','Tórax'],['waist','Cintura'],['abdomen','Abdômen'],['hip','Quadril'],['armR','Braço direito'],['armL','Braço esquerdo'],['forearmR','Antebraço direito'],['forearmL','Antebraço esquerdo'],['thighR','Coxa direita'],['thighL','Coxa esquerda'],['calfR','Panturrilha direita'],['calfL','Panturrilha esquerda']];
export const FOLD_FIELDS=[['chest','Peitoral'],['midaxillary','Axilar média'],['triceps','Tríceps'],['subscapular','Subescapular'],['abdomen','Abdominal'],['suprailiac','Suprailíaca'],['thigh','Coxa']];
export const CYCLE_BLOCKS=['context','composition','performance','parecer'];
const MID_UNITS=['kg','repetições','segundos','metros','cm','graus'];
const optNum=(x,min,max,label)=>x===null||x===undefined?null:number(x,min,max,label);
const isoDay=x=>{if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)fail('Informe uma data válida.');return x;};
export function cycleToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=k=>parts.find(p=>p.type===k).value;return get('year')+'-'+get('month')+'-'+get('day');
}
export function cycleOffset(day,baseline){return Math.round((Date.parse(isoDay(day))-Date.parse(isoDay(baseline)))/864e5);}
const cycleScheduleFields=(raw,role)=>{
 if(raw.offSchedule===true&&role!=='coach')throw new DomainError('forbidden','Somente o professor pode justificar uma etapa fora do período.',403);
 const offSchedule=raw.offSchedule===true,offScheduleReason=offSchedule?text(raw.offScheduleReason,10,500,'a justificativa da alteração de data'):'';
 return {offSchedule,offScheduleReason};
};
export function cycleWindow(phase,week=1){
 if(phase==='day30')return {min:24,max:34,target:29,earliest:14};
 if(phase==='day60')return {min:54,max:64,target:59,earliest:44};
 if(phase==='weekly')return {min:(week-1)*7,max:week*7-1,target:(week-1)*7,earliest:(week-1)*7};
 return {min:0,max:0,target:0,earliest:0};
}
const unitCompare=x=>String(x||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
export function cycleMetrics(c){
  const m=c?.composition||{},out={};
  const add=(key,label,value,unit,conditions)=>{if(typeof value==='number'&&Number.isFinite(value))out[key]={label,value,unit,conditions};};
  add('weightKg','Peso',m.weightKg,'kg',m.conditions);
  add('heightCm','Altura',m.heightCm,'cm',m.conditions);
  for(const [k,label]of CIRCLE_FIELDS)add('circ.'+k,label,m.circumferences?.[k],'cm',m.conditions);
  for(const [k,label]of FOLD_FIELDS)add('fold.'+k,'Dobra '+label,m.skinfolds?.[k],'mm',m.conditions);
  add('estimatedFatPct','Gordura corporal estimada',m.result?.estimatedFatPct,'% (estimativa)',[m.conditions,m.protocol,m.equationSex].join('|'));
  for(const x of c?.performance||[]){
    const stable=[x.label,x.setup,x.metric,x.unit,x.unit==='kg'?'':x.loadKg,x.unit==='repetições'?'':x.reps,x.effortRpe].map(unitCompare).join('|');
    add('test.'+x.key,x.label+' · '+x.metric,x.value,x.unit,stable);
  }
  return out;
}
export function validateCycleAssessment(raw,a,role){
  if(role!=='coach')throw new DomainError('forbidden','A avaliação completa é responsabilidade do professor.',403);
  if(!['initial','day60'].includes(raw.phase))fail('Escolha a etapa inicial ou reavaliação.');
  const phase=raw.phase,day=isoDay(raw.day),baselineId=phase==='day60'?text(raw.baselineId,5,80,'a avaliação inicial'):null;
  const c=raw.composition||{},filter=(vals,allowed)=>Object.fromEntries(Object.entries(vals||{}).filter(([k])=>allowed.some(([id])=>id===k)));
  const m=validateItem('measurement',{date:day+'T12:00:00Z',protocol:c.protocol||'raw',equationSex:c.equationSex||'',age:a.profile.age,weightKg:c.weightKg??null,heightCm:c.heightCm??null,circumferences:filter(c.circumferences,CIRCLE_FIELDS),skinfolds:filter(c.skinfolds,FOLD_FIELDS),tests:{},notes:''});
  const conditions=clean(c.conditions,500);
  if((m.weightKg||m.heightCm||Object.keys(m.circumferences).length||Object.keys(m.skinfolds).length)&&conditions.length<5)fail('Informe as condições e o método das medidas físicas.');
  const performance=[];if(!Array.isArray(raw.performance)||raw.performance.length>3)fail('Registre até três testes individualizados.');
  const keys=new Set();
  for(const x of raw.performance){
    const key=text(x.key,1,40,'a identificação do teste');if(!/^[a-zA-Z0-9_-]+$/.test(key)||keys.has(key))fail('Identificador de teste inválido.');keys.add(key);
    if(!MID_UNITS.includes(x.unit))fail('Escolha a unidade do teste.');
    if(screeningDecision(a).status==='clinical_review')fail('O alerta clínico impede registrar testes nesta avaliação.');
    if(x.submax!==true)fail('Confirme que o teste não exigiu esforço máximo.');
    const min=x.unit==='graus'?-180:0,max=x.unit==='graus'?360:10000;
    const val=number(x.value,min,max,'o resultado do teste');
    const effortRpe=optNum(x.effortRpe,0,9,'o esforço (0–9)');
    performance.push({key,label:text(x.label,2,100,'o movimento/teste'),setup:text(x.setup,5,350,'as condições e a montagem do teste'),metric:text(x.metric,2,80,'o indicador medido'),unit:x.unit,value:val,loadKg:optNum(x.loadKg,0,1000,'a carga'),reps:optNum(x.reps,0,1000,'as repetições'),effortRpe,submax:true});
  }
  const omittedReason=clean(raw.omittedReason,500);if(performance.length<2&&omittedReason.length<5)fail('Registre 2–3 testes ou justifique por que não foram realizados.');
  const ctx=raw.context||{},parecer=raw.parecer||{};
  const data={schema:'bc.cycle.1',phase,day,baselineId,...cycleScheduleFields(raw,role),context:{goalText:text(ctx.goalText,3,500,'o objetivo do aluno'),trainingHistory:clean(ctx.trainingHistory,600),routine:clean(ctx.routine,600),sleepHours:optNum(ctx.sleepHours,0,24,'as horas de sono'),limitations:clean(ctx.limitations,600)},composition:{...m,conditions},performance,movementObservation:clean(raw.movementObservation,800),omittedReason,parecer:{priorities:text(parecer.priorities,3,1000,'as prioridades do treino'),objective60:text(parecer.objective60,3,700,'a meta de 60 dias'),nextSteps:text(parecer.nextSteps,3,1000,'o próximo passo'),privateNotes:clean(parecer.privateNotes,1000)},share:Array.isArray(raw.share)?[...new Set(raw.share.filter(k=>CYCLE_BLOCKS.includes(k)))]:[]};
  const available=cycleMetrics(data),selected=Array.isArray(raw.selectedIndicators)?[...new Set(raw.selectedIndicators)]:[];
  if(selected.length>35||selected.some(x=>typeof x!=='string'||!Object.hasOwn(available,x)))fail('Escolha indicadores efetivamente registrados.');
  data.selectedIndicators=selected;
  return data;
}
export function validateCycleFollowup(raw,role){
  if(!['day30','weekly'].includes(raw.phase)||role==='student'&&raw.phase!=='weekly')throw new DomainError('forbidden','Etapa exclusiva do professor.',403);
  const phase=raw.phase,planned=optNum(raw.planned,0,phase==='day30'?60:14,'os treinos previstos'),completed=optNum(raw.completed,0,phase==='day30'?60:14,'os treinos realizados');
  if([planned,completed].some(x=>x!==null&&!Number.isInteger(x)))fail('A frequência deve ser um número inteiro.');
  if(phase==='weekly'&&(!Number.isInteger(raw.week)||raw.week<1||raw.week>8))fail('Escolha a semana 1–8.');
  if(completed!==null&&planned!==null&&completed>planned)fail('Treinos realizados acima dos previstos. Confira o período.');
  return {schema:'bc.followup.1',phase,...cycleScheduleFields(raw,role),baselineId:text(raw.baselineId,5,80,'o ciclo'),day:isoDay(raw.day),week:phase==='weekly'?raw.week:null,planned,completed,sleep:clean(raw.sleep,100),pain:raw.pain===true,techniqueConcern:raw.techniqueConcern===true,notes:text(raw.notes,3,1000,'o relato de acompanhamento'),nextSteps:role==='coach'?clean(raw.nextSteps,1000):'',authorRole:role,share:role==='student'||raw.share===true};
}
export function projectCycleAssessment(c){
  const permitted=new Set(c.share||[]),out={schema:c.schema,phase:c.phase,day:c.day,baselineId:c.baselineId,offSchedule:c.offSchedule===true,share:[...permitted]};
  if(permitted.has('context'))out.context={goalText:c.context?.goalText||'',trainingHistory:c.context?.trainingHistory||'',routine:c.context?.routine||'',sleepHours:c.context?.sleepHours??null};
  if(permitted.has('composition'))out.composition=c.composition;
  if(permitted.has('performance')){out.performance=c.performance;out.movementObservation=c.movementObservation;out.omittedReason=c.omittedReason;}
  if(permitted.has('parecer'))out.parecer={priorities:c.parecer?.priorities||'',objective60:c.parecer?.objective60||'',nextSteps:c.parecer?.nextSteps||''};
  const metrics=cycleMetrics(out);out.selectedIndicators=(c.selectedIndicators||[]).filter(k=>Object.hasOwn(metrics,k));return out;
}
export function projectStudentItem(x){
  if(x.kind==='assessment'){
    if(x.data.cycle)return {...x,data:{cycle:projectCycleAssessment(x.data.cycle),review:{status:x.data.review?.status||'pending'}}};
    return {...x,data:{assessment:x.data.assessment,review:{status:x.data.review?.status||'pending'}}};
  }
  if(x.kind==='cycle_followup'){const {offScheduleReason,...safe}=x.data;return {...x,data:safe};}
  return x;
}
export function compareCycle(initial,final){
  if(!initial||initial.phase!=='initial'||!final||final.phase!=='day60')return [];
  const a=cycleMetrics(initial),b=cycleMetrics(final);
  return (initial.selectedIndicators||[]).filter(k=>Object.hasOwn(a,k)).map(k=>{
    const x=a[k],y=b[k],common={key:k,label:x.label,unit:x.unit,initial:x.value};
    if(!y)return {...common,final:null,finalUnit:null,delta:null,status:'not_recorded'};
    if(x.unit!==y.unit||!x.conditions||!y.conditions||unitCompare(x.conditions)!==unitCompare(y.conditions))return {...common,final:y.value,finalUnit:y.unit,delta:null,status:'incompatible'};
    return {...common,final:y.value,finalUnit:y.unit,delta:Math.round((y.value-x.value)*100)/100,status:'comparable'};
  });
}

export function checkCycleWrite(past,kind,data,existing,role,now=new Date()){
  if(kind==='assessment'&&role==='student'&&past.some(i=>i.kind==='assessment'&&i.data.cycle))throw new DomainError('coach_assessment_required','A avaliação deste ciclo é feita pelo professor. Registre seu check-in.',403);
  if(kind!=='cycle_followup'&&!(kind==='assessment'&&data.cycle))return;
  if(existing)throw new DomainError('history_protected','O histórico do ciclo não é reescrito.',409);
  const c=kind==='assessment'?data.cycle:data;
  if(c.day>cycleToday(now))throw new DomainError('cycle_date','Registre somente o que já aconteceu, no horário de Brasília.',422);
  if(c.phase==='initial'){
    const last=[...past].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).find(i=>i.kind==='assessment'&&i.data.cycle?.phase==='initial');
    const previousFinal=last&&past.find(i=>i.kind==='assessment'&&i.data.cycle?.phase==='day60'&&i.data.cycle.baselineId===last.id);
    if(last&&!previousFinal)throw new DomainError('cycle_open','Conclua o ciclo anterior antes de abrir outro.',409);
    if(previousFinal&&c.day<previousFinal.data.cycle.day)throw new DomainError('cycle_date','O novo ciclo não pode começar antes do encerramento anterior.',422);
  }else{
    const base=past.find(i=>i.id===c.baselineId&&i.kind==='assessment'&&i.data.cycle?.phase==='initial');
    if(!base)throw new DomainError('cycle_not_found','A avaliação inicial não pertence a este aluno.',422);
    const offset=cycleOffset(c.day,base.data.cycle.day),window=cycleWindow(c.phase,c.week);
    const outside=offset<window.min||offset>window.max;
    if(offset<window.earliest||outside&&(role!=='coach'||!c.offSchedule||clean(c.offScheduleReason,500).length<10))throw new DomainError('cycle_date','A data está fora do período desta etapa. Só o professor pode justificar um ajuste, respeitando o início e a data mínima.',422);
    if(c.phase==='day60'&&past.some(i=>i.kind==='cycle_followup'&&i.data.baselineId===base.id&&i.data.day>c.day))throw new DomainError('cycle_date','A reavaliação final não pode anteceder registros anteriores deste ciclo.',422);
    if(past.some(i=>i.kind==='assessment'&&i.data.cycle?.phase==='day60'&&i.data.cycle.baselineId===base.id))throw new DomainError('cycle_closed','O ciclo já foi concluído.',409);
    if(kind==='cycle_followup'&&past.some(i=>i.kind===kind&&i.data.baselineId===base.id&&i.data.phase===c.phase&&i.data.week===c.week&&(c.phase!=='weekly'||i.data.authorRole===c.authorRole)))throw new DomainError('cycle_duplicate','Esta etapa já foi registrada.',409);
  }
}

export function customCatalogFromItems(items=[]){
 return items.filter(i=>i.kind==='exercise'&&i.data.status==='ready'&&Array.isArray(i.data.primary)&&Array.isArray(i.data.equipment)&&Array.isArray(i.data.steps)).map(i=>({id:'custom_'+i.id,name:i.data.name,pattern:i.data.pattern,primary:i.data.primary,secondary:[],equipment:i.data.equipment,steps:i.data.steps,cues:[],level:i.data.level,unit:i.data.unit,laterality:i.data.laterality,video:i.data.video||null,evidenceIds:['E01'],groupSource:'personal'}));
}
const foldSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function searchExerciseCatalog(list,query='',group=''){
 const words=foldSearch(query).split(/\s+/).filter(Boolean);
 return list.filter(e=>(!group||group==='all'||group==='personal'&&e.groupSource==='personal'||e.primary.includes(group)||group==='plyometric'&&e.pattern==='plyometric'||group==='mobility'&&e.pattern==='mobility')&&words.every(q=>foldSearch([e.name,...(e.aliases||[]),PATTERN_LABELS[e.pattern],...e.primary.map(m=>MUSCLE_LABELS[m])].join(' ')).includes(q)));
}
