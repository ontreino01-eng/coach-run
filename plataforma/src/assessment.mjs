/** Entrada comum compatível com profile/scores/lesoes/parqAlert/tests do Base do Corre.
 * As notas são autorrelatos. Nenhum escore daqui representa diagnóstico ou risco validado.
 */
export const ASSESSMENT_VERSION = 'bt.assessment.1';
export const DAY_NAMES = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
export const EQUIPMENT = {
  bodyweight:'Peso do corpo / chão', chair:'Cadeira firme', wall:'Parede',
  dumbbell:'Halteres', barbell:'Barra e anilhas', rack:'Suporte com travas',
  bench:'Banco firme', band:'Elástico', band_anchor:'Ancoragem apropriada para elástico',
  cable:'Polia', pullup_bar:'Barra fixa apropriada', leg_press:'Leg press',
  leg_extension:'Cadeira extensora', leg_curl:'Mesa flexora deitada', seated_leg_curl:'Flexora sentada',
  chest_press:'Máquina de supino', row_machine:'Máquina de remada',
  pulldown:'Puxada alta', shoulder_press:'Máquina de desenvolvimento', calf_machine:'Máquina de panturrilha',incline_bench:'Banco inclinado',decline_bench:'Banco declinado',pec_deck:'Voador / peck deck',t_bar:'Cavalinho',ez_bar:'Barra W',preacher_bench:'Banco Scott',dip_machine:'Máquina de mergulho',hack_squat:'Hack squat',smith:'Smith',abductor_machine:'Cadeira abdutora',adductor_machine:'Cadeira adutora',ankle_strap:'Tornozeleira para polia',roman_bench:'Banco romano',step:'Degrau/step firme',box:'Caixa de salto apropriada',nordic_anchor:'Apoio apropriado para Nordic',trap_bar:'Trap bar',ab_wheel:'Roda abdominal',small_ball:'Bola pequena'
};
export class DomainError extends Error {
  constructor(code, message, status=400, details=[]) { super(message); this.code=code; this.status=status; this.details=details; }
}
const text=(x,max=500)=>typeof x==='string'?x.trim().slice(0,max):'';
const num=(x)=> x === '' || x === null || x === undefined ? NaN : Number(x);
const isTrue=x=>x===true||x==='sim';

