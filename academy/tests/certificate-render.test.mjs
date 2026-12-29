import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../supabase/functions/academy-issue-certificate/academy-certificate-art.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function','async function');
async function render(isSandbox){
 const pages=[];
 const doc={addPage(){const texts=[];pages.push(texts);return{drawRectangle(){},drawCircle(){},drawLine(){},drawImage(){},drawText(t){texts.push(t)}}},embedFont:async()=>({widthOfTextAtSize:(t,s)=>t.length*s*.5}),embedPng:async()=>({}),save:async()=>new Uint8Array([1])};
 const context={PDFDocument:{create:async()=>doc},StandardFonts:{},rgb:()=>({}),QRCode:{toDataURL:async()=>'data:image/png;base64,AA=='},atob,Uint8Array};
 vm.runInNewContext(source+'\nthis.renderDiploma=renderDiploma;',context);
 const bytes=await context.renderDiploma({name:'Pessoa de Teste',activity:'Evento de homologação',startDate:'2026-12-01',endDate:'2026-12-02',hours:5,code:'ACA-TEST',verifyUrl:'https://example.invalid',reportUrl:'https://example.invalid/report',isSandbox,summary:{evidences:[],events:[]}});
 assert.equal(bytes.length,1);assert.equal(pages.length,2);return pages;
}
test('certificate artwork initializes and includes sandbox watermark on both pages',async()=>{const pages=await render(true);assert.ok(pages.every(p=>p.some(t=>t.includes('SEM VALOR COMERCIAL'))));});
test('production artwork does not have sandbox watermark',async()=>{const pages=await render(false);assert.ok(pages.every(p=>!p.some(t=>t.includes('SEM VALOR COMERCIAL'))));});
