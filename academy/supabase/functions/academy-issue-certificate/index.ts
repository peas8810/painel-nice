import {renderDiploma} from "./academy-certificate-art.ts";
import {providerSettings} from "./provider-config.ts";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import QRCode from "npm:qrcode@1.5.4";
const URL=Deno.env.get("SUPABASE_URL")||"",SR=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
let SECRET=Deno.env.get("ACADEMY_SIGNING_SECRET")||"";
async function loadSigningSecret(){
 if(SECRET.length>=32)return;
 const result=await api("/rest/v1/rpc/academy_certificate_signing_key","POST",{});
 if(typeof result!=="string"||result.length<64)throw new Error("SIGNING_KEY_NOT_READY");
 SECRET=result;
}
// Sandbox issuance may inherit the confirmed payment sandbox setting from the private provider vault.
// Production activation uses the same private provider configuration as checkout/webhook.
const BASE="https://www.protocolo.me/academy/validar/";
function response(status,x){return new Response(JSON.stringify(x),{status,headers:{"content-type":"application/json","access-control-allow-origin":"https://www.protocolo.me","access-control-allow-headers":"authorization,apikey,content-type,x-client-info"}})}
async function api(path,method="GET",payload,key=SR){
 const r=await fetch(URL+path,{method,headers:{"apikey":key,"authorization":"Bearer "+key,"content-type":"application/json","prefer":"return=representation"},body:payload===undefined?undefined:JSON.stringify(payload)});
 const content=await r.text();if(!r.ok)throw Error("Backend "+r.status+" "+content.slice(0,100));return content?JSON.parse(content):[];
}
async function authorized(req,requestId){
 const auth=req.headers.get("authorization")||"";
 if(auth==="Bearer "+SR)return true;
 const token=auth.replace(/^Bearer /,"");
 if(!token)return false;
 const user=await fetch(URL+"/auth/v1/user",{headers:{"apikey":ANON,"authorization":"Bearer "+token}});
 if(!user.ok)return false;
 const u=await user.json();
 const roles=await api("/rest/v1/academy_admin_members?select=user_id&user_id=eq."+encodeURIComponent(u.id)+"&enabled=eq.true&role=eq.SUPER_ADMIN");
 if(roles.length>0)return true;
 const owns=await api("/rest/v1/academy_requests?select=id&user_id=eq."+encodeURIComponent(u.id)+"&status=eq.APROVADO&id=eq."+encodeURIComponent(requestId));
 if(!owns?.length)return false;
 const paid=await api("/rest/v1/academy_payment_releases?select=request_id&payment_status=eq.PAGO_CONFIRMADO&request_id=eq."+encodeURIComponent(requestId));
 return paid?.length>0;
}
async function hmac(message){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message))),x=>x.toString(16).padStart(2,"0")).join("")}
async function sha256(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("")}
function pngData(raw){const b64=raw.split(",")[1],bin=atob(b64),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return bytes}
function fit(s,max=100){return String(s??"").replace(/[\r\n\t]+/g," ").slice(0,max)}
// StandardFonts.Helvetica accepts WinAnsi only. Normalize student/activity text before drawing.
function pdfText(s,max=100){return fit(s,max).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7E]/g," ")}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return response(200,{});
 if(req.method!=="POST")return response(405,{error:"Method"});
 if(!URL||!SR||!ANON)return response(503,{error:"Certificate infrastructure unavailable"});
 try{await loadSigningSecret()}catch{return response(503,{error:"Certificate signing configuration unavailable"})}
 let mode="disabled",settings;
 try{settings=await providerSettings();mode=settings("ACADEMY_ENABLE_ISSUANCE")||(settings("ACADEMY_ENABLE_PAYMENTS")==="sandbox"?"sandbox":"disabled")}catch{return response(503,{error:"Certificate provider settings unavailable"})}
 const enabled=mode==="sandbox"||(mode==="production"&&settings("ACADEMY_COMMERCIAL_RELEASE")==="approved"&&settings("ACADEMY_ENABLE_PAYMENTS")==="production");
 if(!enabled)return response(503,{error:"Certificate issuer disabled until sandbox configuration and tests"});
 try{
  const input=await req.json().catch(()=>({})),id=String(input.request_id||"");
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return response(400,{error:"Invalid request"});
  if(!(await authorized(req,id)))return response(403,{error:"Not authorized to issue this certificate"});
  if(mode==="production"&&!await api("/rest/v1/rpc/academy_commercial_ready","POST",{}))return response(409,{error:"Commercial validation checklist incomplete"});
  const [payments,requests,approvals,evidences,certs]=await Promise.all([
   api("/rest/v1/academy_payment_releases?select=payment_status,mp_payment_id,checkout_environment&request_id=eq."+id),
   api("/rest/v1/academy_requests?select=*&id=eq."+id),
   api("/rest/v1/academy_approvals?select=hours_verified&request_id=eq."+id),
   api("/rest/v1/academy_evidence?select=id,review_status,category,file_name&request_id=eq."+id),
   api("/rest/v1/academy_certificates?select=*&request_id=eq."+id)]);
  const pay=payments[0],p=requests[0],approval=approvals[0],cert=certs[0];
  const slots=await api("/rest/v1/academy_group_slots?select=legal_name,project_id&request_id=eq."+id);
  const groupSlot=slots?.[0]||null;
  const groupProjects=groupSlot?await api("/rest/v1/academy_group_projects?select=source_request_id,status,payment_confirmed_at,payment_reviewed_by,payment_receipt_path,unit_price_cents&id=eq."+groupSlot.project_id):[];
  const source=groupProjects?.[0];
  const groupPrepaid=!!(groupSlot&&source?.status==="PAGO_CONFIRMADO"&&source.payment_confirmed_at&&source.payment_reviewed_by&&source.payment_receipt_path&&pay?.payment_status==="PAGO_CONFIRMADO");
  const manual=pay?.payment_status==="PAGO_CONFIRMADO"&&!pay.mp_payment_id&&!groupPrepaid?
    await api("/rest/v1/academy_manual_pix_receipts?select=id,status,reviewed_at,reviewed_by,amount_cents&request_id=eq."+id+"&status=eq.CONFIRMADO"):null;
  const verifiedManual=!!manual?.some(x=>x.reviewed_at&&x.reviewed_by);
  if(mode==="production"&&pay?.checkout_environment!=="production"&&!verifiedManual&&!groupPrepaid)return response(409,{error:"Production issuance requires confirmed production payment or verified manual Pix"});
  if(!pay||pay.payment_status!=="PAGO_CONFIRMADO"||(!pay.mp_payment_id&&!verifiedManual&&!groupPrepaid)||!p||p.status!=="APROVADO"||!approval||!cert)return response(409,{error:"Missing approved protocol or verified payment"});
  if(groupSlot&&!groupPrepaid)return response(409,{error:"Collective package must be fully paid and confirmed before issuance"});
  const sourceEvidence=source?await api("/rest/v1/academy_evidence?select=id,review_status,category,file_name&request_id=eq."+source.source_request_id):[];
  const validatedEvidence=groupSlot?sourceEvidence:evidences;
  if(!validatedEvidence.some(x=>x.review_status==="VALIDADO"))return response(409,{error:"At least one validated project evidence is required for approved certificates"});
  if(cert.status==="EMITIDO")return response(200,{issued:true,code:cert.certificate_code,existing:true});
  if(cert.status!=="PENDENTE_EMISSAO")return response(409,{error:"Certificate not eligible"});
  const issuanceToken=await api("/rest/v1/rpc/academy_certificate_claim","POST",{p_request:id,p_environment:mode});
  if(!issuanceToken)return response(409,{error:"Certificate issuance already in progress or completed"});
  const student=await api("/auth/v1/admin/users/"+p.user_id);
  const fullName=fit(groupSlot?.legal_name||student.user_metadata?.full_name||student.email?.split("@")[0]||"Estudante",90);
  const hours=Number(approval.hours_verified);
  const sign=await hmac([cert.certificate_code,p.id,p.user_id,hours].join("|"));
  const verifyURL=BASE+"?codigo="+encodeURIComponent(cert.certificate_code);
  const reportURL=verifyURL+"&tipo=relatorio";
  const eventRows=await api("/rest/v1/academy_event_log?select=event_type,created_at&request_id=eq."+id+"&event_type=in.(PROTOCOLO_CRIADO,DOCUMENTO_ENVIADO,PROTOCOLO_APROVADO,COMPROVANTE_PIX_ENVIADO,PAGAMENTO_CONFIRMADO,CERTIFICADO_EMITIDO)&order=created_at.asc&limit=60").catch(()=>[]);
  const binary=await renderDiploma({name:fullName,activity:p.activity,startDate:p.start_date,endDate:p.end_date,hours,code:cert.certificate_code,verifyUrl:verifyURL,reportUrl:reportURL,isSandbox:mode!=="production",summary:{description:p.description,activityType:p.activity_type,participantsCount:p.participants_count,declaredHours:p.hours_declared,evidences:validatedEvidence,events:eventRows}});
  const digest=await sha256(binary),path=p.user_id+"/"+p.id+"/"+cert.certificate_code+"."+issuanceToken+".pdf";
  const upload=await fetch(URL+"/storage/v1/object/academy-certificados/"+path,{method:"POST",headers:{"apikey":SR,"authorization":"Bearer "+SR,"content-type":"application/pdf","x-upsert":"false"},body:binary});
  if(!upload.ok)throw Error("Storage failed "+upload.status);
  try{await api("/rest/v1/rpc/academy_certificate_finish","POST",{p_request:id,p_token:issuanceToken,p_path:path,p_sha:digest,p_signature:sign,p_email:student.email});}
  catch(e){await fetch(URL+"/storage/v1/object/academy-certificados",{method:"DELETE",headers:{apikey:SR,authorization:"Bearer "+SR,"content-type":"application/json"},body:JSON.stringify({prefixes:[path]})}).catch(()=>null);throw e;}
  return response(200,{issued:true,code:cert.certificate_code});
 }catch(e){return response(500,{error:"Certificate could not be issued",detail:String(e?.message||e).slice(0,110)})}
});