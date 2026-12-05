import {mkdir,realpath,writeFile,unlink,stat,readdir} from 'node:fs/promises';
import {resolve,relative,basename,extname,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fileTypeFromBuffer} from 'file-type';
import sharp from 'sharp';
import {PDFDocument,PDFDict,PDFArray,PDFName,PDFRef,PDFStream} from 'pdf-lib';
import type {Pool} from 'pg';
import {ApiError} from './security.js';

export const MAX_FILE_SIZE=5*1024*1024;
const inside=(root:string,path:string)=>{const r=relative(root,path);return !r || (!r.startsWith('..')&&!isAbsolute(r));};
export async function privateDirectory(directory:string){
  if(!isAbsolute(directory))throw new Error('UPLOAD_DIR must be absolute');
  const blocked=['/var/www','/srv/http',fileURLToPath(new URL('../../',import.meta.url))];
  const candidate=resolve(directory);
  if(candidate==='/'||blocked.some(root=>inside(root,candidate)))throw new Error('UPLOAD_DIR must be outside the public web root and repository');
  await mkdir(candidate,{recursive:true,mode:0o700});const actual=await realpath(candidate);
  if(blocked.some(root=>inside(root,actual)))throw new Error('UPLOAD_DIR resolves into a public directory');
  const info=await stat(actual);if((info.mode&0o077)!==0)throw new Error('UPLOAD_DIR must have private permissions (0700)');
  return actual;
}
export async function validateAttachment(file:Express.Multer.File){
  const reject=()=>new ApiError(415,'UNSUPPORTED_FILE','Use a valid PNG, JPEG, passive PDF, or UTF-8 .txt file with matching type and extension.');
  if(!file.buffer?.length)throw new ApiError(400,'EMPTY_FILE','Choose a nonempty file.');
  if(file.buffer.length>MAX_FILE_SIZE)throw new ApiError(413,'FILE_TOO_LARGE','Files must not exceed 5 MiB.');
  const name=basename(file.originalname.replace(/\\/g,'/')).replace(/[\x00-\x1f\x7f]/g,'').slice(0,255);
  const extension=extname(name).toLowerCase();let mime:string;let data:Buffer;
  try{
    const detected=await fileTypeFromBuffer(file.buffer);
    if(detected?.mime==='image/png'||detected?.mime==='image/jpeg'){
      mime=detected.mime;
      if(file.mimetype!==mime || !(mime==='image/png'?['.png']:['.jpg','.jpeg']).includes(extension))throw reject();
      const image=sharp(file.buffer,{limitInputPixels:40_000_000,failOn:'warning',animated:false}).rotate();
      data=mime==='image/png'?await image.png().toBuffer():await image.jpeg({quality:90}).toBuffer();
    }else if(detected?.mime==='application/pdf'){
      mime='application/pdf';if(file.mimetype!==mime||extension!=='.pdf')throw reject();
      const pdf=await PDFDocument.load(file.buffer,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
      if(pdf.getPageCount()<1||pdf.getPageCount()>1000)throw reject();
      const denied=new Set(['JavaScript','JS','OpenAction','AA','Launch','EmbeddedFiles','EmbeddedFile','RichMedia','Movie','Sound','3D','XFA','AcroForm','SubmitForm','ImportData','GoToR','URI']);
      const visited=new Set<unknown>();
      const inspect=(object:unknown)=>{
        if(!object||visited.has(object))return;visited.add(object);if(visited.size>200000)throw reject();
        if(object instanceof PDFRef){inspect(pdf.context.lookup(object));return;}
        if(object instanceof PDFName&&denied.has(object.decodeText()))throw reject();
        if(object instanceof PDFDict)for(const [key,value]of object.entries()){inspect(key);inspect(value);}
        if(object instanceof PDFArray)for(let i=0;i<object.size();i++)inspect(object.get(i));
        if(object instanceof PDFStream)inspect(object.dict);
      };
      for(const [,object]of pdf.context.enumerateIndirectObjects())inspect(object);
      data=Buffer.from(await pdf.save({useObjectStreams:false}));
    }else{
      if(detected||file.mimetype!=='text/plain'||extension!=='.txt')throw reject();
      const text=new TextDecoder('utf-8',{fatal:true}).decode(file.buffer);
      if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))throw reject();
      mime='text/plain';data=Buffer.from(text,'utf8');
    }
  }catch(error){if(error instanceof ApiError)throw error;throw reject();}
  if(!data.length||data.length>MAX_FILE_SIZE)throw new ApiError(413,'FILE_TOO_LARGE','The validated file exceeds 5 MiB.');
  return {name,mime,data};
}
export async function writePrivateFile(directory:string,key:string,data:Buffer){
  const root=await privateDirectory(directory);await writeFile(join(root,key),data,{flag:'wx',mode:0o600});
}
export async function attachmentPath(directory:string,key:string){
  if(!/^[0-9a-f-]{36}$/.test(key))throw new Error('Invalid storage key');
  const root=await privateDirectory(directory);const path=await realpath(join(root,key));
  if(!inside(root,path))throw new Error('Invalid attachment path');return path;
}
export async function removeUnreferencedFile(pool:Pool,directory:string,key:string){
  // A failed COMMIT acknowledgement may still mean success. Never delete evidence without checking the database.
  try{if(!(await pool.query('SELECT 1 FROM attachments WHERE storage_key=$1',[key])).rowCount)await unlink(join(await privateDirectory(directory),key));}catch{/* Reconciliation handles leftovers when the database is available. */}
}
export async function reconcileUploads(pool:Pool,directory:string){
  const root=await privateDirectory(directory);const db=await pool.connect();let removed=0;
  try{await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('tcms:authorization'))");
    const keys=new Set((await db.query('SELECT storage_key FROM attachments')).rows.map(r=>r.storage_key));
    for(const key of await readdir(root)){if(!/^[0-9a-f-]{36}$/.test(key)||keys.has(key))continue;const path=join(root,key);if(Date.now()-(await stat(path)).mtimeMs>3600_000){await unlink(path);removed++;}}
    await db.query('COMMIT');return removed;
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
