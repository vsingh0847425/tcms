import pg from 'pg';
if(!process.env.TEST_DATABASE_NAME?.startsWith('tcms_test_'))throw new Error('Disposable database required');
const db=new pg.Client({connectionString:process.env.MIGRATION_DATABASE_URL});await db.connect();
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
try{await db.query('BEGIN');await db.query("INSERT INTO test_runs(id,project_id,suite_id,started_by,title,started_at) VALUES($1,$2,$3,$4,'Analytics fixture run','2026-01-01T00:00:00Z')",[id(600),id(100),id(200),id(3)]);
 for(let n=0;n<5;n++){const c=(await db.query('SELECT * FROM test_cases WHERE id=$1',[id(300+n)])).rows[0];const steps=(await db.query('SELECT position,action,expected_result AS "expectedResult" FROM test_steps WHERE test_case_id=$1 ORDER BY position',[c.id])).rows;
  await db.query('INSERT INTO test_run_items(id,project_id,run_id,case_id,assignee_id,snapshot,position,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id(700+n),id(100),id(600),c.id,id(3),JSON.stringify({title:c.title,description:c.description,priority:c.priority,type:c.type,preconditions:c.preconditions,postconditions:c.postconditions,steps,tags:[],assigneeId:id(3),caseRevision:1}),n+1,n<4?2:1]);
  if(n<4)await db.query('INSERT INTO test_executions(id,project_id,run_item_id,attempt_number,outcome,executed_by,executed_at) VALUES($1,$2,$3,1,$4,$5,$6)',[id(800+n),id(100),id(700+n),['pass','fail','blocked','skipped'][n],id(3),`2026-01-01T${10+n}:00:00Z`]);
 }
 for(let n=0;n<2;n++)await db.query("INSERT INTO defects(id,project_id,failed_execution_id,title,severity,reporter_id) VALUES($1,$2,$3,'Fixture defect','high',$4)",[id(900+n),id(100),id(801),id(3)]);
 await db.query("INSERT INTO projects(id,name,created_by) VALUES($1,'Empty analytics project',$2)",[id(101),id(1)]);for(let n=1;n<=4;n++)await db.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)',[id(101),id(n)]);
 await db.query('COMMIT');
}catch(error){await db.query('ROLLBACK');throw error;}finally{await db.end();}
