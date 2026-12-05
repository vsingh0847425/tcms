import readWorkbook from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import {parse} from 'csv-parse/sync';
import {unzipSync} from 'fflate';
import {ApiError} from './security.js';
export const columns=['title','description','priority','type','preconditions','postconditions','steps','tags'] as const;
const bad=(message:string):never=>{throw new ApiError(400,'INVALID_IMPORT',message);};
const guard=(v:string)=>/^[\s]*[=+\-@]/.test(v)||v.startsWith("'")?"'"+v:v;
const unguard=(v:string)=>v.startsWith("'")&&(v[1]==="'"||/^[\s]*[=+\-@]/.test(v.slice(1)))?v.slice(1):v;
export async function exportCases(rows:Record<string,any>[],format:string):Promise<Buffer>{
  const values=rows.map(r=>columns.map(k=>['steps','tags'].includes(k)?JSON.stringify(r[k]):String(r[k]??'')));
  if(format==='csv')return Buffer.from('\ufeff'+[columns,...values.map(r=>r.map(guard))].map(row=>row.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
  return await writeExcelFile([[...columns],...values]).toBuffer();
}
export async function importCases(data:string,format:string):Promise<Record<string,any>[]>{
  const bytes=Buffer.from(data,'base64');if(!bytes.length||bytes.length>512*1024)bad('Choose a nonempty file up to 512 KiB.');
  let rows:unknown[][];
  try{
    if(format==='csv')rows=parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{bom:true,skip_empty_lines:true,max_record_size:512*1024});
    else{
      let expanded=0,entries=0;
      const files=unzipSync(bytes,{filter:f=>{expanded+=f.originalSize;if(++entries>200||expanded>10*1024*1024)bad('Workbook expands beyond supported limits.');return f.name.endsWith('.xml');}});
      for(const [name,content]of Object.entries(files)){const xml=new TextDecoder().decode(content);if(/<!DOCTYPE|<!ENTITY/i.test(xml)||/<(?:\w+:)?f(?:\s|\/?>)/.test(xml))bad('Workbook formulas and XML entities are not supported.');if(name.startsWith('xl/worksheets/'))for(const tag of xml.match(/<(?:\w+:)?(?:c|row|dimension)\b[^>]*>/g)??[]){for(const m of tag.matchAll(/\b(?:r|ref)\s*=\s*["']([^"']+)["']/g)){for(const coordinate of m[1].split(':')){const cell=coordinate.match(/^([A-Z]+)?([0-9]+)$/);if(!cell||Number(cell[2])>501||Number(cell[2])<1||(cell[1]&&!/^[A-H]$/.test(cell[1])))bad('Workbook coordinates exceed 500 cases or eight columns.');}}}
      if(name.startsWith('xl/worksheets/')&&((xml.match(/<row[\s>]/g)?.length??0)>501||(xml.match(/<c[\s>]/g)?.length??0)>4008))bad('Workbook exceeds 500 cases or eight columns.');}
      const sheets=await readWorkbook(bytes,{trim:false});if(sheets.length!==1)bad('Use exactly one worksheet.');
      rows=sheets[0].data.map(row=>{if(row.length>columns.length)bad('Use the eight template columns.');return Array.from({length:columns.length},(_,i)=>row[i]??'');});
    }
  }catch(e){if(e instanceof ApiError)throw e;bad('File could not be read as the selected format. Use the exported template.');}
  if(rows!.length<2||rows!.length>501)bad('Import between 1 and 500 cases.');
  if(JSON.stringify(rows![0])!==JSON.stringify(columns))bad('Headers must match the template in the same order.');
  return rows!.slice(1).map((row,index)=>{
    const error=(message:string)=>bad(`Row ${index+2}: ${message}`);
    if(row.length!==columns.length||row.some(v=>typeof v!=='string'))error('Use the eight text columns from the template.');
    const r=Object.fromEntries(columns.map((k,i)=>[k,format==='csv'?unguard(row[i] as string):row[i]])) as Record<string,any>;
    for(const k of ['title','description','preconditions','postconditions'])if(r[k].length>(k==='title'?200:10000)||r[k].includes('\0'))error(`${k} is too long or contains a null character.`);
    if(!r.title.trim())error('Title is required.');
    if(!['low','medium','high','critical'].includes(r.priority)||!['functional','integration','regression','smoke','ui','api'].includes(r.type))error('Invalid priority or type.');
    try{r.steps=JSON.parse(r.steps);r.tags=JSON.parse(r.tags);}catch{error('Steps and tags must be JSON arrays.');}
    if(!Array.isArray(r.steps)||r.steps.length<1||r.steps.length>100||r.steps.some((s:any,i:number)=>!s||s.position!==i+1||Object.keys(s).some(k=>!['position','action','expectedResult'].includes(k))||['action','expectedResult'].some(k=>typeof s[k]!=='string'||!s[k].trim()||s[k].length>5000||s[k].includes('\0'))))error('Steps require sequential positions, action and expectedResult.');
    if(!Array.isArray(r.tags)||r.tags.length>20||r.tags.some((t:any)=>typeof t!=='string'||!t.trim()||t.length>50||t.includes('\0'))||new Set(r.tags.map((t:string)=>t.trim().toLowerCase())).size!==r.tags.length)error('Tags must be unique nonempty strings (up to 20, 50 characters each).');
    return {...r,assigneeId:null};
  });
}
