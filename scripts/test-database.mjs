import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const owner = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
await owner.connect();
await runtime.connect();
let checks = 0;
async function rejected(db, sql, values, code) {
  await db.query('SAVEPOINT expected_failure');
  let failure;
  try { await db.query(sql, values); } catch (error) { failure = error; }
  await db.query('ROLLBACK TO SAVEPOINT expected_failure');
  assert.equal(failure?.code, code, `Expected SQLSTATE ${code}`);
  checks++;
}
try {
  await owner.query('BEGIN');
  const [u,p1,p2,c,s,step,run,item,execution] = Array.from({length:10}, () => randomUUID());
  const user = await owner.query("INSERT INTO users(id,name,email,password_hash) VALUES($1,'Fixture',$2,'not-a-real-hash') RETURNING role", [u,`${u}@example.test`]);
  assert.equal(user.rows[0].role, 'tester'); checks++;
  for (const p of [p1,p2]) await owner.query("INSERT INTO projects(id,name,created_by) VALUES($1,'Fixture',$2)",[p,u]);
  await owner.query("INSERT INTO test_cases(id,project_id,title,priority,type) VALUES($1,$2,'Case','high','api')",[c,p1]);
  await owner.query("INSERT INTO test_suites(id,project_id,name) VALUES($1,$2,'Suite')",[s,p2]);
  await rejected(owner,'INSERT INTO test_suite_cases(project_id,suite_id,case_id,position) VALUES($1,$2,$3,1)',[p2,s,c],'23503');
  await rejected(owner,"INSERT INTO test_steps(id,test_case_id,position,action,expected_result) VALUES($1,$2,0,'Do','Expect')",[step,c],'23514');
  await owner.query('INSERT INTO test_runs(id,project_id,started_by) VALUES($1,$2,$3)',[run,p1,u]);
  await owner.query("INSERT INTO test_run_items(id,project_id,run_id,case_id,snapshot) VALUES($1,$2,$3,$4,'{}')",[item,p1,run,c]);
  await owner.query("INSERT INTO test_executions(id,project_id,run_item_id,attempt_number,outcome,executed_by) VALUES($1,$2,$3,1,'fail',$4)",[execution,p1,item,u]);
  await rejected(owner,"UPDATE test_executions SET outcome='pass' WHERE id=$1",[execution],'P0001');
  await rejected(owner,"UPDATE test_run_items SET snapshot='{" + '"changed":true' + "}' WHERE id=$1",[item],'P0001');
  await rejected(owner,"INSERT INTO test_executions(id,project_id,run_item_id,attempt_number,outcome,executed_by) VALUES($1,$2,$3,2,'pass',$4)",[randomUUID(),p1,item,u],'23514');
  await rejected(owner,"INSERT INTO defects(id,project_id,failed_execution_id,title,severity,reporter_id) VALUES($1,$2,$3,'Defect','high',$4)",[randomUUID(),p2,execution,u],'23503');
  await owner.query('ROLLBACK');
  await runtime.query('BEGIN');
  await runtime.query('SELECT id FROM projects LIMIT 1'); checks++;
  await rejected(runtime,'CREATE TABLE forbidden_ddl(id integer)',[],'42501');
  await rejected(runtime,'DELETE FROM test_cases WHERE false',[],'42501');
  await rejected(runtime,'UPDATE test_executions SET actual_result=actual_result WHERE false',[],'42501');
  await rejected(runtime,'DELETE FROM audit_events WHERE false',[],'42501');
  await rejected(runtime,'SELECT * FROM schema_migrations',[],'42501');
  await runtime.query('ROLLBACK');
  console.log(`Database validation passed: ${checks} constraint and permission checks; fixtures rolled back.`);
} finally {
  await owner.query('ROLLBACK').catch(() => {});
  await runtime.query('ROLLBACK').catch(() => {});
  await owner.end(); await runtime.end();
}
