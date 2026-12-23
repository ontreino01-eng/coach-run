import {CATALOG,CATALOG_BY_ID} from './catalog.mjs';
import {DomainError,screeningDecision,validateAssessment} from './assessment.mjs';
import {EVIDENCE,EVIDENCE_VERSION} from './evidence.mjs';

export const ENGINE_VERSION='bt.engine.2026-10-27.1';
const LEVEL={beginner:0,intermediate:1,advanced:2};
const MUSCLE_CAP={beginner:12,intermediate:18,advanced:22};
export const RULES=Object.freeze({
  frequency:{evidence:['E01','E03','E07'],note:'Frequência respeita disponibilidade; começar com menos dias é decisão de produto, não limiar clínico.'},
  volume:{evidence:['E02','E24','E37'],note:'Tetos conservadores servem à revisão do plano e não definem volume ótimo individual.'},
  effort:{evidence:['E04','E05','E22','E25','E26'],note:'RIR é estimativa que precisa de familiarização; falha não é exigida.'},
  progression:{evidence:['E20','E21','E27','E40'],note:'Duas exposições estáveis antes de sugerir progressão é adaptação operacional.'},
  periodization:{evidence:['E01','E33','E38'],note:'Quatro semanas organizam a reavaliação; não demonstram superioridade de um modelo ou deload obrigatório.'},
  equipment:{evidence:['E17','E18','E28','E30'],note:'Filtragem exige recursos reais e ancoragem apropriada.'},
  time:{evidence:['E06','E31'],note:'Estimativa de duração usa tempos de execução e transição aproximados; não promete duração exata.'}
});

