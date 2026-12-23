import {CONFIG} from '../config.public.mjs';
import {studioRepository} from './studio-client.mjs';
const root=document.querySelector('#sales-root');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
try{
  let data;
  if(CONFIG.mode==='demo'){const snapshot=await studioRepository().refresh();data={enabled:true,brand:snapshot.settings.data.brand,offers:snapshot.items.filter(i=>i.kind==='offer'&&i.published)};}
  else{
    if(!CONFIG.supabaseUrl||!CONFIG.supabasePublishableKey)throw Error('Página ainda não configurada.');
    const r=await fetch(`${CONFIG.supabaseUrl}/functions/v1/${CONFIG.functionName}`,{method:'POST',headers:{'Content-Type':'application/json',apikey:CONFIG.supabasePublishableKey},body:JSON.stringify({action:'studio_public'}),cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Não foi possível consultar os planos.');data=await r.json();
  }
  root.innerHTML=`${CONFIG.mode==='demo'?'<div class="st-notice">Prévia local · ofertas criadas no painel do professor. Nenhum pagamento é processado aqui.</div>':''}<section style="padding:44px 0"><div class="st-kicker">CONSULTORIA DE TREINAMENTO</div><h1 class="st-title">${esc(data.brand?.name||'Uma base para seu treino.')}</h1><p class="st-lead">${esc(data.brand?.intro||'Escolha um acompanhamento com orientação e organização para sua rotina.')}</p></section><div class="st-list-grid">${(data.offers||[]).map(i=>`<article class="st-card"><h2>${esc(i.data.title)}</h2><p>${esc(i.data.description)}</p><div class="st-offer-price">${money(i.data.amountCents)}</div><p class="st-small">Período de ${i.data.periodDays} dias. Confira as condições completas no checkout.</p><ul>${i.data.features.map(f=>`<li>${esc(f)}</li>`).join('')}</ul>${i.data.checkoutUrl&&CONFIG.mode!=='demo'?`<a class="st-btn accent" href="${esc(i.data.checkoutUrl)}" rel="noopener noreferrer">${esc(i.data.buttonText)} →</a>`:'<p class="st-help">Checkout ainda não conectado nesta prévia.</p>'}</article>`).join('')||(CONFIG.mode==='demo'?'<div class="st-empty">Nenhuma oferta publicada. No painel do professor, abra Financeiro → Criar oferta.</div>':'<div class="st-empty">Não há planos disponíveis neste momento.</div>')}</div>`;
}catch(e){root.innerHTML=`<div class="st-card"><h1 class="st-title">Planos da consultoria</h1><p>${esc(e.message)}</p><a class="st-btn" href="./">Voltar</a></div>`;}
