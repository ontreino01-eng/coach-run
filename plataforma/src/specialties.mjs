import {CONFIG} from '../config.public.mjs';
// Registro extensível. Corrida é um destino opaco: não importamos seu JavaScript,
// não escrevemos em seu armazenamento e não assumimos como funciona por dentro.
export const SPECIALTIES=Object.freeze([
  {id:'corrida',name:'Base do Corre',entry:CONFIG.correUrl,mode:'external',assessmentContract:'profile/scores/lesoes/parqAlert/tests'},
  {id:'musculacao',name:'Base do Treino',entry:'./treino.html',mode:'internal',assessmentContract:'profile/scores/lesoes/parqAlert/tests',engine:'bt.engine.2026-10-27.1'}
]);
export function specialtyById(id){return SPECIALTIES.find(x=>x.id===id)||null;}