export function normalizeAssessment(input={}) {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new DomainError('assessment_invalid','Avaliação inválida.');
  const p=input.profile||input;
  const ext=input.strength||{};
  const rawExp=ext.experience??p.experience??p['av-exp-muscu'];
  const experience=({nenhuma:'beginner',basica:'intermediate',avancada:'advanced',beginner:'beginner',intermediate:'intermediate',advanced:'advanced'})[rawExp]||'';
  const rawGoal=ext.goal??p.goal??p['av-objetivo'];
  const goal=({hipertrofia:'hypertrophy',forca:'strength',saude:'general',hypertrophy:'hypertrophy',strength:'strength',general:'general'})[rawGoal]||'';
  const rawDays=ext.days??p.days??p['av-dias-fortalecimento']??[];
  const days=Array.isArray(rawDays)?[...new Set(rawDays.map(Number))].sort((a,b)=>a-b):[];
  // Texto livre do app antigo não prova que cada aparelho está disponível.
  const rawEq=ext.equipment??p.equipment;
  const equipment=Array.isArray(rawEq)?[...new Set(['bodyweight',...rawEq.filter(k=>Object.hasOwn(EQUIPMENT,k))])]:['bodyweight'];
  const screening=input.screening||{};
  const legacyAlert=isTrue(input.parqAlert);
  const missingScreen=!['chestPain','fainting','unusualBreathlessness','medicalRestriction','injury','pregnancy'].every(k=>typeof screening[k]==='boolean');
  const pain=num(input.scores?.dor??p.pain??0);
  return {
    schemaVersion:ASSESSMENT_VERSION,
    specialty:'musculacao',
    profile:{
      nome:text(p.nome||p['av-nome'],100),
      age:num(p.age??p['av-idade']),
      experience, goal, days,
      minutes:num(ext.minutes??p.minutes??p['av-tempo-sessao']),
      equipment,
      environment:['home','gym'].includes(ext.environment??p.environment)?(ext.environment??p.environment):'home',
      sleep:['good','regular','poor'].includes(p.sleep)?p.sleep:({bom:'good',regular:'regular',ruim:'poor'})[p['av-sono']]||'regular',
      stress:num(p.stress??p['av-estresse']??5),
      otherActivityDays:num(p.otherActivityDays??p['av-dias-modalidade']??0),
      breakWeeks:num(p.breakWeeks??0),
      equipmentNotes:text(p['av-equipamentos']||p.equipmentNotes,500),
      notes:text(p.notes||p['av-observacoes'],600)
    },
    scores:{dor:Number.isFinite(pain)?pain:0,forca:optionalScore(input.scores?.forca),equil:optionalScore(input.scores?.equil),mobil:optionalScore(input.scores?.mobil)},
    lesoes:Array.isArray(input.lesoes)?input.lesoes.slice(0,12).map(x=>text(x,80)):[],
    parqAlert:legacyAlert,
    screening:{...Object.fromEntries(['chestPain','fainting','unusualBreathlessness','medicalRestriction','injury','pregnancy'].map(k=>[k,isTrue(screening[k])])),completed:!missingScreen},
    // Testes legados são preservados para histórico, sem definir intensidade da musculação.
    tests:safeTests(input.tests),
    consent:{healthData:input.consent?.healthData===true,aiProcessing:input.consent?.aiProcessing===true,version:'2026-10-27'},
    importedFrom:input.schemaVersion===ASSESSMENT_VERSION?'base-treino':input.profile?'legacy-compatible':'form'
  };
}
function optionalScore(x){const n=num(x);return Number.isFinite(n)&&n>=0&&n<=10?n:null;}
function safeTests(x){
  if(!x||typeof x!=='object'||Array.isArray(x))return {};
  return Object.fromEntries(Object.entries(x).filter(([k,v])=>/^[\w-]{1,45}$/.test(k)&&['string','number'].includes(typeof v)).slice(0,20).map(([k,v])=>[k,typeof v==='string'?v.slice(0,80):v]));
}
export function validateAssessment(a,{requireConsent=true}={}){
  const p=a.profile||{},errors=[];
  if(!p.nome||p.nome.length<2)errors.push('Informe como prefere ser chamado.');
  if(!Number.isInteger(p.age)||p.age<18||p.age>100)errors.push('Esta versão atende adultos a partir de 18 anos. Confira a idade.');
  if(!['beginner','intermediate','advanced'].includes(p.experience))errors.push('Informe sua experiência com musculação.');
  if(!['hypertrophy','strength','general'].includes(p.goal))errors.push('Escolha o objetivo da musculação; o objetivo de corrida não o substitui.');
  if(!Array.isArray(p.days)||p.days.length<2||p.days.length>6||p.days.some(d=>!Number.isInteger(d)||d<0||d>6))errors.push('Escolha de 2 a 6 dias diferentes para treinar.');
  if(![20,30,45,60,75].includes(p.minutes))errors.push('Escolha o tempo disponível por sessão.');
  if(!Number.isFinite(p.stress)||p.stress<0||p.stress>10)errors.push('Confira o estresse, de 0 a 10.');
  if(!Number.isInteger(p.otherActivityDays)||p.otherActivityDays<0||p.otherActivityDays>14)errors.push('Confira a frequência das outras atividades.');
  if(!Number.isFinite(p.breakWeeks)||p.breakWeeks<0||p.breakWeeks>520)errors.push('Confira o tempo sem treinar.');
  if(!Number.isFinite(a.scores?.dor)||a.scores.dor<0||a.scores.dor>10)errors.push('Confira a presença de dor.');
  if(!a.screening?.completed)errors.push('Complete as perguntas de saúde; dados importados não contam como respostas atuais.');
  if(requireConsent&&!a.consent?.healthData)errors.push('É necessário autorizar o tratamento dos dados da avaliação para este serviço.');
  return errors;
}
export function screeningDecision(a){
  const urgent=[];
  if(a.screening?.chestPain)urgent.push('dor/pressão no peito durante esforço');
  if(a.screening?.fainting)urgent.push('desmaio ou tontura importante');
  if(a.screening?.unusualBreathlessness)urgent.push('falta de ar desproporcional ou recente');
  if(urgent.length)return {status:'clinical_review',reasons:urgent,message:'Antes de iniciar um treino, procure avaliação de saúde. Se algum desses sintomas estiver acontecendo agora ou for intenso, busque atendimento imediato.'};
  const reasons=[];
  if(!a.screening?.completed)reasons.push('triagem incompleta');
  if(a.parqAlert)reasons.push('alerta na avaliação importada');
  if(a.screening?.medicalRestriction)reasons.push('restrição médica informada');
  if(a.screening?.injury||a.lesoes?.length)reasons.push('lesão, cirurgia ou limitação informada');
  if(a.screening?.pregnancy)reasons.push('gestação ou pós-parto informado');
  if(a.scores?.dor>0)reasons.push('dor atual informada');
  if(a.profile.age>=65)reasons.push('individualizar condições funcionais, equilíbrio e supervisão');
  return {status:reasons.length?'professional_review':'eligible',reasons,message:reasons.length?'Seu caso precisa de revisão do profissional antes da elaboração do plano.':'Dados suficientes para elaborar uma proposta de treinamento, sujeita à revisão do profissional.'};
}
export function aiProfile(a){
  // Sem nome, telefone, e-mail, texto livre de saúde ou testes identificáveis no provedor de IA.
  const p=a.profile;
  return {ageBand:p.age<40?'18-39':p.age<65?'40-64':'65+',experience:p.experience,goal:p.goal,days:p.days,minutes:p.minutes,equipment:p.equipment,environment:p.environment,sleep:p.sleep,stress:p.stress,otherActivityDays:p.otherActivityDays,breakWeeks:p.breakWeeks};
}
export function demoAssessment(){
  return normalizeAssessment({profile:{nome:'Pessoa de demonstração',age:34,experience:'beginner',goal:'hypertrophy',days:[1,3,5],minutes:45,equipment:['bodyweight','dumbbell','bench','chair','wall','band','band_anchor'],environment:'home',sleep:'regular',stress:5,otherActivityDays:0,breakWeeks:10},scores:{dor:0,forca:4,equil:5,mobil:5},screening:{chestPain:false,fainting:false,unusualBreathlessness:false,medicalRestriction:false,injury:false,pregnancy:false},consent:{healthData:true,aiProcessing:false}});
}
