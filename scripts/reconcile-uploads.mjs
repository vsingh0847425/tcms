import pg from 'pg';
import {reconcileUploads} from '../backend/src/attachments.ts';
if(!process.env.DATABASE_URL||!process.env.UPLOAD_DIR)throw new Error('Configure DATABASE_URL and UPLOAD_DIR');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try{console.log(`Removed ${await reconcileUploads(pool,process.env.UPLOAD_DIR)} unreferenced attachment files older than one hour.`);}finally{await pool.end();}
