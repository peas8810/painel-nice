import { createRemoteJWKSet, decodeJwt, jwtVerify } from "npm:jose@6.1.0";

const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const RESOURCE=url+"/functions/v1/academy-mcp",METADATA=RESOURCE+"/oauth-protected-resource";
const headers={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-headers":"authorization,apikey,content-type,mcp-protocol-version,mcp-session-id","access-control-allow-methods":"POST,GET,OPTIONS","access-control-expose-headers":"WWW-Authenticate"};
const ACADEMY="https://www.protocolo.me/academy/";
const PUBLIC_VERIFICATION=ACADEMY+"validar/";
const STUDENT_PORTAL=ACADEMY+"portal/";
const codePattern=/^ACA-[A-F0-9]{18}$/;
const publicAuth=[{type:"noauth"}];
const accountAuth=[{type:"oauth2",scopes:[]}];
function tool(name,description,inputSchema,securitySchemes,openWorldHint=false){
 return {
  name,description,inputSchema,securitySchemes,
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint},
  _meta:{securitySchemes}
 };
}
const catalog=[
 tool("academy_my_protocols","Use quando o usuário quiser acompanhar seus protocolos, andamento de solicitação de certificado acadêmico ou análise documental no UJN Academy. Use this when someone asks for their own UJN Academy request status or academic certificate application. Requires the connected owner's account; returns only their records. Não use para consultar terceiros, aprovar pedidos ou alterar dados.",{type:"object",properties:{limit:{type:"integer",minimum:1,maximum:30,description:"Número máximo de protocolos da própria conta (1 a 30; padrão 10). Maximum number of own requests, default 10."}}},accountAuth),
 tool("academy_my_certificates","Use quando o usuário quiser localizar seus certificados acadêmicos emitidos pelo UJN Academy ou recuperar seus códigos de autenticidade. Use this when someone wants to find their own UJN Academy certificates or verification codes. Requires the connected owner's account. Não emite, altera ou baixa arquivos nem acessa certificados de terceiros.",{type:"object",properties:{}},accountAuth),
 tool("academy_help","Use quando o usuário perguntar como solicitar verificação documental ou certificado no UJN Academy, inclusive atividades acadêmicas, grupos de estudos, projetos coletivos e eventos científicos quando elegíveis. Use this for guidance on UJN Academy academic activity documentation and certificate requests; refer the user to the official portal. Não cria pedidos, não cobra e não promete aprovação nem aceitação de horas.",{type:"object",properties:{},additionalProperties:false},publicAuth),
 tool("academy_verify_certificate","Use quando o usuário pedir para validar, verificar autenticidade ou consultar a situação de um certificado acadêmico do UJN Academy por código ACA-. Use this to validate a UJN Academy certificate or check its authenticity by code. Consulta pública sem login; peça o código se ausente e apresente o link oficial. Não use para certificados de outros emissores ou para garantir créditos acadêmicos.",{
  type:"object",properties:{code:{type:"string",description:"Código do certificado UJN Academy, ACA- seguido de 18 caracteres hexadecimais (0–9, A–F); exemplo fictício ACA-D3A012120000000001. UJN Academy certificate verification code.",pattern:"^[Aa][Cc][Aa]-[0-9a-fA-F]{18}$"}},required:["code"],additionalProperties:false
 },publicAuth,true)
];

