import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../supabase/functions/academy-mcp/index.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
async function harness({metricsFail=false}={}){
 const calls=[];let handler;
 const claims={client_id:'d3047ff7-0195-4640-8d7d-7787ef4e2ce5',role:'academy_chatgpt_readonly',session_id:'11111111-1111-1111-1111-111111111111'};
 vm.runInNewContext(source,{Deno:{env:{get:k=>({SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'test'})[k]},serve:f=>handler=f},createRemoteJWKSet:()=>{},decodeJwt:()=>claims,jwtVerify:async()=>({payload:claims}),Response,Request,URL,AbortSignal,fetch:async (url,opts)=>{
 if(String(url).endsWith('/academy_mcp_metric')){calls.push(JSON.parse(opts.body));if(metricsFail)throw Error('metrics unavailable');return new Response(null,{status:204})}
 if(String(url).endsWith('/academy_chatgpt_read'))return new Response('[]');
 throw Error('unexpected request');
 }});
 return {calls,invoke:(method,params,auth=false)=>handler(new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer fake'}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}))};
}
test('public MCP telemetry records only aggregate fields; no certificate code',async()=>{const h=await harness();await h.invoke('tools/call',{name:'academy_verify_certificate',arguments:{code:'ACA-D3A012120000000001'}});assert.deepEqual(h.calls,[{p_channel:'public_mcp',p_operation:'academy_verify_certificate',p_outcome:'ok'}]);});
test('authenticated ChatGPT calls classified only after verification',async()=>{const h=await harness();const r=await h.invoke('tools/call',{name:'academy_my_protocols'},true);assert.equal(r.status,200);assert.equal(h.calls[0].p_channel,'chatgpt_oauth');});
test('unverified requests rejected and metrics outage does not stop public tool',async()=>{const h=await harness({metricsFail:true});assert.equal((await h.invoke('tools/call',{name:'academy_my_certificates'})).status,401);assert.equal((await h.invoke('tools/call',{name:'academy_help'})).status,200);assert.equal(h.calls[0].p_channel,'unverified_mcp');});

test('discovery metadata preserves four read-only tools and access modes',async()=>{const h=await harness();const body=await (await h.invoke('tools/list',{})).json();const tools=body.result.tools;assert.equal(tools.length,4);for(const t of tools){assert.equal(t.annotations.readOnlyHint,true);assert.equal(t.annotations.destructiveHint,false);assert.match(t.description,/Use this/);assert.equal(t.securitySchemes[0].type,t.name.startsWith('academy_my_')?'oauth2':'noauth');}assert.match(tools.find(t=>t.name==='academy_verify_certificate').inputSchema.properties.code.pattern,/\{18\}/);});
