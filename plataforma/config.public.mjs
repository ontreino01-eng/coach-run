// Configuração PÚBLICA. Nunca coloque uma chave secreta neste arquivo.
export const CONFIG = Object.freeze({
  mode: 'production', // 'demo' funciona localmente; 'production' exige backend configurado.
  platformName: 'Base do Corre', // Nome provisório; não altera a marca existente.
  correUrl: 'https://basedocorre.com.br/',
  supabaseUrl: 'https://ywfiartxnsviosqjfhkp.supabase.co',
  supabasePublishableKey: 'sb_publishable_Otyis3rMYoyJoiq190aQfA_84MoRTFa',
  functionName: 'base-treino-api',
  checkoutUrl: '', // Definir somente após cadastrar a oferta da NOVA especialidade.
  supportUrl: '',
  privacyUrl: './privacidade.html',
  professionalName: 'Jonadabe',
  studioOnly: true, // Portal de acompanhamento profissional; sem checkout ou avaliação pública.
  version: '2026-12-23-v3-catalogo'
});