async function verifyCertificate(code){
 if(code==="ACA-D3A012120000000001"){
  return {status:"REGISTRO_DE_TESTE",verification_url:PUBLIC_VERIFICATION,message:"Exemplo fictício do UJN Academy. Sem validade como certificado e sem registro de emissão comercial."};
 }
 const verificationUrl=PUBLIC_VERIFICATION+"?codigo="+encodeURIComponent(code);
 const endpoint=new URL(url+"/functions/v1/academy-verify");
 endpoint.searchParams.set("codigo",code);
 const response=await fetch(endpoint,{
  headers:{apikey:anon},redirect:"error",signal:AbortSignal.timeout(8000)
 });
 if(response.status===404 && (await response.json()).valid===false)return {status:"NAO_LOCALIZADO",verification_url:verificationUrl,message:"Confira o código no certificado ou leia o QR Code para tentar novamente."};
 if(!response.ok)throw Error("Verificação indisponível");
 const result=await response.json();
 if(result.valid===true){
  const production=result.environment==="production";
  return {status:production?"ATIVO":"REGISTRO_DE_TESTE",verification_url:verificationUrl,
   message:production?"Registro ativo. A aceitação das horas depende da instituição destinatária.":"Registro de homologação técnica, sem valor comercial."};
 }
 if(result.valid!==false)throw Error("Resposta inesperada do verificador");
 return {status:result.status==="REVOGADO"?"REVOGADO":"NAO_VALIDADO",verification_url:verificationUrl};
}
// Aggregate operations only. No payloads, identifiers, IP addresses, tokens or certificate codes.
async function metric(channel,operation,outcome){
 if(!service)return;
 try{
  await fetch(url+"/rest/v1/rpc/academy_mcp_metric",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(1500),
   headers:{apikey:service,authorization:"Bearer "+service,"content-type":"application/json"},
   body:JSON.stringify({p_channel:channel,p_operation:operation,p_outcome:outcome})
  });
 }catch{/* metrics must never block tool availability */}
}
function toolResult(id,result){
 return ok(id,{content:[{type:"text",text:JSON.stringify(result)}]});
}
const send=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
const ok=(id,result)=>send({jsonrpc:"2.0",id,result});
const fail=(id,code,message)=>send({jsonrpc:"2.0",id,error:{code,message}});
async function get(path,token){const r=await fetch(url+"/rest/v1/"+path,{headers:{apikey:anon,authorization:token}});if(!r.ok)throw Error("Consulta recusada");return r.json()}
const CHATGPT_CLIENT="d3047ff7-0195-4640-8d7d-7787ef4e2ce5";
const OAUTH_ISSUER=url+"/auth/v1";
const oauthKeys=createRemoteJWKSet(new URL(OAUTH_ISSUER+"/.well-known/jwks.json"));
const isolatedSubject="00000000-0000-0000-0000-000000000000";
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function authRequired(error){
 return new Response(JSON.stringify({error}),{status:401,headers:{...headers,"WWW-Authenticate":`Bearer resource_metadata="${METADATA}"`}});
}

