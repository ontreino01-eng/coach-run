import {normalizeAssessment} from './assessment.mjs';
// Funções puras para uma futura integração. NÃO escrevem no app de corrida.
export function fromCorreState(state){
  if(!state?.profile)throw new Error('Estado sem avaliação');
  return normalizeAssessment({profile:state.profile,scores:state.scores,lesoes:state.lesoes,parqAlert:state.parqAlert,tests:state.tests?.[0]||state.tests});
}
export function toCompatibleAssessment(a){
  const p=a.profile;
  return {profile:{nome:p.nome,'av-nome':p.nome,'av-idade':p.age,'av-modalidade':'musculacao','av-exp-muscu':({beginner:'nenhuma',intermediate:'basica',advanced:'avancada'})[p.experience],'av-objetivo':({hypertrophy:'hipertrofia',strength:'forca',general:'saude'})[p.goal],'av-dias':String(p.days.length),'av-dias-fortalecimento':[...p.days],'av-tempo-sessao':String(p.minutes),'av-equipamentos':p.equipment.join(', '),'av-sono':({good:'bom',regular:'regular',poor:'ruim'})[p.sleep],'av-estresse':p.stress,'av-observacoes':p.notes},scores:{...a.scores},lesoes:[...a.lesoes],parqAlert:a.parqAlert,tests:{...a.tests}};
}
