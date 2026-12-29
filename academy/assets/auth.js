/* Portal Academy: entrada por autenticação antes da área de solicitações.
 * Controles visuais não substituem as políticas RLS do Supabase. */
(async()=>{
const $=id=>document.getElementById(id), cfg=window.ACADEMY_AUTH_CONFIG||{};
const message=(id,s)=>{$(id).textContent=s};
const display=(id,on)=>{$(id).hidden=!on};
function authTab(tab){display('login-panel',tab==='login');display('register-panel',tab==='register');$('show-login').classList.toggle('active',tab==='login');$('show-register').classList.toggle('active',tab==='register')}
$('show-login').onclick=()=>authTab('login');$('show-register').onclick=()=>authTab('register');
if(!cfg.url||!cfg.publishableKey||!window.supabase?.createClient){display('loading-view',false);display('visitor-view',true);message('login-status','Serviço de login indisponível. Tente novamente mais tarde.');return}
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);window.academyDb=db;
let currentUser=null, currentRevision=0, editingRequestId=null;
const academyIssuanceAttempted=new Set();
const academyAutoCheckoutAttempted=new Set();
const academyDiplomaUpgradeAttempted=new Set();

const academyPdfObjects=new Set();
async function academyGetCertificatePdf(requestId){
 const {data,error}=await db.functions.invoke('academy-certificate-access',{body:{request_id:requestId,action:'download'}});
 if(error||!(data instanceof Blob)||data.type!=='application/pdf'){
  let msg=error?.message||'O arquivo PDF não foi retornado.';
  if(error?.context){try{const d=await error.context.json();msg=d.error||d.message||msg}catch{}}
  throw new Error(msg);
 }
 if(data.size<100)throw new Error('Arquivo PDF vazio.');
 const objectUrl=URL.createObjectURL(data);
 academyPdfObjects.add(objectUrl);
 return objectUrl;
}
function academyDownloadPdf(objectUrl,code){
 const a=document.createElement('a');a.href=objectUrl;a.download=(code||'certificado-academy')+'.pdf';document.body.append(a);a.click();a.remove();
}
window.addEventListener('pagehide',()=>{for(const url of academyPdfObjects)URL.revokeObjectURL(url);academyPdfObjects.clear()});

// Social access uses the same Supabase client and onboarding as email access.
const academyProviders={google:'Google',github:'GitHub',azure:'Microsoft'};
const academySocialButtons=Array.from(document.querySelectorAll('[data-academy-provider]'));
const academySocialStatus='google-login-status';
let academyOAuthPending=false;
async function academyCheckProvider(provider){
 try{
  const response=await fetch(cfg.url+'/auth/v1/settings',{headers:{apikey:cfg.publishableKey},signal:AbortSignal.timeout(7000)});
  if(!response.ok)return null;
  const settings=await response.json();
  const value=settings?.external?.[provider];
  return typeof value==='boolean'?value:null;
 }catch{return null}
}
const academyOauthError=new URLSearchParams(location.search).get('error_description')||
 new URLSearchParams(location.hash.slice(1)).get('error_description');
if(academyOauthError){
 message(academySocialStatus,/provider is not enabled|unsupported provider/i.test(academyOauthError)?
  'Este provedor ainda não está habilitado no Academy. Escolha outra forma de acesso.':
  'Não foi possível concluir o acesso pela conta externa. Tente novamente ou entre com e-mail e senha.');
}
for(const button of academySocialButtons){
 button.addEventListener('click',async()=>{
  const provider=button.dataset.academyProvider,label=academyProviders[provider];
  if(academyOAuthPending||!label)return;
  academyOAuthPending=true;
  for(const item of academySocialButtons)item.disabled=true;
  message(academySocialStatus,'Verificando acesso pelo '+label+'…');
  let redirecting=false;
  try{
   const enabled=await academyCheckProvider(provider);
   if(enabled===false){
    message(academySocialStatus,'O acesso pelo '+label+' ainda não está habilitado. Utilize outra opção ou entre com e-mail e senha.');
    return;
   }
   message(academySocialStatus,'Abrindo '+label+' para autenticação…');
   const options={redirectTo:new URL('/academy/portal/',location.origin).href};
   if(provider==='azure')options.scopes='email';
   const {data,error}=await db.auth.signInWithOAuth({provider,options});
   if(error)throw error;
   if(!data?.url)throw new Error('OAuth redirect unavailable');
   redirecting=true;
  }catch(error){
   message(academySocialStatus,/provider is not enabled|unsupported provider/i.test(String(error?.message||error))?
    'O acesso pelo '+label+' ainda não está habilitado. Escolha outra opção.':
    'Não foi possível abrir o acesso pelo '+label+'. Tente novamente ou entre com e-mail e senha.');
  }finally{
   if(!redirecting){academyOAuthPending=false;for(const item of academySocialButtons)item.disabled=false;}
  }
 });
}
// Restore buttons if the visitor returns from a provider using the browser Back action.
window.addEventListener('pageshow',()=>{
 academyOAuthPending=false;for(const item of academySocialButtons)item.disabled=false;
});
async function loadActivityTypes(){
 const input=$('activity-type');
 const fallback=['Grupo de estudos','Projeto colaborativo','Ação comunitária','Oficina independente','Capacitação interna','Outra'];
 const {data,error}=await db.from('academy_activity_types').select('name').eq('active',true).order('name');
 const types=!error&&data?.length?data.map(x=>x.name):fallback;
 const selection=input.value;input.replaceChildren();
 for(const name of types){const opt=document.createElement('option');opt.value=name;opt.textContent=name;input.appendChild(opt)}
 if(types.includes(selection))input.value=selection;
}



// Project voucher: inline guidance, paste normalization and helpful input errors.
const academyGroupCodeInput=$('academy-group-code');
const academyGroupNameInput=$('academy-group-fullname');
const academyGroupStatus=$('academy-group-claim-status');
academyGroupCodeInput.addEventListener('input',()=>{
 const raw=academyGroupCodeInput.value.toUpperCase().replace(/\s+/g,'').replace(/[^A-Z0-9-]/g,'');
 academyGroupCodeInput.value=raw.startsWith('ACA')&&!raw.startsWith('ACA-')&&raw.length>3?'ACA-'+raw.slice(3):raw;
 academyGroupCodeInput.setCustomValidity('');
 academyGroupStatus.textContent='';
});
academyGroupNameInput.addEventListener('input',()=>{
 academyGroupNameInput.setCustomValidity('');
 academyGroupStatus.textContent='';
});
academyGroupCodeInput.addEventListener('blur',()=>{
 if(academyGroupCodeInput.value&& !/^ACA-[0-9A-F]{24}$/.test(academyGroupCodeInput.value)){
  academyGroupCodeInput.setCustomValidity('O código deve começar com ACA- e conter 24 caracteres depois do hífen.');
 }else academyGroupCodeInput.setCustomValidity('');
});

$('academy-group-claim').addEventListener('submit',async event=>{
 event.preventDefault();
 const note=$('academy-group-claim-status'),code=$('academy-group-code').value.trim().toUpperCase();
 const name=$('academy-group-fullname').value.trim().replace(/\s+/g,' ');
 if(!currentUser){note.textContent='Entre com sua conta do Academy antes de utilizar o código.';return}
 if(!/^ACA-[0-9A-F]{24}$/.test(code)){note.textContent='Código inválido. Confira os 24 caracteres e tente novamente.';return}
 if(name.length<5||name.length>180||name.split(' ').length<2){note.textContent='Informe nome e sobrenome completos.';return}
 if(!$('academy-group-confirm').checked){note.textContent='Confirme a revisão do nome e das condições.';return}
 // The mandatory review checkbox directly above acts as explicit informed confirmation.
 const button=event.currentTarget.querySelector('button[type=submit]');button.disabled=true;note.textContent='Validando o código e vinculando o certificado…';
 try{
  const {data,error}=await db.rpc('academy_group_redeem',{p_code:code,p_legal_name:name,p_confirm:true});
  if(error||!data?.request_id)throw Error(error?.message||'Não foi possível validar o código.');
  note.textContent=(data.existing?'Este código já está vinculado à sua conta. ':'Código validado. ')+(Number.isInteger(data.price_cents)?'Valor individual: '+(data.price_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+'. ':'')+'O pagamento coletivo foi realizado pelo responsável. Vá a “Meus pedidos” para visualizar a emissão individual.';
  await listRequests();
  window.academyOpenSection?.('my-requests');
  const target=document.getElementById('my-requests');
  if(target)target.scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){
  const message=String(e.message||e);
  const friendly=/PROJECT_AWAITING_CONFIRMED_PIX|PROJECT_NOT_ACTIVE/.test(message)?'O projeto ainda não teve o Pix integral confirmado. Solicite ao responsável que acompanhe a conferência bancária.'
   :/INVALID_OR_USED_CODE|INVALID_CODE/.test(message)?'Código não encontrado. Confira todos os caracteres com o responsável pelo projeto.'
   :/CODE_ALREADY_USED/.test(message)?'Este código já foi utilizado por outro participante. Solicite outro código ao responsável.'
   :/LOGIN_REQUIRED/.test(message)?'Sua sessão expirou. Entre novamente na sua conta para continuar.'
   :/FULL_NAME_REQUIRED/.test(message)?'Informe nome e sobrenome completos, exatamente como devem aparecer no certificado.'
   :'Não foi possível validar o código neste momento. Confira os dados e tente novamente.';
  note.textContent=friendly;
 }
 finally{button.disabled=false}
});

async function listRequests(){
 const revision=++currentRevision;
 if(!currentUser)return;
 const tracking=$('tracking');tracking.replaceChildren(document.createTextNode('Buscando seus pedidos…'));
 const {data,error}=await db.from('academy_requests').select('id,activity,activity_type,start_date,end_date,description,status,hours_declared,hours_verified,participants_count,teaching_activity,created_at').eq('user_id',currentUser.id).neq('status','CANCELADA').order('created_at',{ascending:false}).limit(50);
 if(revision!==currentRevision||!currentUser)return;
 tracking.replaceChildren();
 if(error){tracking.textContent='Não conseguimos abrir seus pedidos. Tente novamente. Detalhe: '+error.message;return}
 const {data:payments}=await db.from('academy_payment_releases').select('request_id,payment_status,checkout_url,amount_cents').in('request_id',(data||[]).map(x=>x.id).length?(data||[]).map(x=>x.id):['00000000-0000-0000-0000-000000000000']);
 const {data:certs}=await db.from('academy_certificates').select('request_id,status,certificate_code,pdf_path,issued_at,design_version').in('request_id',(data||[]).map(x=>x.id).length?(data||[]).map(x=>x.id):['00000000-0000-0000-0000-000000000000']);
 const payById=new Map((payments||[]).map(x=>[x.request_id,x])),certById=new Map((certs||[]).map(x=>[x.request_id,x]));
 const {data:groupSlots}=await db.from('academy_group_slots').select('id,request_id,legal_name,corrections_used,paid_correction_credits').in('request_id',(data||[]).map(x=>x.id).length?(data||[]).map(x=>x.id):['00000000-0000-0000-0000-000000000000']);
 const groupByRequest=new Map((groupSlots||[]).map(x=>[x.request_id,x]));
 const nextCard=$('academy-next-step');
 if(nextCard){
   const latest=(data||[]).find(x=>['PENDENTE_DOCUMENTOS','INCONCLUSIVO','APROVADO','EM_ANALISE','ENVIADA'].includes(x.status))||(data||[])[0];
   nextCard.hidden=!latest;
   if(latest){
     const payment=payById.get(latest.id),cert=certById.get(latest.id);
     let title='Acompanhe seu pedido',description='Confira o andamento da análise.',link='Ver pedido →';
     if(latest.status==='PENDENTE_DOCUMENTOS'||latest.status==='INCONCLUSIVO'){title='Você precisa enviar documentos';description=latest.activity+' — confira o que falta para continuar.';link='Ver documentos →'}
     else if(cert?.status==='EMITIDO'&&cert.pdf_path){title='Certificado disponível para baixar';description=latest.activity+' — abra ou baixe seu PDF certificado.';link='Ver certificado →'}
     else if(payment?.payment_status==='PAGO_CONFIRMADO'){title='Pagamento confirmado — preparando certificado';description=latest.activity+' — o PDF será gerado automaticamente. Você não precisa pagar novamente.';link='Acompanhar emissão →'}
     else if(payment?.payment_status==='AGUARDANDO_PAGAMENTO'){title='Pagamento disponível';description=latest.activity+' — abra seu pedido e escolha o pagamento.';link='Ver pagamento →'}
     else if(latest.status==='APROVADO'){title='Pedido aprovado';description=latest.activity+' — acompanhe a próxima etapa.'}
     else if(latest.status==='EM_ANALISE'){title='Sua solicitação está em análise';description=latest.activity+' — avisaremos quando houver novidades.'}
     $('academy-next-step-title').textContent=title;
     $('academy-next-step-description').textContent=description;
     $('academy-next-step-link').textContent=link;
     $('academy-next-step-link').href=cert?.status==='EMITIDO'?'#certificate-wallet':'#my-requests';
   }
 }
 const select=$('evidence-request');select.replaceChildren();(data||[]).filter(x=>!['REPROVADO','APROVADO'].includes(x.status)).forEach(x=>{const o=document.createElement('option');o.value=x.id;o.textContent=x.activity+' · '+x.id.slice(0,8);select.append(o)});
 await listEvidence();
 if(!data?.length){tracking.textContent='Você ainda não fez um pedido. Clique em “Pedir certificado” para começar.';window.dispatchEvent(new Event('academy-requests-loaded'));return}
 const descriptions={ENVIADA:'Recebemos seu pedido',EM_ANALISE:'Estamos conferindo seus documentos',PENDENTE_DOCUMENTOS:'Você precisa enviar documentos',APROVADO:'Seu pedido foi aprovado',REPROVADO:'Seu pedido não foi aprovado',INCONCLUSIVO:'Precisamos de mais informações'};
 for(const item of data){const card=document.createElement('article');card.className='request-item';const heading=document.createElement('strong');heading.textContent=item.activity;const state=document.createElement('span');state.className='request-status';state.textContent=descriptions[item.status]||item.status;const detail=document.createElement('small');detail.textContent=String(item.hours_declared)+' horas informadas'+(item.hours_verified!==null&&item.hours_verified!==undefined?' · '+String(item.hours_verified)+' horas verificadas':'')+' · Pedido '+item.id.slice(0,8);const pay=payById.get(item.id),cert=certById.get(item.id);state.textContent=cert?.status==='EMITIDO'&&!!cert.pdf_path?'Certificado disponível':pay?.payment_status==='PAGO_CONFIRMADO'?'Pagamento confirmado':descriptions[item.status]||item.status;card.append(heading,state,detail);if(pay){const p=document.createElement('small');p.textContent=(groupByRequest.has(item.id)?'Certificado incluído no pacote coletivo já quitado · ':'Pagamento do certificado: '+(Number.isInteger(pay.amount_cents)?(pay.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+' · ':''))+({PAGO_CONFIRMADO:'confirmado',AGUARDANDO_PAGAMENTO:'aguardando pagamento',ESTORNADO:'devolvido',REJEITADO:'não aprovado'}[pay.payment_status]||'aguardando liberação');card.append(p);
 const timeline=document.createElement('div');timeline.className='academy-payment-timeline';
 const phases=[{label:'Projeto verificado',done:item.status==='APROVADO'},{label:'Pagamento confirmado',done:pay.payment_status==='PAGO_CONFIRMADO'},{label:'Emissão do PDF',done:cert?.status==='EMITIDO'&&!!cert.pdf_path,active:pay.payment_status==='PAGO_CONFIRMADO'&&cert?.status==='PENDENTE_EMISSAO'},{label:'Pronto para baixar',done:cert?.status==='EMITIDO'&&!!cert.pdf_path}];
 for(const phase of phases){const step=document.createElement('div');step.className='academy-payment-step'+(phase.done?' completed':phase.active?' active':'');const indicator=document.createElement('span');indicator.textContent=phase.done?'✓':'○';indicator.setAttribute('aria-hidden','true');const text=document.createElement('span');text.textContent=phase.label;step.append(indicator,text);timeline.append(step)}
 card.append(timeline);
 if(pay.payment_status==='PAGO_CONFIRMADO'&&cert?.status==='PENDENTE_EMISSAO'){const notice=document.createElement('div');notice.className='academy-cert-pending';const h=document.createElement('strong');h.textContent='Pagamento confirmado. Certificado aguardando emissão.';const sub=document.createElement('p');sub.textContent='Tudo certo com o pagamento. Estamos gerando seu certificado de '+String(item.hours_verified||item.hours_declared)+' horas verificadas. Você não precisa pagar novamente.';const button=document.createElement('button');button.type='button';button.className='primary';button.textContent='Gerar e visualizar meu certificado';button.onclick=async()=>{
   button.disabled=true;button.textContent='Gerando certificado…';
   const viewer=window.open('','_blank');
   if(viewer){viewer.document.title='Certificado Academy';viewer.document.body.textContent='Preparando certificado…'}
   try{const {data,error}=await db.functions.invoke('academy-issue-certificate',{body:{request_id:item.id}});
    if(error||data?.error||!data?.issued){if(viewer)viewer.close();let detail=data?.error||error?.message||'Não foi possível emitir';if(error?.context){try{const e=await error.context.json();detail=e.error||detail}catch{}}sub.textContent='Emissão ainda indisponível: '+detail+'. A equipe poderá concluir pelo painel administrativo.';return}
    const {data:ready}=await db.from('academy_certificates').select('pdf_path,status').eq('request_id',item.id).maybeSingle();
    if(ready?.status==='EMITIDO'&&ready.pdf_path){
      const {data:link,error:linkError}=await db.storage.from('academy-certificados').createSignedUrl(ready.pdf_path,120);
      if(!linkError&&link?.signedUrl){if(viewer)viewer.location.href=link.signedUrl;sub.textContent=viewer?'Certificado aberto. Você também poderá baixá-lo nesta página.':'Certificado emitido. Use o botão Visualizar e baixar certificado PDF abaixo.'}
      else{if(viewer)viewer.close();sub.textContent='Certificado emitido, mas a visualização ainda não carregou. Atualize a página.'}
    }else{if(viewer)viewer.close();sub.textContent='Emissão solicitada. Atualize a situação para verificar o arquivo.'}
    await listRequests();
   }catch(e){if(viewer)viewer.close();sub.textContent='Não conseguimos concluir a emissão agora. Consulte a equipe.'}
   finally{button.disabled=false;button.textContent='Gerar e visualizar meu certificado'}
  };
  const refresh=document.createElement('button');refresh.type='button';refresh.className='plain-action';refresh.textContent='Atualizar situação';refresh.onclick=()=>listRequests();
  notice.append(h,sub,button,refresh);card.append(notice);
  // Attempt once in this browser session, after showing the authenticated student's paid state.
  // Backend enforces verified payment, authorized owner, claim and idempotency.
  const key=item.id;
  if(!academyIssuanceAttempted.has(key)){
   academyIssuanceAttempted.add(key);
   sub.textContent='Pagamento confirmado. Gerando automaticamente o PDF do certificado…';
   setTimeout(async()=>{
     try{
       const {data:issued,error}=await db.functions.invoke('academy-issue-certificate',{body:{request_id:key}});
       if(error||issued?.error||!issued?.issued){
         let reason=issued?.error||error?.message||'Serviço de emissão indisponível';
         if(error?.context){try{const e=await error.context.json();reason=e.error||e.detail||reason}catch{}}
         sub.textContent='Seu pagamento está confirmado. A emissão automática não foi concluída: '+reason+'. Use o botão acima para tentar novamente.';
         return;
       }
       sub.textContent='Certificado gerado! Atualizando os botões para visualizar e baixar…';
       await listRequests();
     }catch{ sub.textContent='Seu pagamento está confirmado. Não foi possível gerar o PDF agora. Use o botão acima para tentar novamente.'}
   },300);
  }
 }
 if(item.status==='APROVADO'&&pay&&!groupByRequest.has(item.id)&&['AGUARDANDO_CHECKOUT','AGUARDANDO_PAGAMENTO'].includes(pay.payment_status)){
 const hint=document.createElement('p');hint.className='notice';hint.textContent='Pagamento somente por Pix direto à Editora UJN. Envie o comprovante para conferência bancária antes da emissão.';card.append(hint);
}}
if(item.status==='APROVADO'&&pay&&!groupByRequest.has(item.id)&&['AGUARDANDO_CHECKOUT','AGUARDANDO_PAGAMENTO'].includes(pay.payment_status)){attachManualPix(card,item,pay)}if(cert){const c=document.createElement('small');c.textContent='Certificado: '+({EMITIDO:'disponível para visualizar e baixar',PENDENTE_EMISSAO:'em emissão',REVOGADO:'revogado, sem validade'}[cert.status]||'em preparação')+(cert.status==='EMITIDO'?' · Código '+cert.certificate_code+(cert.issued_at?' · Emitido em '+new Date(cert.issued_at).toLocaleDateString('pt-BR'):''):'');card.append(c);if(cert.status==='EMITIDO'&&cert.pdf_path){
 if(Number(cert.design_version||1)<4){
  const upgrade=document.createElement('button');upgrade.type='button';upgrade.className='academy-upgrade-diploma';upgrade.textContent='Atualizar certificado conforme modelo oficial do Academy';card.append(upgrade);
  const status=document.createElement('p');status.className='academy-upgrade-status';card.append(status);
  const perform=async()=>{
   upgrade.disabled=true;upgrade.textContent='Aplicando o modelo oficial e preservando a ementa…';
   try{
    const {data,error}=await db.functions.invoke('academy-redesign-certificate',{body:{request_id:item.id}});
    if(error||data?.error||!data?.updated){let detail=data?.error||error?.message||'Atualização indisponível';if(error?.context){try{const v=await error.context.json();detail=v.error||detail}catch{}}throw new Error(detail)}
    status.textContent='Certificado atualizado conforme o modelo oficial. Recarregando…';
    await listRequests();
   }catch(e){status.textContent='Não foi possível aplicar o novo visual: '+e.message}
   finally{upgrade.disabled=false;upgrade.textContent='Atualizar certificado conforme modelo oficial do Academy'}
  };
  upgrade.onclick=perform;
  if(!academyDiplomaUpgradeAttempted.has(item.id)){academyDiplomaUpgradeAttempted.add(item.id);setTimeout(perform,400)}
 }
 const button=document.createElement('button');button.type='button';button.className='plain-action';button.textContent='Visualizar certificado';button.className='academy-certificate-main';button.onclick=async()=>{
 button.disabled=true;button.textContent='Carregando PDF…';
 try{
  let preview=card.querySelector('.academy-certificate-preview');
  if(!preview){preview=document.createElement('section');preview.className='academy-certificate-preview';card.insertBefore(preview,button.nextSibling)}
  preview.replaceChildren();
  const objectUrl=await academyGetCertificatePdf(item.id);
  const headline=document.createElement('strong');headline.textContent='Seu certificado está pronto';preview.append(headline);
  const actions=document.createElement('div');actions.className='academy-certificate-preview-links';
  const download=document.createElement('button');download.type='button';download.className='academy-pdf-download';download.textContent='Baixar PDF';download.onclick=()=>academyDownloadPdf(objectUrl,cert.certificate_code);actions.append(download);
  const external=document.createElement('a');external.href=objectUrl;external.target='_blank';external.rel='noopener noreferrer';external.textContent='Abrir PDF em nova aba';actions.append(external);
  const verify=document.createElement('a');verify.href='../validar/?codigo='+encodeURIComponent(cert.certificate_code);verify.target='_blank';verify.rel='noopener noreferrer';verify.textContent='Validar autenticidade';actions.append(verify);
  preview.append(actions);
  const frame=document.createElement('iframe');frame.title='Prévia do certificado '+cert.certificate_code;frame.src=objectUrl;frame.loading='lazy';preview.append(frame);
  preview.scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){
  let errorBox=card.querySelector('.academy-certificate-download-error');
  if(!errorBox){errorBox=document.createElement('p');errorBox.className='academy-certificate-download-error';card.append(errorBox)}
  errorBox.textContent='Não foi possível abrir o PDF: '+e.message;
 }finally{button.disabled=false;button.textContent='Visualizar certificado'}
 };
 const directDownload=document.createElement('button');directDownload.type='button';directDownload.className='academy-certificate-main academy-download-direct';directDownload.textContent='Baixar certificado PDF';directDownload.onclick=async()=>{
  directDownload.disabled=true;directDownload.textContent='Preparando download…';
  try{const url=await academyGetCertificatePdf(item.id);academyDownloadPdf(url,cert.certificate_code)}
  catch(e){let box=card.querySelector('.academy-certificate-download-error');if(!box){box=document.createElement('p');box.className='academy-certificate-download-error';card.append(box)}box.textContent='Não foi possível baixar: '+e.message}
  finally{directDownload.disabled=false;directDownload.textContent='Baixar certificado PDF'}
 };
 card.append(directDownload);card.append(button);const link=document.createElement('a');link.href='../validar/?codigo='+encodeURIComponent(cert.certificate_code);link.textContent='Validar autenticidade';link.target='_blank';link.rel='noopener noreferrer';card.append(link)}}if(groupByRequest.has(item.id)&&cert?.status==='EMITIDO'&&cert.pdf_path){attachGroupReissues(card,item,groupByRequest.get(item.id));}const actions=document.createElement('div');actions.className='actions';if(['ENVIADA','EM_ANALISE','PENDENTE_DOCUMENTOS','INCONCLUSIVO'].includes(item.status)&&!pay&&!cert){const edit=document.createElement('button');edit.type='button';edit.className='plain-action';edit.textContent='Corrigir dados';edit.onclick=()=>editRequest(item);const del=document.createElement('button');del.type='button';del.className='plain-action';del.textContent='Cancelar pedido';del.onclick=()=>deleteRequest(item);actions.append(edit,del)}const duplicate=document.createElement('button');duplicate.type='button';duplicate.className='plain-action';duplicate.textContent='Usar como modelo de outro pedido';duplicate.onclick=()=>{resetEdit();$('activity').value=item.activity;$('start').value=item.start_date;$('end').value=item.end_date;$('hours').value=String(item.hours_declared);$('description').value=item.description;const type=$('activity-type');if(![...type.options].some(o=>o.value===item.activity_type)){const op=document.createElement('option');op.value=item.activity_type;op.textContent=item.activity_type;type.append(op)}type.value=item.activity_type;window.academyOpenSection?.('new-request');window.academyWizardSetStep?.(1);$('request').scrollIntoView({behavior:'smooth'});message('request-status','Preenchemos os campos com o pedido anterior. Confira os dados e envie os documentos da nova atividade.')};actions.append(duplicate);const chat=document.createElement('button');chat.type='button';chat.className='plain-action';chat.textContent='Falar com a equipe';chat.onclick=()=>window.academyOpenConversation?.(item.id,item.activity);actions.append(chat);
if(['APROVADO','REPROVADO'].includes(item.status)){
 const feedback=document.createElement('button');feedback.type='button';feedback.className='plain-action';feedback.textContent='Avaliar experiência';
 feedback.onclick=async()=>{const reply=prompt('Como foi sua experiência no Academy? Dê uma nota de 1 a 5.');if(reply===null)return;const score=Number(reply);if(!Number.isInteger(score)||score<1||score>5){message('evidence-status','Informe uma nota entre 1 e 5.');return}
 const comment=prompt('Deseja deixar uma sugestão? (opcional, até 1500 caracteres)')||'';
 const {data:{user}}=await db.auth.getUser();if(!user)return;
 const {error}=await db.from('academy_feedback').insert({request_id:item.id,user_id:user.id,score,comment:comment.slice(0,1500)});
 message('evidence-status',error?'Não conseguimos enviar seu pedido: '+error.message:'Obrigado! Sua avaliação foi registrada.');
 };actions.append(feedback)
}
const more=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Outras opções deste pedido';more.append(summary,actions);if(['ENVIADA','EM_ANALISE','PENDENTE_DOCUMENTOS','INCONCLUSIVO'].includes(item.status)){const send=document.createElement('button');send.type='button';send.className='primary';send.textContent='Enviar fotos e documentos';send.onclick=()=>{$('evidence-request').value=item.id;window.academyOpenSection?.('upload-section');};card.append(send);}card.append(more);tracking.appendChild(card)}window.dispatchEvent(new Event('academy-requests-loaded'))
}

function attachGroupReissues(card,item,slot){
 const root=document.createElement('section');root.className='card';root.style.cssText='margin-top:16px;padding:18px;border:1px solid #cae4e1;border-radius:12px';
 const head=document.createElement('h3');head.textContent='Correções do certificado coletivo';root.append(head);
 const quota=document.createElement('p');quota.textContent='Nome atual no documento: '+slot.legal_name+' · Correções gratuitas restantes: '+Math.max(0,2-slot.corrections_used)+' · Créditos de correção pagos: '+slot.paid_correction_credits;root.append(quota);
 const label=document.createElement('label');label.textContent='Nome completo corrigido';
 const input=document.createElement('input');input.type='text';input.maxLength=180;input.value=slot.legal_name;input.style.width='100%';label.append(input);root.append(label);
 const warning=document.createElement('p');warning.className='notice';warning.textContent='Confira todas as letras antes de confirmar. A emissão original e duas correções são gratuitas; uma correção posterior custa o preço unitário do pacote.';root.append(warning);
 const button=document.createElement('button');button.className='primary';button.type='button';button.textContent='Confirmar correção e gerar novo PDF';root.append(button);
 const result=document.createElement('p');result.setAttribute('role','status');root.append(result);
 button.onclick=async()=>{
  const name=input.value.trim().replace(/\s+/g,' ');
  if(name===slot.legal_name){result.textContent='Altere o nome antes de solicitar uma correção.';return}
  if(name.length<5||!name.includes(' ')){result.textContent='Informe o nome completo com sobrenome.';return}
  if(slot.corrections_used>=2&&!slot.paid_correction_credits){result.textContent='As duas correções gratuitas se esgotaram. Solicite o Pix para uma nova via.';return}
  if(!confirm('Confirma este nome para substituir o PDF atual?\n\n'+name+'\n\nUma tentativa de correção será consumida. Esta operação ficará registrada no histórico de auditoria.'))return;
  button.disabled=true;result.textContent='Reemitindo documento…';
  try{
   const {data,error}=await db.functions.invoke('academy-group-revision',{body:{request_id:item.id,name,confirmed:true}});
   if(error||data?.error||!data?.reissued){let err=data?.error||error?.message||'Falha na reemissão';if(error?.context){try{const out=await error.context.json();err=out.error||out.message||err}catch{}}throw Error(err)}
   result.textContent='Certificado atualizado. Recarregando para baixar a versão corrigida…';await listRequests();
  }catch(e){result.textContent='Não foi possível concluir: '+e.message}
  finally{button.disabled=false}
 };
 if(slot.corrections_used>=2&&!slot.paid_correction_credits){
  const paid=document.createElement('button');paid.type='button';paid.className='plain-action';paid.textContent='Pagar correção adicional por Pix';root.append(paid);
  paid.onclick=async()=>{
   paid.disabled=true;result.textContent='Preparando cobrança Pix da nova via…';
   try{
    const {data:d,error:e}=await db.functions.invoke('academy-group-extra-pix',{body:{action:'begin',request_id:item.id}});
    if(e||d?.error){let msg=d?.message||d?.error||e?.message||'Falha ao preparar Pix';if(e?.context){try{const out=await e.context.json();msg=out.message||out.error||msg}catch{}}throw Error(msg)}
    let area=root.querySelector('.academy-extra-pix');if(!area){area=document.createElement('div');area.className='academy-extra-pix';root.append(area)}area.replaceChildren();
    const title=document.createElement('p');title.textContent='Valor da nova correção: '+(d.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+' · Chave Pix CNPJ: 53.275.018/0001-62';area.append(title);
    if(d.brcode&&window.QRCode){const qr=document.createElement('div');area.append(qr);new window.QRCode(qr,{text:d.brcode,width:190,height:190})}
    const copy=document.createElement('button');copy.className='plain-action';copy.type='button';copy.textContent='Copiar Pix copia e cola';copy.onclick=()=>navigator.clipboard.writeText(d.brcode);area.append(copy);
    const upload=document.createElement('input');upload.type='file';upload.accept='application/pdf,image/jpeg,image/png';area.append(upload);
    const send=document.createElement('button');send.type='button';send.className='primary';send.textContent='Enviar comprovante da correção';area.append(send);
    const receiptStatus=document.createElement('p');area.append(receiptStatus);
    if(d.status!=='AGUARDANDO_PIX'){send.disabled=true;receiptStatus.textContent='Comprovante já enviado. Aguardando conferência bancária.'}
    send.onclick=async()=>{
     const file=upload.files?.[0];if(!file||!['application/pdf','image/jpeg','image/png'].includes(file.type)||file.size<=0||file.size>5*1024*1024){receiptStatus.textContent='Selecione PDF/JPG/PNG de até 5 MB.';return}
     send.disabled=true;receiptStatus.textContent='Enviando comprovante…';
     try{
      const ext=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg';
      const path=currentUser.id+'/'+item.id+'/'+crypto.randomUUID()+'.'+ext;
      const {error:storageError}=await db.storage.from('academy-pix-comprovantes').upload(path,file,{contentType:file.type,upsert:false});
      if(storageError)throw Error(storageError.message);
      const {data:res,error:reqErr}=await db.functions.invoke('academy-group-extra-pix',{body:{action:'submit',order_id:d.order_id,file_path:path,file_name:file.name}});
      if(reqErr||res?.error)throw Error(res?.message||res?.error||reqErr?.message);
      receiptStatus.textContent='Comprovante recebido. Após a confirmação do crédito, a correção ficará liberada.';
     }catch(ex){send.disabled=false;receiptStatus.textContent='Falha no envio: '+ex.message}
    };
    result.textContent='Pagamento exclusivamente por Pix direto. Confirme os dados do recebedor no aplicativo do banco.';
   }catch(e){result.textContent='Não foi possível iniciar o Pix: '+e.message}
   finally{paid.disabled=false}
  };
 }
 card.append(root);
}

function attachManualPix(card,item,pay){
 const panel=document.createElement('details');panel.className='academy-pix-panel academy-pix-manual';
 const summary=document.createElement('summary');summary.textContent='Ou pagar por Pix direto à Editora UJN';panel.append(summary);
 const body=document.createElement('div');body.className='academy-pix-inner';
 const status=document.createElement('p');status.textContent='Escaneie o QR Code ou copie a chave CNPJ. Confira o beneficiário no aplicativo do seu banco antes de pagar.';body.append(status);
 const info=document.createElement('div');info.className='academy-pix-payment-info';body.append(info);
 const qrBox=document.createElement('div');qrBox.className='academy-pix-qr';qrBox.setAttribute('aria-label','QR Code Pix da editora');body.append(qrBox);
 const actions=document.createElement('div');actions.className='academy-pix-copy-actions';
 const copyKey=document.createElement('button');copyKey.type='button';copyKey.textContent='Copiar chave Pix';actions.append(copyKey);
 const copyCode=document.createElement('button');copyCode.type='button';copyCode.textContent='Copiar Pix Copia e Cola';actions.append(copyCode);
 body.append(actions);
 const copyStatus=document.createElement('small');copyStatus.setAttribute('role','status');body.append(copyStatus);
 const box=document.createElement('div');box.className='academy-pix-receipt';
 const heading=document.createElement('strong');heading.textContent='Já pagou pelo Pix?';box.append(heading);
 const description=document.createElement('p');description.textContent='Envie o comprovante em PDF, JPG ou PNG (até 5 MB). A equipe confirma depois de conferir o crédito no extrato da Editora.';box.append(description);
 const upload=document.createElement('input');upload.type='file';upload.accept='.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';upload.setAttribute('aria-label','Comprovante de pagamento Pix');box.append(upload);
 const submit=document.createElement('button');submit.type='button';submit.className='plain-action';submit.textContent='Enviar comprovante';box.append(submit);
 const feedback=document.createElement('p');feedback.className='academy-pix-upload-status';feedback.setAttribute('role','status');box.append(feedback);
 body.append(box);panel.append(body);card.append(panel);
 let config=null,loading=false;
 async function invoke(body){
  const {data,error}=await db.functions.invoke('academy-manual-pix',{body:{request_id:item.id,...body}});
  if(error||data?.error){let msg=data?.message||data?.error||error?.message||'Não foi possível processar';if(error?.context){try{const payload=await error.context.json();msg=payload.message||payload.error||msg}catch{}}throw Error(msg)}
  return data;
 }
 const copy=async text=>{try{await navigator.clipboard.writeText(text);copyStatus.textContent='Copiado! Abra o aplicativo do banco e confira o beneficiário.'}catch{copyStatus.textContent='Selecione e copie a chave Pix abaixo.'}};
 copyKey.onclick=()=>copy('53275018000162');
 copyCode.onclick=()=>{if(config?.brcode)copy(config.brcode)};
 async function load(){
  if(loading)return;loading=true;status.textContent='Preparando QR Code Pix…';
  try{
   config=await invoke({action:'info'});
   info.replaceChildren();
   const amount=document.createElement('strong');amount.textContent=(config.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});info.append(amount);
   const key=document.createElement('p');key.textContent='Chave Pix CNPJ: '+config.pix_key_display;info.append(key);
   const beneficiary=document.createElement('small');beneficiary.textContent='Identificação informada: '+config.beneficiary_label+' · '+config.city+'. Confira o titular real no banco antes de confirmar.';info.append(beneficiary);
   qrBox.replaceChildren();
   if(config.brcode&&window.QRCode){new window.QRCode(qrBox,{text:config.brcode,width:220,height:220,correctLevel:window.QRCode.CorrectLevel.M})}
   else if(config.brcode){const fallback=document.createElement('textarea');fallback.readOnly=true;fallback.value=config.brcode;fallback.rows=4;fallback.setAttribute('aria-label','Código Pix para copiar');qrBox.append(fallback)}
   else{qrBox.textContent='O pagamento já foi concluído ou não está disponível.'}
   status.textContent='Pix direto, sem intermediário. A confirmação do pagamento é manual após conferência bancária.';
   const pending=(config.receipts||[]).find(x=>x.status==='PENDENTE');
   const confirmed=(config.receipts||[]).find(x=>x.status==='CONFIRMADO');
   if(pending){upload.disabled=true;submit.disabled=true;feedback.textContent='Comprovante recebido em '+new Date(pending.created_at).toLocaleString('pt-BR')+'. Aguardando conferência pela equipe.'}
   if(confirmed){upload.disabled=true;submit.disabled=true;feedback.textContent='Pagamento confirmado pela equipe.'}
  }catch(e){status.textContent='Não foi possível carregar o Pix: '+e.message}
  finally{loading=false}
 }
 panel.addEventListener('toggle',()=>{if(panel.open&&!config)load()});
 submit.onclick=async()=>{
  if(!config?.eligible){feedback.textContent='Pagamento não habilitado para este pedido.';return}
  const file=upload.files?.[0];if(!file){feedback.textContent='Selecione o comprovante antes de enviar.';return}
  const types=['application/pdf','image/jpeg','image/png'];
  if(!types.includes(file.type)||file.size===0||file.size>5*1024*1024){feedback.textContent='Use PDF, JPG ou PNG com até 5 MB.';return}
  submit.disabled=true;feedback.textContent='Enviando comprovante…';
  let path='';
  try{
   const ext=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg';
   path=currentUser.id+'/'+item.id+'/'+crypto.randomUUID()+'.'+ext;
   const {error}=await db.storage.from('academy-pix-comprovantes').upload(path,file,{contentType:file.type,upsert:false});
   if(error)throw Error('Não foi possível anexar o arquivo: '+error.message);
   const result=await invoke({action:'submit',file_path:path,file_name:file.name});
   feedback.textContent=result.message||'Comprovante recebido para conferência.';
   upload.disabled=true;config=null;
  }catch(e){feedback.textContent=e.message;submit.disabled=false}
 };
}

function resetEdit(){
 editingRequestId=null;
 $('request').reset();
 $('request-title').textContent='Pedir um certificado';
 $('request-submit').textContent='Enviar meu pedido';
 display('cancel-edit',false);display('edit-notice',false);
}
$('cancel-edit').onclick=()=>{resetEdit();message('request-status','Edição cancelada. Nenhuma alteração foi salva.')};
async function editRequest(item){
 const {data,error}=await db.from('academy_requests').select('id,user_id,activity,activity_type,start_date,end_date,hours_declared,description,participants_count,teaching_activity,status').eq('id',item.id).eq('user_id',currentUser.id).maybeSingle();
 if(error||!data){message('evidence-status','Não conseguimos abrir este pedido para corrigir. Tente novamente.');return}
 if(!['ENVIADA','EM_ANALISE','PENDENTE_DOCUMENTOS','INCONCLUSIVO'].includes(data.status)){message('evidence-status','Este pedido já está em uma etapa que exige ajuda da equipe. Abra “Ajuda” para pedir uma correção.');return}
 editingRequestId=data.id;
 $('activity').value=data.activity||'';
 const type=$('activity-type');if(![...type.options].some(o=>o.value===data.activity_type)){const opt=document.createElement('option');opt.value=data.activity_type;opt.textContent=data.activity_type;type.appendChild(opt)}type.value=data.activity_type;
 $('start').value=data.start_date||'';
 $('end').value=data.end_date||'';
 $('hours').value=String(data.hours_declared??'');$('participants').value=data.participants_count??'';$('teaching').value=data.teaching_activity?'true':'';
 $('description').value=data.description||'';
 $('request-title').textContent='Corrigir dados existente';
 $('request-submit').textContent='Salvar alterações';
 display('cancel-edit',true);display('edit-notice',true);
 message('request-status','Corrigindo o pedido '+data.id.slice(0,8)+'. Revise os campos e clique em Salvar alterações.');
 window.academyOpenSection?.('new-request');window.academyWizardSetStep?.(1);$('request').scrollIntoView({behavior:'smooth',block:'start'});
}
async function deleteRequest(item){
 if(!confirm('Cancelar o pedido "'+item.activity+'"? Ele será cancelado e sairá do seu painel. O registro do cancelamento será mantido.'))return;
 const {error}=await db.rpc('academy_student_change_request',{p_id:item.id,p_action:'EXCLUIR'});
 message('evidence-status',error?'Não foi possível cancelar: '+error.message:'Pedido cancelado.');
 if(!error)await listRequests()
}
async function loadNotificationPreferences(){
 if(!currentUser)return;
 const userId=currentUser.id;
 const [{data,error},{data:profile}]=await Promise.all([db.from('academy_notification_preferences').select('email_enabled,whatsapp_phone,whatsapp_opt_in').eq('user_id',userId).maybeSingle(),db.from('academy_profiles').select('whatsapp_phone').eq('user_id',userId).maybeSingle()]);
 if(currentUser?.id!==userId)return;
 if(error){message('notify-preferences-status','Preferências indisponíveis. Tente novamente.');return}
 $('notify-email').checked=data?.email_enabled??true;
 $('notify-whatsapp-phone').value=data?.whatsapp_phone||profile?.whatsapp_phone||'';
 $('notify-whatsapp-consent').checked=!!data?.whatsapp_opt_in;
}
$('notification-preferences').addEventListener('submit',async e=>{
 e.preventDefault();const {data:{user}}=await db.auth.getUser();if(!user)return;
 const consent=$('notify-whatsapp-consent').checked,raw=$('notify-whatsapp-phone').value.trim(),phone=normalizeRegistrationPhone(raw);
 if((raw||consent)&&!phone){message('notify-preferences-status','Informe o número com DDI e DDD, por exemplo +5531999999999.');return}
 const {data:old,error:readError}=await db.from('academy_notification_preferences').select('whatsapp_phone,whatsapp_opt_in,whatsapp_opt_in_at').eq('user_id',user.id).maybeSingle();
 if(readError){message('notify-preferences-status','Não foi possível consultar suas preferências. Tente novamente.');return}
 const retained=old?.whatsapp_opt_in&&old?.whatsapp_phone===phone&&old?.whatsapp_opt_in_at;
 const payload={user_id:user.id,email_enabled:$('notify-email').checked,whatsapp_phone:phone||null,whatsapp_opt_in:consent,whatsapp_opt_in_at:consent?(retained||new Date().toISOString()):null,updated_at:new Date().toISOString()};
 const {error}=await db.from('academy_notification_preferences').upsert(payload,{onConflict:'user_id'});
 if(!error)$('notify-whatsapp-phone').value=phone;
 message('notify-preferences-status',error?'Não foi possível salvar as preferências. Tente novamente.':consent?'Autorização salva. Os avisos de movimentação serão enviados pela Central UJN quando disponíveis.':'Preferências salvas. Avisos por WhatsApp desativados.');
});
let refreshTicket=0,lastLoadedUserId=null,authRecoveryRetry=0,pendingContactUser=null;
const whatsappFormat='Informe um WhatsApp com DDI e DDD. Exemplo: +55 (31) 99999-9999.';
function normalizeRegistrationPhone(value){
 const raw=String(value||'').trim();
 if(!/^\+?[0-9 ().-]+$/.test(raw))return '';
 let phone=raw.replace(/[ ().-]/g,'');
 if(!phone.startsWith('+'))phone=/^[1-9][0-9][0-9]{8,9}$/.test(phone)?'+55'+phone:'+'+phone;
 if(!/^\+[1-9][0-9]{7,14}$/.test(phone))return '';
 if(phone.startsWith('+55')&&!/^\+55[1-9][0-9][0-9]{8,9}$/.test(phone))return '';
 return phone;
}
async function saveRegistrationContact(userId,fullName,phone){
 const profile={full_name:fullName,whatsapp_phone:phone};
 const {error}=await db.from('academy_profiles').insert({...profile,user_id:userId});
 if(!error)return;
 if(error.code!=='23505')throw error;
 const {error:updateError}=await db.from('academy_profiles').update(profile)
  .eq('user_id',userId).is('whatsapp_phone',null);
 if(updateError)throw updateError;
}
for(const id of ['register-whatsapp','academy-contact-phone']){
 $(id).addEventListener('input',()=>$(id).setCustomValidity(''));
}
$('academy-contact-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const input=$('academy-contact-phone'),phone=normalizeRegistrationPhone(input.value);
 if(!phone){input.setCustomValidity(whatsappFormat);input.reportValidity();return}
 const userId=pendingContactUser;
 if(!userId)return;
 const fullName=$('academy-contact-name').value.trim();
 if(fullName.length<3){message('academy-contact-status','Informe seu nome completo.');return}
 const button=event.currentTarget.querySelector('button[type=submit]');
 button.disabled=true;
 message('academy-contact-status','Salvando seu contato…');
 try{
  await saveRegistrationContact(userId,fullName,phone);
  if(pendingContactUser===userId)await refresh();
 }catch{
  if(pendingContactUser===userId)message('academy-contact-status','Não foi possível salvar o WhatsApp. Tente novamente.');
 }finally{button.disabled=false}
});
const authTimeout=(promise,ms=11000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('AUTH_TIMEOUT')),ms))]);
function showAuthRecovery(reason){
 display('loading-view',false);
 display('student-view',false);
 display('academy-contact-view',false);
 display('visitor-view',true);
 authTab('login');
 message('login-status',reason||'Não foi possível recuperar sua sessão. Entre novamente ou tente reconectar.');
 let button=$('academy-auth-retry');
 if(!button){button=document.createElement('button');button.type='button';button.id='academy-auth-retry';button.className='plain-action';button.textContent='Tentar reconectar';$('login-status').insertAdjacentElement('afterend',button);}
 button.hidden=false;button.disabled=false;
 button.onclick=async()=>{button.disabled=true;message('login-status','Verificando conexão…');await refresh();button.disabled=false};
}
async function refresh({explicitSignOut=false}={}){
 const ticket=++refreshTicket;
 if(explicitSignOut){
  currentUser=null;lastLoadedUserId=null;pendingContactUser=null;currentRevision++;
  $('academy-contact-form').reset();$('academy-contact-phone').setCustomValidity('');
  message('academy-contact-status','');
  display('academy-contact-view',false);
  display('loading-view',false);display('visitor-view',true);display('student-view',false);
  resetEdit();$('tracking').replaceChildren();$('student-email').textContent='';
  return;
 }
 let user=null,authError=null;
 try{
  const {data,error}=await authTimeout(db.auth.getUser());
  if(error&&error.name!=='AuthSessionMissingError')authError=error;else user=data?.user||null;
 }catch(e){authError=e}
 if(ticket!==refreshTicket)return;
 if(authError){
  // A remote session validation failure must not strand the application on a spinner.
  // Reuse an already validated user only for rendering; all data remains protected by RLS.
  if(currentUser){
   display('loading-view',false);display('visitor-view',false);display('student-view',true);
   message('request-status','A conexão está instável. Seus dados permanecem protegidos. Tente atualizar seus pedidos.');
   return;
  }
  // If the browser still holds a session, try once to restore it; backend RLS remains authoritative.
  let saved=null;
  try{const {data}=await authTimeout(db.auth.getSession(),4500);saved=data?.session?.user||null}catch{}
  if(ticket!==refreshTicket)return;
  if(!saved?.id){
   showAuthRecovery('Não foi possível confirmar sua conexão com o Academy. Clique em “Tentar reconectar” ou entre novamente.');
   return;
  }
  user=saved;
  if(!authRecoveryRetry){authRecoveryRetry=1;setTimeout(()=>refresh(),2200)}
 }else authRecoveryRetry=0;
 if(!user){
  currentUser=null;lastLoadedUserId=null;pendingContactUser=null;currentRevision++;
  $('academy-contact-form').reset();$('academy-contact-phone').setCustomValidity('');
  message('academy-contact-status','');
  display('academy-contact-view',false);
  display('loading-view',false);display('visitor-view',true);display('student-view',false);
  resetEdit();$('tracking').replaceChildren();$('student-email').textContent='';
  return;
 }
 const userChanged=currentUser?.id!==user.id;
 if(userChanged){
  let profile;
  const metadata=user.user_metadata||{};
  const declaredPhone=normalizeRegistrationPhone(metadata.academy_registration_whatsapp);
  try{
   const result=await authTimeout(db.from('academy_profiles').select('full_name,whatsapp_phone').eq('user_id',user.id).maybeSingle());
   if(ticket!==refreshTicket)return;
   if(result.error)throw result.error;
   profile=result.data;
  }catch{
   if(ticket===refreshTicket)showAuthRecovery('Não foi possível consultar seu cadastro. Tente reconectar.');
   return;
  }
  const fullName=String(profile?.full_name||metadata.full_name||metadata.name||'').trim().slice(0,180);
  if(!profile?.whatsapp_phone&&declaredPhone&&fullName.length>=3){
   try{
    await authTimeout(saveRegistrationContact(user.id,fullName,declaredPhone));
    profile={full_name:fullName,whatsapp_phone:declaredPhone};
   }catch{
    // Keep the submitted number available for a manual retry below.
   }
  }
  if(ticket!==refreshTicket)return;
  if(!profile?.whatsapp_phone){
   currentUser=null;lastLoadedUserId=null;
   if(pendingContactUser!==user.id){
    $('academy-contact-name').value=fullName;
    $('academy-contact-phone').value=declaredPhone;
    $('academy-contact-phone').setCustomValidity('');
   }
   pendingContactUser=user.id;
   message('academy-contact-status',declaredPhone?'Confirme os dados para concluir o cadastro.':'');
   display('loading-view',false);display('visitor-view',false);display('student-view',false);
   display('academy-contact-view',true);
   return;
  }
 }
 currentUser=user;pendingContactUser=null;
 $('academy-contact-form').reset();
 message('academy-contact-status','');
 display('academy-contact-view',false);
 display('loading-view',false);display('visitor-view',false);display('student-view',true);
 $('student-email').textContent='Conectado como '+user.email;
 const retry=$('academy-auth-retry');if(retry)retry.hidden=true;
 if(!userChanged&&lastLoadedUserId===user.id)return;
 lastLoadedUserId=user.id;
 await Promise.allSettled([listRequests(),loadActivityTypes(),loadNotificationPreferences()]);
}
$('register').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;if(!form.reportValidity())return;const full_name=$('name').value.trim(),email=$('email').value.trim(),password=$('password').value;
 if(full_name.length<3||password.length<12){message('registration-status','Informe nome e senha de pelo menos 12 caracteres.');return}
 const phoneInput=$('register-whatsapp'),phone=normalizeRegistrationPhone(phoneInput.value);
 if(!phone){phoneInput.setCustomValidity(whatsappFormat);phoneInput.reportValidity();return}
 const button=form.querySelector('button[type=submit]');
 button.disabled=true;
 message('registration-status','Criando conta…');
 try{
  const {error}=await db.auth.signUp({email,password,options:{
   emailRedirectTo:location.origin+'/academy/portal/',
   data:{full_name,academy_registration_whatsapp:phone}
  }});
  if(error)throw error;
  form.reset();
  message('registration-status','Confira seu e-mail, confirme a conta e depois entre no portal.');
 }catch(error){
  message('registration-status','Não foi possível concluir o cadastro: '+error.message);
 }finally{
  $('password').value='';
  button.disabled=false;
 }
});
$('academy-login').addEventListener('submit',async e=>{e.preventDefault();if(!e.currentTarget.reportValidity())return;
 message('login-status','Autenticando…');
 const {error}=await db.auth.signInWithPassword({email:$('login-email').value.trim(),password:$('login-password').value});
 $('login-password').value='';
 message('login-status',error?'Não foi possível entrar: '+error.message:'');
 if(!error)await refresh();
});
$('academy-reset').onclick=async()=>{const email=$('login-email').value.trim();if(!email){message('login-status','Digite seu e-mail para recuperar a senha.');return}
 const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/academy/portal/'});
 message('login-status',error?'Erro na recuperação: '+error.message:'Se o endereço estiver cadastrado, você receberá um e-mail de recuperação.');
};
$('academy-new-password').addEventListener('submit',async e=>{e.preventDefault();if(!e.currentTarget.reportValidity())return;
 const {error}=await db.auth.updateUser({password:$('academy-new-pass').value});$('academy-new-pass').value='';
 message('login-status',error?'Erro: '+error.message:'Senha alterada. Entre com seus dados.');if(!error)display('academy-new-password',false);
});
$('academy-logout').onclick=$('academy-contact-logout').onclick=async()=>{
 await db.auth.signOut();
 await refresh();
};
async function listEvidence(){if(!currentUser)return;const el=$('evidence-list');el.replaceChildren();const {data,error}=await db.from('academy_evidence').select('file_name,review_status,request_id,created_at').order('created_at',{ascending:false}).limit(100);if(error){el.textContent='Não foi possível carregar comprovantes: '+error.message;return}(data||[]).forEach(x=>{const p=document.createElement('p');p.className='notice';p.textContent=x.file_name+' — '+x.review_status+' — '+x.request_id.slice(0,8);el.append(p)})}
async function uploadEvidenceFile(file,requestId){
 const {data:{user}}=await db.auth.getUser();
 if(!user){message('evidence-status','Faça login novamente.');return false}
 if(!file||!requestId){message('evidence-status','Selecione um protocolo e um arquivo.');return false}
 const ownership=await db.from('academy_requests').select('id,status').eq('id',requestId).eq('user_id',user.id).maybeSingle();
 if(ownership.error||!ownership.data){message('evidence-status','Protocolo não encontrado nesta conta.');await listRequests();return false}
 if(!['ENVIADA','EM_ANALISE','PENDENTE_DOCUMENTOS','INCONCLUSIVO'].includes(ownership.data.status)){message('evidence-status','Não é possível enviar novos documentos para este pedido. Fale com a equipe em “Ajuda”.');return false}
 if(!$('evidence-category').value){message('evidence-status','Escolha o tipo de documento que você vai enviar.');return false}
 const allowed={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
 if(file.size>10485760||file.size===0||!allowed[file.type]){message('evidence-status','Não conseguimos usar este arquivo. Envie um PDF ou uma foto JPG ou PNG, com até 10 MB.');return false}
 const path=user.id+'/'+requestId+'/'+crypto.randomUUID()+'.'+allowed[file.type];
 const submit=$('evidence-upload').querySelector('button[type=submit]'),drive=$('drive-picker-button');
 if(submit)submit.disabled=true;if(drive)drive.disabled=true;
 try{
  message('evidence-status','Enviando seu arquivo. Aguarde até terminar…');
  const {error:up}=await db.storage.from('academy-evidencias').upload(path,file,{contentType:file.type,upsert:false});
  if(up){message('evidence-status','Falha no upload: '+up.message);return false}
  const {data:evidenceRow,error:insert}=await db.from('academy_evidence').insert({request_id:requestId,file_path:path,file_name:file.name.slice(0,240),category:$('evidence-category').value}).select('id').single();
  if(insert){
   await db.storage.from('academy-evidencias').remove([path]);
   message('evidence-status','Falha ao associar o arquivo ao protocolo: '+insert.message);return false
  }
  if(evidenceRow?.id) await db.functions.invoke('academy-modules',{body:{action:'document_seal',id:evidenceRow.id}}).catch(()=>null);
  $('evidence-file').value='';
  message('evidence-status','Arquivo enviado. Confira se você já enviou os quatro tipos de documento.');
  await listEvidence();
  return true
 }catch(e){message('evidence-status','Erro no envio: '+String(e.message||e));return false}
 finally{if(submit)submit.disabled=false;if(drive)drive.disabled=false}
}
window.academyUploadEvidence=uploadEvidenceFile;
window.academyRefreshRequests=async()=>{await listRequests();await listEvidence();};
$('evidence-upload').addEventListener('submit',async e=>{
 e.preventDefault();if(!e.target.reportValidity())return;
 await uploadEvidenceFile($('evidence-file').files[0],$('evidence-request').value);
});
$('request').addEventListener('submit',async e=>{e.preventDefault();if(!e.currentTarget.reportValidity())return;
 const {data:auth,error:authError}=await db.auth.getUser();if(authError||!auth.user){message('request-status','Sessão encerrada. Entre novamente.');await refresh();return}
 const item={activity:$('activity').value.trim(),activity_type:$('activity-type').value,start_date:$('start').value,end_date:$('end').value,hours_declared:Number($('hours').value),description:$('description').value.trim(),participants_count:Number($('participants').value),teaching_activity:$('teaching').value==='true'};
 if(item.end_date<item.start_date||item.description.length<15){message('request-status','Verifique as datas e a descrição (mínimo de 15 caracteres).');return}
 const isEditing=!!editingRequestId;
 message('request-status',isEditing?'Salvando alterações…':'Enviando seu pedido…');
 const submit=$('request-submit');submit.disabled=true;
 const {error}=isEditing
  ? await db.rpc('academy_student_policy_edit',{p_id:editingRequestId,p_activity:item.activity,p_activity_type:item.activity_type,p_start_date:item.start_date,p_end_date:item.end_date,p_hours:item.hours_declared,p_description:item.description,p_participants:item.participants_count,p_teaching:item.teaching_activity})
  : await db.from('academy_requests').insert(item);
 submit.disabled=false;
 const outcome=error?(isEditing?'Não foi possível salvar: ':'Não conseguimos enviar seu pedido: ')+error.message:(isEditing?'Dados corrigidos. A equipe vai conferir seu pedido novamente.':'Pedido recebido. Agora envie as fotos e os documentos para a equipe conferir.');
 if(!error){resetEdit();await listRequests();window.dispatchEvent(new Event('academy-request-saved'))}message('request-status',outcome);
});
db.auth.onAuthStateChange(event=>{
 if(event==='PASSWORD_RECOVERY'){display('academy-contact-view',false);display('student-view',false);display('visitor-view',true);authTab('login');display('academy-new-password',true);message('login-status','Defina sua nova senha abaixo.');return}
 if(event==='SIGNED_OUT'){setTimeout(()=>refresh({explicitSignOut:true}),0);return}
 if(event==='SIGNED_IN'){setTimeout(()=>refresh(),0)}
 // TOKEN_REFRESHED and INITIAL_SESSION must not reset the visible page or refetch every form.
});
await refresh();
})();