function safeClone(x){return JSON.parse(JSON.stringify(x));}
export function eligibleCatalog(a,restrictions={},custom=[],manual=false){
  const eq=new Set(a.profile.equipment),level=LEVEL[a.profile.experience];
  return [...CATALOG,...custom].filter(x=>(manual||!x.groupSource)&&x.level<=level && x.equipment.every(k=>eq.has(k)) && !restrictions.excludedExerciseIds?.includes(x.id) && !restrictions.excludedPatterns?.includes(x.pattern));
}
function chooseSpaced(days,count){
  if(days.length<=count)return [...days];
  const combos=[];
  const walk=(idx,chosen)=>{if(chosen.length===count){combos.push(chosen);return;}for(let j=idx;j<days.length;j++)walk(j+1,[...chosen,days[j]]);};walk(0,[]);
  const score=a=>Math.min(...a.map((d,i)=>((a[(i+1)%a.length]-d+7)%7)||7));
  return combos.sort((a,b)=>score(b)-score(a)||a.join('').localeCompare(b.join('')))[0];
}
export function scheduleFor(a){
  const max={beginner:3,intermediate:4,advanced:6}[a.profile.experience];
  const days=chooseSpaced(a.profile.days,Math.min(max,a.profile.days.length));
  const whole=['squat','hinge','horizontal_push','horizontal_pull','calf','trunk'];
  const upper=['horizontal_push','horizontal_pull','vertical_pull','vertical_push','elbow_flexion','elbow_extension'];
  const lower=['squat','hinge','knee_flexion','knee_extension','calf','trunk'];
  let layouts;
  if(days.length<=3)layouts=days.map(()=>whole);
  else if(days.length===4)layouts=[upper,lower,upper,lower];
  else if(days.length===5)layouts=[upper,lower,upper,lower,['lateral_raise','elbow_flexion','elbow_extension','trunk']];
  else layouts=[['horizontal_push','vertical_push','lateral_raise','elbow_extension'],['horizontal_pull','vertical_pull','elbow_flexion','trunk'],lower,['horizontal_push','vertical_push','lateral_raise','elbow_extension'],['horizontal_pull','vertical_pull','elbow_flexion','trunk'],lower];
  return days.map((day,index)=>({id:`s${index+1}`,day,label:days.length<=3?`Corpo inteiro ${index+1}`:layouts[index]===upper?`Superiores ${index<2?'A':'B'}`:layouts[index]===lower?`Inferiores ${index<2?'A':'B'}`:`Sessão ${index+1}`,patterns:layouts[index]}));
}
function pickExercise(pattern,pool,a,index){
  let choices=pool.filter(e=>e.pattern===pattern);
  if(!choices.length && pattern==='vertical_pull')choices=pool.filter(e=>e.pattern==='horizontal_pull');
  if(!choices.length && pattern==='vertical_push')choices=pool.filter(e=>e.pattern==='horizontal_push');
  if(!choices.length)return null;
  const preferred={squat:a.profile.environment==='gym'?['leg_press','bodyweight_squat','goblet_squat']:['goblet_squat','bodyweight_squat','sit_to_stand'],hinge:['dumbbell_rdl','hip_hinge'],horizontal_push:['machine_chest','dumbbell_floor_press','wall_pushup','knee_pushup','pushup'],horizontal_pull:['machine_row','seated_cable_row','dumbbell_row','band_row','standing_dumbbell_row'],calf:['machine_calf','calf_raise','seated_calf'],trunk:['dead_bug','bird_dog','knee_side_plank']};
  const ids=preferred[pattern]||[];
  choices.sort((x,y)=>((ids.indexOf(x.id)<0?100:ids.indexOf(x.id))-(ids.indexOf(y.id)<0?100:ids.indexOf(y.id)))||x.level-y.level||x.id.localeCompare(y.id));
  // Consistência no ciclo; uma variação de tronco entre sessões é intencional.
  return choices[pattern==='trunk'?index%Math.min(2,choices.length):0];
}
function prescription(ex,a){
  const advanced=a.profile.experience==='advanced',beginner=a.profile.experience==='beginner'||a.profile.breakWeeks>=8;
  const compound=['squat','hinge','horizontal_push','horizontal_pull','vertical_push','vertical_pull','lunge'].includes(ex.pattern);
  const heavy=a.profile.goal==='strength'&&!beginner&&compound;
  const sets=beginner?2:(a.profile.minutes<=30?2:3);
  return {exerciseId:ex.id,sets,repsMin:ex.unit==='seconds'?15:ex.unit==='meters'?15:heavy?5:ex.pattern==='calf'?10:8,repsMax:ex.unit==='seconds'?30:ex.unit==='meters'?30:heavy?8:ex.pattern==='calf'?20:12,rir:ex.unit!=='reps'?null:beginner?4:advanced&&a.profile.goal==='hypertrophy'?2:3,restSeconds:heavy?150:compound?120:90,evidenceIds:compound?['E01','E05','E08']:['E01','E06'],reason:'Padrão compatível com os recursos informados. Dose inicial a revisar conforme execução e registros.'};
}
export function exerciseById(id,custom=[]){return CATALOG_BY_ID.get(id)||custom.find(x=>x.id===id);}
export function estimateSessionMinutes(exercises,custom=[]){
  let seconds=300; // Aproximação para preparação e séries de familiarização.
  for(const item of exercises){
    const ex=exerciseById(item.exerciseId,custom);if(!ex)continue;
    const execution=(ex.unit==='seconds'?item.repsMax:ex.unit==='meters'?item.repsMax*1.5:item.repsMax*3.5)*(ex.laterality==='per_side'?2:1);
    seconds+=item.sets*execution+Math.max(0,item.sets-1)*item.restSeconds+60;
  }
  return Math.ceil(seconds/60);
}
export function weeklyVolume(sessions,custom=[]){
  const out={};
  for(const s of sessions)for(const item of s.exercises){
    const ex=exerciseById(item.exerciseId,custom);if(!ex||ex.pattern==='mobility')continue;
    for(const m of ex.primary)out[m]=(out[m]||0)+item.sets;
    for(const m of ex.secondary)out[m]=(out[m]||0)+item.sets*.5;
  }
  return Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Math.round(v*10)/10]));
}
export function constraintsFor(a,{restrictions={}}={}){
  const level=LEVEL[a.profile.experience],beginner=level===0||a.profile.breakWeeks>=8;
  return {level,maxSets:Math.min(beginner?3:4,restrictions.maxSets??4),minRir:Math.max(beginner?3:level===2?1:2,restrictions.minRir??1),maxRir:5,maxMuscleSets:MUSCLE_CAP[a.profile.experience],maxSessionMinutes:a.profile.minutes,maxExercises:a.profile.minutes<=20?4:a.profile.minutes<=30?5:8,restrictions};
}
export function createProposal(a,{cycle=1,now=new Date(),clearance=false,restrictions={}}={}){
  const errors=validateAssessment(a);if(errors.length)throw new DomainError('assessment_incomplete','Complete a avaliação antes do plano.',422,errors);
  const screen=screeningDecision(a);
  if(screen.status==='clinical_review')throw new DomainError('clinical_review',screen.message,422,screen.reasons);
  if(screen.status==='professional_review'&&!clearance)throw new DomainError('professional_review',screen.message,422,screen.reasons);
  const pool=eligibleCatalog(a,restrictions),schedule=scheduleFor(a),c=constraintsFor(a,{restrictions}),warnings=[];
  if(schedule.length<a.profile.days.length)warnings.push(`Foram usados ${schedule.length} dos ${a.profile.days.length} dias disponíveis para começar com uma rotina manejável.`);
  const sessions=schedule.map((slot,i)=>{
    const exercises=[];
    for(const pattern of slot.patterns){
      const ex=pickExercise(pattern,pool,a,i);
      if(!ex){
        if(['horizontal_pull','horizontal_push','squat','hinge'].includes(pattern))throw new DomainError('equipment_needed','Faltam recursos ou alternativas aprovadas para montar uma sessão equilibrada. Peça ajuste ao profissional.',422,[pattern]);
        warnings.push(`A sessão ${slot.id} não inclui ${pattern}: recurso/alternativa não informado.`);continue;
      }
      if(exercises.some(x=>x.exerciseId===ex.id))continue;
      const item=prescription(ex,a);item.sets=Math.min(item.sets,c.maxSets);if(item.rir!==null)item.rir=Math.max(item.rir,c.minRir);exercises.push(item);
    }
    // Remover acessórios antes de comprimir descanso. Nunca remover os quatro padrões básicos num corpo inteiro.
    while(estimateSessionMinutes(exercises)>a.profile.minutes||exercises.length>c.maxExercises){
      const removable=exercises.map((x,j)=>({j,pattern:CATALOG_BY_ID.get(x.exerciseId).pattern})).filter(x=>!['squat','hinge','horizontal_push','horizontal_pull'].includes(x.pattern));
      if(removable.length)exercises.splice(removable.at(-1).j,1);
      else {const reducible=[...exercises].reverse().find(x=>x.sets>1);if(!reducible)throw new DomainError('time_needed','O tempo informado precisa de ajuste profissional para esta seleção.',422);reducible.sets--;}
    }
    return {id:slot.id,day:slot.day,label:slot.label,exercises};
  });
  // Limitar dose agregada, incluindo 0,5 série de músculos secundários como estimativa operacional.
  for(let iteration=0;iteration<150;iteration++){
    const over=Object.entries(weeklyVolume(sessions)).find(([,v])=>v>c.maxMuscleSets);if(!over)break;
    const candidate=sessions.flatMap(s=>s.exercises).reverse().find(x=>x.sets>1&&[...CATALOG_BY_ID.get(x.exerciseId).primary,...CATALOG_BY_ID.get(x.exerciseId).secondary].includes(over[0]));
    if(!candidate)break;candidate.sets--;
  }
  const phases=['Familiarizar e observar','Repetir com consistência','Consolidar a execução','Revisar os registros'];
  const base={version:ENGINE_VERSION,evidenceVersion:EVIDENCE_VERSION,cycle,createdAt:now.toISOString(),durationDays:28,source:'deterministic_demo',status:'draft',rationale:'Ciclo de quatro semanas organizado a partir dos dias, recursos e experiência informados. O profissional revisa a proposta antes da liberação.',warnings:[...new Set(warnings)],rules: ['frequency','volume','effort','progression','periodization','equipment','time'],weeks:Array.from({length:4},(_,i)=>({number:i+1,focus:phases[i],note:i===3?'Reavaliar a resposta; reduzir volume apenas se necessário. Não há descarga obrigatória.':'A carga não aumenta automaticamente. Use técnica, esforço e recuperação como contexto.',sessions:safeClone(sessions)}))};
  const validation=validatePlan(base,a,{restrictions});if(validation.length)throw new DomainError('proposal_invalid','Proposta precisa de ajuste profissional.',422,validation);
  return base;
}
export function manualScheduleFor(a){return [...a.profile.days].sort((a,b)=>a-b).map((day,index)=>({id:`s${index+1}`,day,label:`Sessão ${index+1}`,exercises:[]}));}
export function createManualPlan(a,now=new Date()){
  return {version:ENGINE_VERSION,evidenceVersion:EVIDENCE_VERSION,cycle:1,createdAt:now.toISOString(),durationDays:28,source:'manual',status:'draft',rationale:'',warnings:[],rules:[],weeks:Array.from({length:4},(_,i)=>({number:i+1,focus:'Prescrição individual',note:'Siga a orientação do professor.',sessions:manualScheduleFor(a)}))};
}
export function validatePlan(plan,a,{restrictions={},manual=false,custom=[]}={}){
  const errors=[],c=constraintsFor(a,{restrictions}),pool=new Set(eligibleCatalog(a,restrictions,custom,manual).map(x=>x.id)),schedule=manual?manualScheduleFor(a):scheduleFor(a);
  if(!plan||!Array.isArray(plan.weeks)||plan.weeks.length!==4)return ['O ciclo precisa ter quatro semanas.'];
  if(typeof plan.rationale!=='string'||plan.rationale.length<10||plan.rationale.length>1200)errors.push('Justificativa inválida.');
  const allIds=new Set(EVIDENCE.map(x=>x.id));
  plan.weeks.forEach((week,i)=>{
    if(week.number!==i+1)errors.push('Ordem das semanas inválida.');
    if(typeof week.focus!=='string'||week.focus.length>160||typeof week.note!=='string'||week.note.length>700)errors.push('Texto de semana inválido.');
    if(!Array.isArray(week.sessions)||week.sessions.length!==schedule.length){errors.push(`Semana ${i+1}: quantidade de sessões inválida.`);return;}
    week.sessions.forEach((s,j)=>{
      if(!s||s.id!==schedule[j].id||s.day!==schedule[j].day)errors.push(`Semana ${i+1}: dias/identificação diferentes da disponibilidade.`);
      if(typeof s.label!=='string'||s.label.length>100)errors.push('Nome de sessão inválido.');
      if(!Array.isArray(s.exercises)||s.exercises.length<(manual?1:2)||s.exercises.length>c.maxExercises){errors.push('Número de exercícios fora dos limites.');return;}
      const seen=new Set();
      for(const x of s.exercises){
        const ex=exerciseById(x.exerciseId,custom);
        if(!ex||!pool.has(x.exerciseId)){errors.push(`Exercício indisponível ou incompatível: ${x.exerciseId}`);continue;}
        if(seen.has(ex.id))errors.push('Exercício duplicado na mesma sessão.');seen.add(ex.id);
        if(!Number.isInteger(x.sets)||x.sets<1||x.sets>c.maxSets)errors.push(`Séries fora do limite: ${ex.name}`);
        const minRep=manual?1:ex.unit==='reps'?5:10,maxRep=manual?ex.unit==='reps'?100:180:ex.unit==='reps'?20:45;
        if(!Number.isInteger(x.repsMin)||!Number.isInteger(x.repsMax)||x.repsMin<minRep||x.repsMax>maxRep||x.repsMax<x.repsMin)errors.push(`Faixa de repetições/tempo inválida: ${ex.name}`);
        if(ex.unit==='reps'?(!Number.isInteger(x.rir)||x.rir<c.minRir||x.rir>c.maxRir):x.rir!==null)errors.push(`Esforço fora do limite: ${ex.name}`);
        if(!Number.isInteger(x.restSeconds)||x.restSeconds<(manual?15:60)||x.restSeconds>(manual?600:240))errors.push(`Intervalo inválido: ${ex.name}`);
        if(x.targetLoadKg!==undefined&&x.targetLoadKg!==null&&(!Number.isFinite(x.targetLoadKg)||x.targetLoadKg<0||x.targetLoadKg>600))errors.push('Carga indicada inválida.');
        if(!Array.isArray(x.evidenceIds)||x.evidenceIds.length<1||x.evidenceIds.some(id=>!allIds.has(id)))errors.push('Referência científica desconhecida.');
        if(typeof x.reason!=='string'||x.reason.length<5||x.reason.length>400)errors.push('Explicação de exercício inválida.');
      }
      if(!manual&&schedule.length<=3){
        const patterns=s.exercises.map(x=>CATALOG_BY_ID.get(x.exerciseId)?.pattern);
        for(const required of ['squat','hinge','horizontal_push','horizontal_pull'])if(!patterns.includes(required))errors.push(`Padrão básico ausente: ${required}`);
      }
      else if(!manual){
        const patterns=s.exercises.map(x=>CATALOG_BY_ID.get(x.exerciseId)?.pattern);
        for(const required of ['squat','hinge','horizontal_push','horizontal_pull'])if(schedule[j].patterns.includes(required)&&!patterns.includes(required))errors.push(`Padrão da divisão ausente: ${required}`);
      }
      if(estimateSessionMinutes(s.exercises,custom)>c.maxSessionMinutes)errors.push(`Sessão acima do tempo estimado: semana ${i+1}, ${s.id}.`);
    });
    for(const [muscle,sets]of Object.entries(weeklyVolume(week.sessions,custom)))if(sets>c.maxMuscleSets)errors.push(`Volume acima do teto de revisão em ${muscle}: ${sets}.`);
    const weekPatterns=week.sessions.flatMap(s=>s.exercises.map(x=>CATALOG_BY_ID.get(x.exerciseId)?.pattern));
    for(const p of ['squat','hinge','horizontal_push','horizontal_pull'])if(!manual&&!weekPatterns.includes(p))errors.push(`Padrão básico ausente na semana: ${p}`);
  });
  return [...new Set(errors)];
}
export function modelPlanToDomain(raw,assessment,base,options={}){
  // Status, autorizações, origem, versão e datas jamais vêm da resposta do modelo.
  const result={...base,rationale:raw.rationale,weeks:raw.weeks,source:'ai',status:'pending_review'};
  const errors=validatePlan(result,assessment,options);if(errors.length)throw new DomainError('ai_plan_rejected','A proposta da IA não passou pela validação e não foi liberada.',422,errors);
  return result;
}
export function progressionSuggestion(item,logs=[]){
  const relevant=logs.filter(l=>l.completed===true&&l.entries?.some(e=>e.exerciseId===item.exerciseId)).sort((a,b)=>new Date(b.completedAt)-new Date(a.completedAt)).slice(0,2);
  if(relevant.some(l=>l.pain===true||l.techniqueOk===false))return {action:'review',text:'Não aumente a carga. Interrompa o exercício doloroso e converse com o profissional para ajustar a sessão.',evidenceIds:['E01','E20']};
  if(relevant.length<2)return {action:'observe',text:'Registre mais de uma exposição com boa execução antes de considerar progressão.',evidenceIds:['E20','E21']};
  const stable=relevant.every(l=>{const e=l.entries.find(e=>e.exerciseId===item.exerciseId);return e&&e.sets.length>=item.sets&&e.sets.every(s=>s.reps>=item.repsMax&&(item.rir===null||s.rir>=item.rir));});
  return stable?{action:'consider_increase',text:'Se a execução e a recuperação continuam boas, considere o menor aumento de carga disponível e retorne ao início da faixa. Para peso corporal, peça uma progressão de dificuldade.',evidenceIds:['E20','E21','E27']}:{action:'maintain',text:'Mantenha a carga enquanto consolida a faixa de repetições e o esforço previsto.',evidenceIds:['E20','E21']};
}
export function validateSessionLog(input,plan){
  const errors=[],week=plan.weeks?.find(w=>w.number===input.week),session=week?.sessions.find(s=>s.id===input.sessionId);
  if(!session)return ['Sessão não pertence ao plano.'];
  if(typeof input.pain!=='boolean'||typeof input.techniqueOk!=='boolean')errors.push('Responda sobre dor e execução.');
  if(!Number.isInteger(input.sessionRpe)||input.sessionRpe<1||input.sessionRpe>10)errors.push('Esforço da sessão deve ser de 1 a 10.');
  if(!Number.isInteger(input.durationMinutes)||input.durationMinutes<1||input.durationMinutes>180)errors.push('Confira a duração registrada.');
  if(typeof input.notes!=='string'||input.notes.length>600)errors.push('Observação muito longa.');
  if(!Array.isArray(input.entries)||input.entries.length!==session.exercises.length)return [...errors,'Registre os exercícios da sessão.'];
  const seen=new Set();let performedCount=0;
  for(const e of input.entries){
    const prescribed=session.exercises.find(x=>x.exerciseId===e.exerciseId);
    if(!prescribed||seen.has(e.exerciseId)){errors.push('Exercício repetido ou fora da sessão.');continue;}seen.add(e.exerciseId);
    if(e.skipped===true){if(!Array.isArray(e.sets)||e.sets.length!==0)errors.push('Exercício não realizado não pode ter séries preenchidas.');continue;}
    if(!Array.isArray(e.sets)||e.sets.length<1||e.sets.length>prescribed.sets){errors.push('Quantidade de séries inválida.');continue;}
    performedCount+=e.sets.length;const numbered=e.sets.some(s=>s.setNumber!==undefined),seenSet=new Set();
    for(const s of e.sets){
      if(numbered&&(!Number.isInteger(s.setNumber)||s.setNumber<1||s.setNumber>prescribed.sets||seenSet.has(s.setNumber)))errors.push('Número de série inválido ou repetido.');seenSet.add(s.setNumber);
      const definition=exerciseById(e.exerciseId,plan.customExercises||[]);if(!definition){errors.push('Exercício desconhecido no treino publicado.');continue;}const repsUnit=definition.unit==='reps';
      if(!Number.isFinite(s.reps)||s.reps<=0||s.reps>200||!Number.isFinite(s.load)||s.load<0||s.load>600||(repsUnit?(!Number.isInteger(s.rir)||s.rir<0||s.rir>10):s.rir!==null))errors.push('Valores de série inválidos.');
    }
  }
  if(!performedCount&&!input.pain&&input.techniqueOk!==false)errors.push('Registre pelo menos uma série realizada; se interrompeu por dor ou dificuldade, informe isso.');
  return [...new Set(errors)];
}
export function cycleCanAdvance(plan,logs,latestAssessmentDate,now=new Date()){
  if(!plan)return {ok:true,reason:''};
  const start=plan.startedAt||plan.createdAt;
  const ageDays=(now-new Date(start))/86400000;
  if(ageDays<28)return {ok:false,reason:'O ciclo atual ainda não completou 28 dias. Peça ajuste ao profissional se precisar mudar o treino antes.'};
  if(!latestAssessmentDate||new Date(latestAssessmentDate)<=new Date(start))return {ok:false,reason:'Atualize a avaliação antes do próximo ciclo.'};
  if(!logs.some(x=>x.completed))return {ok:false,reason:'Ainda não há sessões registradas. Converse com o profissional para ajustar o início.'};
  if(logs.some(x=>x.pain))return {ok:false,reason:'Há relato de dor neste ciclo. O profissional precisa revisar antes de continuar.'};
  return {ok:true,reason:''};
}

const exerciseSchema={type:'object',additionalProperties:false,properties:{exerciseId:{type:'string'},sets:{type:'integer'},repsMin:{type:'integer'},repsMax:{type:'integer'},rir:{type:['integer','null']},restSeconds:{type:'integer'},evidenceIds:{type:'array',items:{type:'string',enum:EVIDENCE.map(x=>x.id)}},reason:{type:'string'}},required:['exerciseId','sets','repsMin','repsMax','rir','restSeconds','evidenceIds','reason']};
export const AI_PLAN_SCHEMA={type:'object',additionalProperties:false,properties:{rationale:{type:'string'},weeks:{type:'array',items:{type:'object',additionalProperties:false,properties:{number:{type:'integer'},focus:{type:'string'},note:{type:'string'},sessions:{type:'array',items:{type:'object',additionalProperties:false,properties:{id:{type:'string'},day:{type:'integer'},label:{type:'string'},exercises:{type:'array',items:exerciseSchema}},required:['id','day','label','exercises']}}},required:['number','focus','note','sessions']}}},required:['rationale','weeks']};
