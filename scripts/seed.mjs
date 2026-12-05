import pg from 'pg';
import { randomBytes, scryptSync } from 'node:crypto';
if (process.env.ALLOW_DEMO_SEED !== 'true' || process.env.NODE_ENV === 'production') throw new Error('Demo seed requires explicit development opt-in');
const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 12 || password.includes('REPLACE_')) throw new Error('Set a DEMO_PASSWORD of at least 12 characters');
const db = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const salt = randomBytes(16).toString('hex');
// Phase 3 login must use this explicit scrypt format and timing-safe verification.
const hash = `scrypt$16384$8$1$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
await db.connect();
try {
  await db.query('BEGIN');
  await db.query("SELECT pg_advisory_xact_lock(hashtext('tcms:seed'))");
  const existing = await db.query('SELECT 1 FROM projects WHERE id=$1', [id(100)]);
  if (existing.rowCount) { console.log('Demo already exists; no records or passwords overwritten.'); }
  else {
    const roles = ['admin', 'test-lead', 'tester', 'read-only'];
    for (let i = 0; i < roles.length; i++) await db.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [id(i + 1), `Demo ${roles[i]}`, `${roles[i]}@tcms.demo`, hash, roles[i]]);
    await db.query('INSERT INTO projects(id,name,description,version,created_by) VALUES($1,$2,$3,$4,$5)', [id(100), 'Customer Portal', 'Sample project for authentication and checkout testing.', '1.0', id(1)]);
    for (let i = 1; i <= 4; i++) await db.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)', [id(100), id(i)]);
    await db.query('INSERT INTO test_suites(id,project_id,name,description) VALUES($1,$2,$3,$4)', [id(200), id(100), 'Release smoke checks', 'Core customer journeys']);
    const titles = ['Sign in with valid credentials', 'Reject incorrect password', 'Add item to basket', 'Complete checkout', 'Download invoice'];
    for (let i = 0; i < titles.length; i++) {
      await db.query('INSERT INTO test_cases(id,project_id,title,description,priority,type,default_assignee_id) VALUES($1,$2,$3,$4,$5,$6,$7)', [id(300+i),id(100),titles[i],'Verify expected customer portal behavior.',i<2?'critical':'medium','smoke',id(3)]);
      await db.query('INSERT INTO test_steps(id,test_case_id,position,action,expected_result) VALUES($1,$2,1,$3,$4)', [id(400+i),id(300+i),titles[i],'The documented operation completes with the expected response.']);
      await db.query('INSERT INTO test_suite_cases(project_id,suite_id,case_id,position) VALUES($1,$2,$3,$4)', [id(100),id(200),id(300+i),i+1]);
    }
    await db.query('INSERT INTO audit_events(id,project_id,actor_id,action,target_type,target_id,request_id) VALUES($1,$2,$3,$4,$5,$6,$7)', [id(500),id(100),id(1),'demo.seed','project',id(100),'demo-seed']);
    console.log('Seeded 4 role accounts, 1 project, 1 suite, 5 cases. Password comes from DEMO_PASSWORD and is not printed.');
  }
  await db.query('COMMIT');
} catch (err) { await db.query('ROLLBACK'); throw err; }
finally { await db.end(); }
