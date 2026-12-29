import {PDFDocument,StandardFonts,rgb} from "npm:pdf-lib@1.17.1";
import QRCode from "npm:qrcode@1.5.4";
const navy=rgb(.10,.18,.27),gold=rgb(.66,.49,.23),mist=rgb(.985,.979,.962),muted=rgb(.37,.40,.43),teal=rgb(.08,.38,.39);
const ascii=(t,max=220)=>String(t??"").normalize("NFC").replace(/[\u2018\u2019]/g,"'").replace(/[\u2013\u2014]/g,"-").replace(/[^\x20-\x7E\u00A0-\u00FF]/g," ").replace(/\s+/g," ").trim().slice(0,max);
const formatDate=t=>{const match=String(t||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return match?match[3]+"/"+match[2]+"/"+match[1]:ascii(t,12)};
function split(text,font,size,maxWidth,limit=2){const words=ascii(text).split(" ");let lines=[],line="";for(const word of words){const cand=line?line+" "+word:word;if(font.widthOfTextAtSize(cand,size)>maxWidth&&line){lines.push(line);line=word}else line=cand}if(line)lines.push(line);return lines.slice(0,limit)}
async function pngData(url){const img=await QRCode.toDataURL(url,{width:240,margin:1,errorCorrectionLevel:"M"});const raw=atob(img.split(",")[1]);return Uint8Array.from(raw,c=>c.charCodeAt(0))}
export async function renderDiploma({name,activity,startDate,endDate,hours,code,verifyUrl,reportUrl,isSandbox,issuedOn,summary={}}){
 const doc=await PDFDocument.create(),page=doc.addPage([842,595]);
 const serif=await doc.embedFont(StandardFonts.TimesRoman),serifBold=await doc.embedFont(StandardFonts.TimesRomanBold),sans=await doc.embedFont(StandardFonts.Helvetica),sansBold=await doc.embedFont(StandardFonts.HelveticaBold);
 const box=(x,y,width,height,borderColor,borderWidth=1)=>page.drawRectangle({x,y,width,height,borderColor,borderWidth});
 const center=(text,y,size,font=serif,color=navy)=>{const value=ascii(text);const width=font.widthOfTextAtSize(value,size);page.drawText(value,{x:(842-width)/2,y,size,font,color})};
 const left=(text,x,y,size=11,font=sans,color=navy)=>page.drawText(ascii(text),{x,y,size,font,color});
 const line=(x1,y1,x2,y2,color=gold,thickness=.65)=>page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},color,thickness});
 const centerParagraph=(content,y,font,size,maxWidth,maxLines=4,leading=18)=>{
  const rows=split(content,font,size,maxWidth,maxLines);
  rows.forEach((row,i)=>center(row,y-i*leading,size,font,navy));
  return y-rows.length*leading;
 };
 // First page follows the public certificate.html reference: white paper, thin gold border,
 // institutional wordmark and circular seal, centered academic statement, three-column footer.
 page.drawRectangle({x:0,y:0,width:842,height:595,color:rgb(1,1,1)});
 box(18,18,806,559,gold,1.55);
 left("EDITORA UJN",56,533,17,sansBold,navy);
 left("P R O T O C O L O  A C A D E M Y",56,516,7.6,sans,muted);
 page.drawCircle({x:748,y:526,size:27,borderColor:gold,borderWidth:1.55,color:rgb(1,1,1)});
 page.drawText("UJN",{x:734,y:534,size:10.5,font:sansBold,color:gold});
 page.drawText("ACADEMY",{x:727.5,y:521,size:8.6,font:sansBold,color:gold});
 line(56,492,786,492,rgb(.81,.76,.66),.7);
 center("R E G I S T R O   D E   V E R I F I C A Ç Ã O   D O C U M E N T A L",464,7.7,sansBold,gold);
 center("ATESTADO ACADÊMICO",422,31,sansBold,navy);
 centerParagraph("A Editora UJN atesta que, no âmbito de seu procedimento independente de análise documental,",387,sans,11.2,740,2,16);
 center("examinou evidências relacionadas à participação de",354,11.2,sans,navy);
 let nameSize=24;const fullName=ascii(name,105);
 while(nameSize>15&&sansBold.widthOfTextAtSize(fullName,nameSize)>710)nameSize-=.5;
 center(fullName,309,nameSize,sansBold,navy);
 line(96,293,746,293,rgb(.78,.83,.85),.7);
 let y=267;
 y=centerParagraph("na atividade "+ascii(activity,140)+", realizada entre "+formatDate(startDate)+" e "+formatDate(endDate)+".",y,sans,11.6,714,3,16);
 y-=5;
 y=centerParagraph("As evidências apresentadas foram examinadas e documentadas no relatório individual de verificação.",y,sans,10.5,708,3,15);
 y-=3;
 center("Carga horária documentalmente verificada: "+Number(hours).toLocaleString("pt-BR")+" horas",y,11.1,sansBold,teal);
 const qrA=await doc.embedPng(await pngData(verifyUrl)),qrB=await doc.embedPng(await pngData(reportUrl));
 page.drawImage(qrA,{x:66,y:91,width:83,height:83});
 page.drawImage(qrB,{x:695,y:91,width:83,height:83});
 left("QR 1 - AUTENTICIDADE",59,80,7.6,sansBold,teal);
 left("QR 2 - RELATÓRIO",694,80,7.6,sansBold,teal);
 line(258,149,585,149,rgb(.60,.65,.69),.8);
 center("Editora UJN - Unidade de Verificação Documental",134,10,sansBold,navy);
 center("Emissão: "+formatDate(issuedOn||new Date().toISOString()),116,9,sans,muted);
 center("Identificador: "+ascii(code,34),101,8.6,sans,muted);
 center("CNPJ 53.275.018/0001-62",85,8,sans,muted);
 page.drawRectangle({x:57,y:35,width:728,height:30,color:rgb(.945,.962,.968)});
 centerParagraph("A análise independente da Editora UJN não constitui certificação pelo organizador da atividade,",53,sans,7.7,708,2,10);
 center("homologação pelo MEC ou garantia de aproveitamento por instituição de ensino.",35.5,7.7,sans,muted);
 if(isSandbox){
  // Clearly distinguish genuine documentary analysis from payment-provider test environment.
  page.drawRectangle({x:255,y:67,width:332,height:18,color:rgb(.996,.96,.94)});
  center("AMBIENTE DE TESTES - SEM VALOR COMERCIAL",72,9.1,sansBold,rgb(.63,.21,.17));
 }
 
 // Verso: ementa declarada + rastreabilidade de acoes comprovadas, sem inventar conteudo curricular.
 // Um eventual excesso e resumido com indicacao do relatorio publico de verificacao.
 const second=doc.addPage([842,595]);
 second.drawRectangle({x:0,y:0,width:842,height:595,color:mist});
 second.drawRectangle({x:18,y:18,width:806,height:559,borderColor:gold,borderWidth:1.8});
 second.drawRectangle({x:27,y:27,width:788,height:541,borderColor:navy,borderWidth:.5});
 const put=(value,x,y,size=10,font=sans,color=navy)=>second.drawText(ascii(value,400),{x,y,size,font,color});
 const sep=y=>second.drawLine({start:{x:56,y},end:{x:786,y},thickness:.55,color:gold});
 put("PROTOCOLO ACADEMY  /  MEMORIAL DA ATIVIDADE",55,548,10,sansBold,teal);
 put("EMENTA E RELATORIO DE VERIFICACAO DOCUMENTAL",55,513,21,serifBold,navy);
 sep(498);
 put("Atividade: "+ascii(activity,85),55,479,12,sansBold,navy);
 put("Participante: "+ascii(name,95),55,461,10,sans,muted);
 put("Periodo: "+formatDate(startDate)+" a "+formatDate(endDate)+"   |   Participantes informados: "+(summary.participantsCount??"nao informado"),55,445,9.5,sans,muted);
 put("Horas declaradas: "+(summary.declaredHours??hours)+"   |   Horas documentalmente verificadas: "+hours,55,430,10.5,sansBold,teal);
 y=405; // reset the existing layout cursor for the verso
 const section=(title)=>{put(title.toUpperCase(),55,y,10,sansBold,teal);y-=14;};
 const paragraph=(value,maxLines=3)=>{const parts=split(value||"Nao informado nos documentos apresentados.",sans,9.3,716,maxLines);for(const line of parts){put(line,58,y,9.3,sans,navy);y-=12;}y-=5};
 section("Ementa declarada pelo solicitante");
 paragraph(summary.description||"Nao informada no protocolo.",3);
 section("Objetivo e natureza da atividade");
 paragraph("Registro de "+ascii(summary.activityType||activity,90)+". A finalidade e os conteudos estao restritos a descricao e aos documentos apresentados; este memorial nao acrescenta competencias ou disciplinas nao comprovadas.",3);
 section("Acoes registradas e criterios de verificacao");
 const actual=(Array.isArray(summary.events)?summary.events:[]).filter(e=>e&&typeof e.event_type==="string");
 const titles={
  PROTOCOLO_CRIADO:"Registro e abertura do pedido",
  DOCUMENTO_ENVIADO:"Recebimento de comprovacoes",
  PROTOCOLO_APROVADO:"Aprovacao documental do protocolo",
  COMPROVANTE_PIX_ENVIADO:"Envio de comprovante financeiro",
  PAGAMENTO_CONFIRMADO:"Confirmacao financeira registrada",
  CERTIFICADO_EMITIDO:"Emissao e registro do certificado"
 };
 const seen=new Set();
 const audit=[];
 for(const e of actual){
  if(!titles[e.event_type]||seen.has(e.event_type))continue;
  seen.add(e.event_type);
  audit.push(formatDate(e.created_at)+" - "+titles[e.event_type]+".");
 }
 const steps=[
  "1. Protocolo da atividade e declaracao de periodo, participantes e carga horaria.",
  "2. Recebimento e classificacao de evidencias documentais associadas ao pedido.",
  "3. Analise individual e decisao sobre aceitacao das evidencias apresentadas.",
  "4. Conferencia humana da documentacao e homologacao das horas justificadas.",
  "5. Liberacao e confirmacao financeira antes da emissao do certificado.",
  "6. Emissao do PDF com registro verificavel e consulta publica de autenticidade."
 ];
 for(const step of (audit.length?audit:steps)){if(y<170)break;const lines=split(step,sans,8.9,715,2);for(const line of lines){put(line,58,y,8.9,sans,navy);y-=12;}y-=1}
 const evidence=Array.isArray(summary.evidences)?summary.evidences:[];
 if(y>125){section("Resultado documental");
 paragraph("Arquivos recebidos: "+evidence.length+"; validados: "+evidence.filter(e=>e.review_status==="VALIDADO").length+"; nao validados: "+evidence.filter(e=>e.review_status==="REPROVADO").length+". O reconhecimento refere-se apenas as horas e evidencias aprovadas.",2);}
 if(y>115){section("Documentos analisados (situacao final)");
 for(const e of evidence.slice(0,Math.max(0,Math.min(8,Math.floor((y-106)/13))))){
  put("- Evidencia "+(evidence.indexOf(e)+1)+" / "+ascii(e.category||"DOCUMENTO",18)+" ("+(e.review_status==="VALIDADO"?"VALIDADO":e.review_status==="REPROVADO"?"NAO VALIDADO":"EM ANALISE")+")",58,y,8.3,sans,navy);y-=13;
 }
 if(evidence.length>8)put("Documentacao adicional e historico: consultar o registro de verificacao.",58,y,8,sans,muted);
 }
 sep(87);
 put("Registro publico: "+ascii(code,35),55,72,9,sansBold,navy);
 put("Emissor: Editora Unified Journals Network - UJN LTDA  |  CNPJ 53.275.018/0001-62",55,57,8,sans,muted);
 put("Autenticidade e relatorio: www.protocolo.me/academy/validar/",55,43,8,sans,muted);
 if(isSandbox)put("HOMOLOGACAO TECNICA - SEM VALOR COMERCIAL",490,72,9,sansBold,rgb(.6,.2,.18));

 const bytes=await doc.save();
 return bytes;
}