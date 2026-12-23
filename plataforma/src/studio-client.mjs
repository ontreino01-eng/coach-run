import {CONFIG} from '../config.public.mjs';
import {api,auth} from './client.mjs';
import {DomainError,demoAssessment,normalizeAssessment,screeningDecision} from './assessment.mjs';
import {createProposal,validateSessionLog} from './engine.mjs';
import {uid,clone,studentInput,publicStudent,coachPreferences,validateItem,validateSubmission,studioProposal,needsHistoryReview,projectStudentItem,checkCycleWrite,CYCLE_BLOCKS,customCatalogFromItems,checkCustomExerciseEdit} from './studio-core.mjs';

const KEY='base_studio_demo_v2',COACH='33333333-3333-4333-8333-333333333333';
const now=()=>new Date().toISOString();
let memory;
function storage(){try{return localStorage;}catch{return null;}}
function fixtures(){
  const s1=uid(),s2=uid(),a1=uid(),a2=uid(),date=now(),a=demoAssessment(),b=demoAssessment();
  a.profile.nome='Marina · exemplo';b.profile.nome='André · exemplo';b.profile.goal='strength';b.profile.experience='intermediate';b.profile.minutes=60;
  const row=(kind,data,studentId=s1,published=true,id=uid())=>({id,coach_id:COACH,student_id:studentId,kind,data,published,version:1,created_by:COACH,created_at:date,updated_at:date});
  const plan=createProposal(a),routineId=uid();plan.status='approved';
  return {version:2,students:[{id:s1,coach_id:COACH,user_id:uid(),name:a.profile.nome,email:'marina@example.test',phone:'',status:'active',tags:['Musculação'],privateNotes:'Cadastro fictício para explorar a plataforma.',version:1,created_at:date},{id:s2,coach_id:COACH,user_id:null,name:b.profile.nome,email:'andre@example.test',phone:'',status:'active',tags:['Consultoria'],privateNotes:'Exemplo sem acesso vinculado.',version:1,created_at:date}],
    items:[row('assessment',{assessment:a,review:{status:'approved',note:'Dados fictícios revisados para demonstração.'}},s1,true,a1),row('assessment',{assessment:b,review:{status:'pending',note:''}},s2,true,a2),row('routine',{title:'Ciclo inicial · exemplo',assessmentId:a1,startsOn:date,endsOn:new Date(Date.now()+28*864e5).toISOString(),plan,origin:'professional_template',reviewNote:'Exemplo fictício para testar a navegação.'},s1,true,routineId),
      row('notification',{title:'Bem-vindo à sua base',text:'Aqui você consulta seu treino e conversa com o professor.'}),
      row('measurement',{date,weightKg:68,heightCm:166,protocol:'raw',circumferences:{waist:78},skinfolds:{},tests:{},result:{bmi:24.7},notes:'Exemplo fictício, sem resultado de aluno real.'}),
      row('invoice',{title:'Consultoria · exemplo',amountCents:5000,dueOn:new Date(Date.now()+5*864e5).toISOString(),status:'open',checkoutUrl:'',paidAt:null,paymentMethod:'',notes:'Demonstração: nenhuma cobrança é enviada.'}),
      row('form',{title:'Check-in da semana',questions:[{id:'sono',label:'Como foi seu sono nesta semana?',type:'text',required:true},{id:'dificuldade',label:'Teve dificuldade em algum exercício?',type:'text',required:true}]},null,false)],
    settings:{version:1,data:{preferences:coachPreferences(),brand:{name:'Jonadabe · Base Treinamento',intro:'Treino organizado, orientação clara e acompanhamento próximo.'}}},invites:[],generated:[]};
}
function load(){if(memory)return memory;try{const raw=JSON.parse(storage()?.getItem(KEY)||'null');if(raw?.version===2)return memory=raw;}catch{}memory=fixtures();persist();return memory;}
function persist(){try{storage()?.setItem(KEY,JSON.stringify(memory));}catch{throw new DomainError('storage_full','Não foi possível salvar a demonstração. Exporte antes de continuar.');}}
export function studioRepository({role='coach',studentId=null}={}){
  const demo=CONFIG.mode==='demo';
  const db=()=>load();
  const selected=()=>db().students.find(s=>s.id===studentId)||db().students[0];
  const own=id=>{const r=db().items.find(i=>i.id===id);if(!r||role==='student'&&(r.student_id!==selected().id||!r.published))throw new DomainError('forbidden','Registro indisponível.',403);return r;};
  const latestAssessment=s=>db().items.filter(i=>i.kind==='assessment'&&i.student_id===s.id).at(-1);
  function save(kind,data,sid,published,existingId,version){
    const old=existingId?own(existingId):null;if(old&&old.version!==version)throw new DomainError('conflict','O registro mudou. Atualize a tela.',409);
    const r={id:old?.id||uid(),coach_id:COACH,student_id:sid||null,kind,data:clone(data),published,version:old?old.version+1:1,created_by:COACH,created_at:old?.created_at||now(),updated_at:now()};
    if(old)db().items[db().items.indexOf(old)]=r;else db().items.push(r);persist();return {item:clone(r)};
  }
  async function call(action,payload={}){
    if(!demo)return api(action,payload);
    const d=db();
    if(role==='student'&&!['studio_snapshot','studio_save','studio_file','studio_upload','studio_export','studio_accept'].includes(action))throw new DomainError('forbidden','Ação do professor.',403);
    switch(action){
      case 'studio_snapshot':{
        const student=selected(),a=latestAssessment(student),past=d.items.filter(i=>i.student_id===student.id);
        const screen=a?screeningDecision(a.data.assessment):null,blocked=role==='student'&&a&&(screen.status==='clinical_review'||a.data.review?.status==='hold'||screen.status==='professional_review'&&a.data.review?.status!=='approved'||needsHistoryReview(past,a));
        const list=[...d.items].reverse().filter(i=>role==='coach'||i.student_id===student.id&&i.published&&(i.kind!=='routine'||!blocked&&(!a||i.data.assessmentId===a.id)));
        return clone({role,students:role==='coach'?d.students:[publicStudent(student)],items:list.map(i=>role==='student'?projectStudentItem(i):i),trainingBlocked:Boolean(blocked),settings:role==='coach'?d.settings:null,isDemo:true,user:{id:role==='coach'?COACH:student.user_id,email:role==='coach'?'professor@example.test':student.email}});
      }
      case 'studio_student':{if(payload.id){const s=d.students.find(x=>x.id===payload.id);if(!s||s.version!==payload.version)throw new DomainError('conflict','Atualize o cadastro.');Object.assign(s,studentInput(payload.student),{version:s.version+1});persist();return {student:clone(s)};}const s={...studentInput(payload.student),id:uid(),coach_id:COACH,user_id:null,version:1,created_at:now()};d.students.push(s);persist();return {student:clone(s)};}
      case 'studio_save':{
        const s=d.students.find(x=>x.id===payload.studentId),a=s?latestAssessment(s):null;
        if(role==='student'&&(!s||s.id!==selected().id))throw new DomainError('forbidden','Registro indisponível.');
        let data=validateItem(payload.kind,payload.data,{role,assessment:a?.data.assessment,restrictions:d.settings.data.preferences,custom:customCatalogFromItems(d.items)});
        if(payload.kind==='assessment'||payload.kind==='cycle_followup')checkCycleWrite(d.items.filter(i=>i.student_id===s.id),payload.kind,data,Boolean(payload.id),role);
        if(payload.kind==='cycle_followup')payload.published=data.share===true;
        if(payload.kind==='exercise')checkCustomExerciseEdit(payload.id?own(payload.id):null,data);
        if(payload.kind==='routine'&&payload.published){if(needsHistoryReview(d.items.filter(i=>i.student_id===s.id),a))throw new DomainError('history_review','Registre e revise uma nova avaliação.');const screen=screeningDecision(a.data.assessment);if(screen.status==='clinical_review'||a.data.review?.status==='hold'||screen.status==='professional_review'&&a.data.review?.status!=='approved')throw new DomainError('assessment_review_required','Revise a avaliação antes de liberar.');if(!data.reviewNote||data.reviewNote.length<10)throw new DomainError('review_note_required','Registre o motivo da liberação.');data.plan.status='approved';}
        if(payload.kind==='session'){const r=own(data.routineId),errors=validateSessionLog(data,r.data.plan);if(errors.length)throw new DomainError('log_invalid','Confira a sessão.',422,errors);if(d.items.some(i=>i.kind==='session'&&i.student_id===s.id&&i.data.routineId===data.routineId&&i.data.week===data.week&&i.data.sessionId===data.sessionId))throw new DomainError('duplicate_session','Esta sessão já está registrada.');data.completed=data.entries.every(e=>!e.skipped&&e.sets.length===r.data.plan.weeks.find(w=>w.number===data.week).sessions.find(x=>x.id===data.sessionId).exercises.find(x=>x.exerciseId===e.exerciseId).sets&&e.sets.every(x=>x.reps>0));data.routineVersion=r.version;data.prescriptionSnapshot=clone(r.data.plan.weeks.find(w=>w.number===data.week).sessions.find(x=>x.id===data.sessionId));data.customExercises=(r.data.plan.customExercises||[]).filter(e=>data.prescriptionSnapshot.exercises.some(x=>x.exerciseId===e.id));}
        if(payload.kind==='message'){data.authorRole=role;data.sentAt=now();}
        if(payload.kind==='submission'){if(d.items.some(i=>i.kind==='submission'&&i.student_id===s.id&&i.data.formId===data.formId))throw new DomainError('already_answered','Este formulário já foi respondido.');const f=own(data.formId);data=validateSubmission(data,f.data.form);data.form=f.data.form;}
        if(payload.kind==='appointment'&&data.status!=='cancelled'&&d.items.some(i=>i.id!==payload.id&&i.kind==='appointment'&&i.data.status!=='cancelled'&&new Date(i.data.startsAt)<new Date(data.endsAt)&&new Date(i.data.endsAt)>new Date(data.startsAt)))throw new DomainError('schedule_conflict','Horário já ocupado.');
        return save(payload.kind,data,payload.studentId,role==='student'||payload.kind==='assessment'?true:payload.published===true,payload.id,payload.version);
      }
      case 'studio_settings':{d.settings={data:{...payload.settings,preferences:coachPreferences(payload.settings.preferences)},version:d.settings.version+1};persist();return {settings:clone(d.settings)};}
      case 'studio_generate':{
        if(CONFIG.studioOnly)throw new DomainError('not_available','Prescreva manualmente.');
        if(payload.useAi)throw new DomainError('demo_ai_off','A prévia não chama IA paga. Use “Montar base sem IA” para explorar o editor.');
        const s=d.students.find(x=>x.id===payload.studentId),a=latestAssessment(s);if(!a)throw new DomainError('assessment_required','Complete a avaliação.');
        const {plan}=studioProposal(a.data.assessment,d.settings.data.preferences,d.items.filter(i=>i.student_id===s.id),{clearance:a.data.review.status==='approved',historyReviewedAt:a.data.review.status==='approved'?a.data.review.reviewedAt:null});
        return save('routine',{title:'Novo ciclo',assessmentId:a.id,startsOn:now(),endsOn:new Date(Date.now()+28*864e5).toISOString(),plan,origin:'professional_template',reviewNote:''},s.id,false);
      }
      case 'studio_cycle_share':{const a=own(payload.id);if(a.kind!=='assessment'||!a.data.cycle||a.version!==payload.version||!Array.isArray(payload.share)||payload.share.some(x=>!CYCLE_BLOCKS.includes(x)))throw new DomainError('forbidden','Registro indisponível.');a.data.cycle.share=[...new Set(payload.share)];a.version++;persist();return {item:clone(a)};}
      case 'studio_review_assessment':{const a=own(payload.id);if(screeningDecision(a.data.assessment).status==='clinical_review'&&payload.decision==='approved')throw new DomainError('clinical_review','Atualize a avaliação após orientação de saúde.');a.data.review={status:payload.decision,note:payload.note,reviewedAt:now()};a.version++;persist();return {item:clone(a)};}
      case 'studio_copy':{const source=own(payload.id),s=d.students.find(x=>x.id===payload.studentId),a=latestAssessment(s),data=clone(source.data);data.assessmentId=a?.id;data.title+=' · cópia';data.origin='copy';data.reviewNote='';validateItem('routine',data,{assessment:a?.data.assessment,restrictions:d.settings.data.preferences,custom:customCatalogFromItems(d.items)});return save('routine',data,s.id,false);}
      case 'studio_assign_form':{const f=own(payload.id);return save('notification',{title:f.data.title,text:'Responda ao questionário do professor.',type:'form_assignment',form:clone(f.data)},payload.studentId,true);}
      case 'studio_invite':return {token:'exemplo-convite-nao-valido-em-producao',expiresAt:new Date(Date.now()+7*864e5).toISOString()};
      case 'studio_accept':return {ok:true};
      case 'studio_delete':{const r=own(payload.id);if(['assessment','session','invoice','cycle_followup'].includes(r.kind))throw new DomainError('history_protected','Histórico protegido.');d.items=d.items.filter(i=>i.id!==r.id);persist();return {ok:true};}
      case 'studio_upload':{
        if(payload.mime?.startsWith('image/')&&payload.photoConsent!==true)throw new DomainError('consent_required','Confirme a autorização da foto.');const data=validateItem('resource',{assessmentId:payload.assessmentId,title:payload.title,fileType:payload.mime==='application/pdf'?'pdf':'image',mime:payload.mime,size:Math.floor(payload.base64.length*3/4),storagePath:'demo/'+uid(),consent:payload.photoConsent});
        const r=save('resource',data,payload.studentId,role==='student'||(!payload.mime?.startsWith('image/')&&!payload.assessmentId)||payload.shareWithStudent===true);db().items.find(i=>i.id===r.item.id).demoFile=`data:${payload.mime};base64,${payload.base64}`;persist();return r;
      }
      case 'studio_file':{const r=own(payload.id);return {url:r.demoFile||'',expiresIn:0};}
      case 'studio_export':return {format:'base-studio-demo-export-v2',exportedAt:now(),...await call('studio_snapshot')};
      default:throw new DomainError('unknown_action','Operação não encontrada.');
    }
  }
  return {isDemo:demo,call,refresh:()=>call('studio_snapshot'),auth};
}
