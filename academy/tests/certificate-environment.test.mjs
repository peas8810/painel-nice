import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto,createHmac} from 'node:crypto';
import vm from 'node:vm';
const source=readFileSync(new URL('../supabase/functions/academy-verify/index.ts',import.meta.url),'utf8');
const key='synthetic-test-key-not-used-in-production-12345',code='ACA-000000000000000001';
async function verify(issuance,checkout,manual,group=false){
 let handler;
 const fetch=async url=>{
 const path=new URL(url).pathname; let value;
 if(path.endsWith('/academy_certificates'))value=[{status:'EMITIDO',certificate_code:code,request_id:'r',issuance_environment:issuance,signature_hmac:createHmac('sha256',key).update(code+'|r|u|10').digest('hex')}];
 else if(path.endsWith('/academy_requests'))value=[{id:'r',user_id:'u',status:'APROVADO'}];
 else if(path.endsWith('/academy_payment_releases'))value=[{payment_status:'PAGO_CONFIRMADO',checkout_environment:checkout}];
 else if(path.endsWith('/academy_approvals'))value=[{hours_verified:10}];
 else if(path.endsWith('/admin/users/u'))value={user_metadata:{full_name:'Synthetic'}};
 else if(path.endsWith('/academy_group_slots'))value=group?[{legal_name:'Synthetic',project_id:'g'}]:[];
 else if(path.endsWith('/academy_manual_pix_receipts'))value=manual?[{id:'m'}]:[];
 else if(path.endsWith('/academy_group_projects'))value=[{status:'PAGO_CONFIRMADO',payment_confirmed_at:'date',payment_reviewed_by:'reviewer',payment_receipt_path:'fixture'}];
 else throw Error(path);return new Response(JSON.stringify(value));
 };
 vm.runInNewContext(source,{Deno:{env:{get:k=>({SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test',ACADEMY_SIGNING_SECRET:key})[k]},serve:f=>handler=f},fetch,Response,Request,URL,crypto:webcrypto,TextEncoder,Uint8Array,AbortSignal,encodeURIComponent});
 const r=await handler(new Request('https://example.invalid/?codigo='+code));assert.equal(r.status,200);return r.json();
}
test('sandbox manual receipt stays sandbox',async()=>assert.equal((await verify('sandbox','sandbox',true)).environment,'sandbox'));
test('sandbox group stays sandbox',async()=>assert.equal((await verify('sandbox','production',false,true)).environment,'sandbox'));
test('production checkout remains production',async()=>assert.equal((await verify('production','production',false)).environment,'production'));
test('manual confirmed production with no provider environment remains production',async()=>assert.equal((await verify('production',null,true)).environment,'production'));
test('missing issuance environment fails closed',async()=>assert.equal((await verify(null,'production',true)).environment,'sandbox'));
test('sandbox provider payment cannot be promoted by receipt',async()=>assert.equal((await verify('production','sandbox',true)).environment,'sandbox'));
