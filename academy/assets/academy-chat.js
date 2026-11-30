/* Additive assistant: existing portal forms and navigation remain available. */
(()=>{
 const $=id=>document.getElementById(id);if(!$('academy-chat'))return;
 const menu=['Novo pedido','Meus pedidos','Documentos','Pagamento','Certificado','Regras','Falar com a equipe'];let busy=false,loaded=false,owner=null,pending=null;
 function eventId(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
 const status=s=>{$('chat-status').textContent=s;};
 function choices(items=menu){$('chat-choices').replaceChildren();for(const text of items){const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label','Escolher: '+text);b.onclick=()=>send(text);$('chat-choices').append(b);}}
 function message(text,who='assistant',links=[]){const box=document.createElement('article');box.className='chat-message '+who;const label=document.createElement('strong');label.textContent=who==='user'?'Você':'Assistente Academy';const p=document.createElement('p');p.textContent=text;box.append(label,p);for(const item of links){try{const u=new URL(item.url);if(u.protocol!=='https:')continue;const a=document.createElement('a');a.href=u.href;a.textContent=item.label;a.target='_blank';a.rel='noopener noreferrer';box.append(a);}catch{}}$('chat-log').append(box);$('chat-log').scrollTop=$('chat-log').scrollHeight;}
 async function call(body,endpoint='academy-chat'){const db=window.academyDb;if(!db)throw Error('Aguarde a conexão ou entre novamente.');const {data,error}=await db.functions.invoke(endpoint,{body});if(error||data?.error){let msg=data?.error;try{if(!msg&&error?.context)msg=(await error.context.json()).error;}catch{}throw Error(msg||'Não foi possível conectar. Tente novamente.');}return data;}
 function lock(value){busy=value;$('chat-send').disabled=value;$('chat-file').disabled=value;for(const b of $('chat-choices').querySelectorAll('button'))b.disabled=value;}
 async function send(text,file){if(busy)return;if(!text&&!file)return;lock(true);status('Aguarde…');
 const fingerprint=file?file.name+':'+file.size+':'+file.lastModified:text;if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,id:eventId(),shown:false};
 try{let body={action:'message',event_id:pending.id,text};if(file){body=new FormData();body.append('event_id',pending.id);body.append('file',file);}if(!pending.shown){message(file?'Arquivo: '+file.name:text,'user');pending.shown=true;}const r=await call(body);message(r.text,'assistant',r.links);choices(r.choices);$('chat-text').value='';$('chat-file').value='';pending=null;status('');if(text==='Confirmar envio'||file)window.academyRefreshRequests?.();}catch(e){status(e.message+' Sua mensagem foi mantida. Reenvie para tentar novamente.');}finally{lock(false);}}
 async function history(){if(loaded||busy)return;loaded=true;try{const before=$('chat-log').childElementCount;const data=await call({action:'history'});if($('chat-log').childElementCount!==before)return;$('chat-log').replaceChildren();for(const row of data.messages){message(row.input,'user');message(row.response.text,'assistant',row.response.links);}if(!data.messages.length)message('Olá! Vamos fazer uma coisa de cada vez. Escolha como posso ajudar.');choices(data.messages.at(-1)?.response?.choices||menu);$('chat-link-status').textContent=data.linked?'WhatsApp conectado: final '+data.phone_suffix+'.':'Nenhum WhatsApp conectado.';}catch(e){loaded=false;status(e.message);choices(menu);}}
 $('chat-form').onsubmit=e=>{e.preventDefault();send($('chat-text').value.trim());};$('chat-file').onchange=()=>{const f=$('chat-file').files[0];if(!f)return;if(f.size>10485760||!f.size){status('Envie um arquivo válido de até 10 MB.');$('chat-file').value='';return;}if(!/^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type)){status('Envie apenas PDF, JPG ou PNG.');$('chat-file').value='';return;}$('chat-file-hint').textContent='Enviando: '+f.name;send('',f).finally(()=>{$('chat-file-hint').textContent='PDF, JPG ou PNG · até 10 MB';});};
 function showLink(command=''){
  const link=$('chat-link-open');
  $('chat-link-code').textContent=command;
  link.hidden=!command;
  if(command)link.href='https://wa.me/553189474110?text='+encodeURIComponent(command);
  else link.removeAttribute('href');
 }
 async function changeLink(action){
  if(busy||$('chat-link').disabled)return;
  $('chat-link').disabled=$('chat-unlink').disabled=true;
  const currentOwner=owner;
  showLink();
  try{
   const result=await call({action},'ujn-central');
   if(currentOwner!==owner)return;
   if(action==='link'&&!/^VINCULAR [a-f0-9]{64}$/i.test(result.command||''))throw Error('Não foi possível gerar o código. Tente novamente.');
   showLink(action==='link'?result.command:'');
   $('chat-link-status').textContent=action==='link'?'Código criado. Abra o WhatsApp e envie a mensagem.':'WhatsApp desconectado.';
  }catch(error){
   if(currentOwner===owner)$('chat-link-status').textContent=error.message;
  }finally{
   $('chat-link').disabled=$('chat-unlink').disabled=false;
  }
 }
 $('chat-link').onclick=()=>changeLink('link');
 $('chat-unlink').onclick=()=>changeLink('unlink');
 function openLinkHelp(){
  $('chat-link').closest('details').open=true;
  history();
 }
 document.addEventListener('click',e=>{if(e.target.closest('a[href="#academy-chat"]'))history();});window.addEventListener('hashchange',()=>{if(location.hash==='#academy-chat')openLinkHelp();});
 function boot(){const db=window.academyDb;if(!db)return;db.auth.onAuthStateChange((event,session)=>{const id=session?.user?.id||null;if(id!==owner){const previous=owner;owner=id;loaded=false;if(previous!==null||id===null){pending=null;$('chat-log').replaceChildren();showLink();$('chat-link-status').textContent='';choices(menu);}}if(id&&location.hash==='#academy-chat')setTimeout(history,0);});if(location.hash==='#academy-chat')openLinkHelp();}
 choices(menu);setTimeout(boot,500);
})();