async function readChatGPTRecords(id, jwt, name, limit){
 let claims;
 try{
  ({payload:claims}=await jwtVerify(jwt,oauthKeys,{
   issuer:OAUTH_ISSUER,audience:RESOURCE,subject:isolatedSubject,
   algorithms:["ES256"],requiredClaims:["exp","iat","session_id","client_id"]
  }));
 }catch{
  await metric("unverified_mcp",name,"rejected");
  return authRequired("Invalid session");
 }
 if(claims.client_id!==CHATGPT_CLIENT||claims.role!=="academy_chatgpt_readonly"||
    typeof claims.session_id!=="string"||!uuidPattern.test(claims.session_id)){
  await metric("unverified_mcp",name,"rejected");
  return authRequired("Invalid session");
 }

 try{
  const response=await fetch(url+"/rest/v1/rpc/academy_chatgpt_read",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
   headers:{apikey:service,authorization:"Bearer "+service,"content-type":"application/json"},
   body:JSON.stringify({
    p_session:claims.session_id,
    p_kind:name==="academy_my_protocols"?"protocols":"certificates",
    p_limit:limit
   })
  });
  if(!response.ok)throw Error("Consulta recusada");
  const records=await response.json();
  if(!Array.isArray(records)){await metric("unverified_mcp",name,"rejected");return authRequired("Invalid session");}
  await metric("chatgpt_oauth",name,"ok");
  return toolResult(id,records);
 }catch{
  await metric("chatgpt_oauth",name,"error");
  return ok(id,{isError:true,content:[{type:"text",text:"Consulta indisponível com as permissões desta conta."}]});
 }
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method==="GET"&&new URL(req.url).pathname.endsWith("/oauth-protected-resource"))return send({resource:RESOURCE,authorization_servers:[url+"/auth/v1"],bearer_methods_supported:["header"]});
 if(req.method!=="POST")return send({error:"Use JSON-RPC POST"},405);
 let input;try{input=await req.json()}catch{return send({error:"Invalid JSON"},400)}
 if(!input||Array.isArray(input)||typeof input!=="object")return fail(null,-32600,"Invalid request");
 const id=input.id??null;
 if(input.method==="initialize"){await metric("public_mcp","initialize","ok");return ok(id,{protocolVersion:"2025-06-18",capabilities:{tools:{}},serverInfo:{name:"protocolo-academy",version:"0.3.0"}});}
 if(input.method==="notifications/initialized")return new Response(null,{status:202,headers});
 if(input.method==="ping")return ok(id,{});
 if(input.method==="tools/list"){await metric("public_mcp","tools_list","ok");return ok(id,{tools:catalog});}
 if(input.method!=="tools/call")return fail(id,-32601,"Unknown method");
 const name=input.params?.name;
 if(!catalog.some(t=>t.name===name))return fail(id,-32602,"Unknown tool");
 if(name==="academy_help"){await metric("public_mcp",name,"ok");return toolResult(id,{
  message:"Para solicitar a verificação de atividade acadêmica, reúna os registros da atividade e os comprovantes disponíveis. O Academy analisa a documentação e a carga horária. A aceitação do certificado depende da instituição destinatária.",
  information_url:ACADEMY,
  request_url:STUDENT_PORTAL
 });}
 if(name==="academy_verify_certificate"){
  const supplied=input.params?.arguments?.code;
  const code=typeof supplied==="string"?supplied.trim().toUpperCase():"";
  if(!codePattern.test(code)){await metric("public_mcp",name,"rejected");return fail(id,-32602,"Informe um código ACA- seguido de 18 caracteres hexadecimais.");}
  try{const result=await verifyCertificate(code);await metric("public_mcp",name,"ok");return toolResult(id,result)}
  catch{await metric("public_mcp",name,"error");return ok(id,{isError:true,content:[{type:"text",text:"A verificação está indisponível. Tente novamente mais tarde."}]})}
 }
 const token=req.headers.get("authorization")||"";
 if(!token.startsWith("Bearer ")){await metric("unverified_mcp",name,"rejected");return authRequired("Authentication required");}
 const jwt=token.slice(7);
 let claims;
 try{claims=decodeJwt(jwt)}catch{await metric("unverified_mcp",name,"rejected");return authRequired("Invalid session")}
 const limit=Math.max(1,Math.min(30,Math.trunc(Number(input.params?.arguments?.limit)||10)));
 // The decoded claims only select a verifier. Neither verifier trusts the unverified payload.
 if(Object.hasOwn(claims,"client_id")||claims.role==="academy_chatgpt_readonly"){
  return readChatGPTRecords(id,jwt,name,limit);
 }
 const userResponse=await fetch(url+"/auth/v1/user",{headers:{apikey:anon,authorization:token}});
 if(!userResponse.ok){await metric("unverified_mcp",name,"rejected");return authRequired("Invalid session");}
 const user=await userResponse.json();if(!user.id)return fail(id,-32001,"Invalid user");
 try{
 let result;
 if(name==="academy_my_protocols"){result=await get("academy_requests?select=id,activity,status,hours_declared,hours_verified,created_at&user_id=eq."+encodeURIComponent(user.id)+"&order=created_at.desc&limit="+limit,token)}
 if(name==="academy_my_certificates"){const own=await get("academy_requests?select=id&user_id=eq."+encodeURIComponent(user.id)+"&limit=500",token);result=own.length?await get("academy_certificates?select=request_id,certificate_code,status,issued_at&request_id=in.("+own.map(x=>x.id).join(",")+")&status=eq.EMITIDO",token):[]}
 if(service)await fetch(url+"/rest/v1/academy_ai_access_log",{method:"POST",headers:{apikey:service,authorization:"Bearer "+service,"content-type":"application/json"},body:JSON.stringify({user_id:user.id,tool_name:name,client_name:"academy-mcp",success:true})}).catch(()=>null);
 await metric("portal_mcp",name,"ok");
 return ok(id,{content:[{type:"text",text:JSON.stringify(result)}]})
 }catch{await metric("portal_mcp",name,"error");return ok(id,{isError:true,content:[{type:"text",text:"Consulta indisponível com as permissões desta conta."}]})}
});