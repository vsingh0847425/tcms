import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const base=process.env.RELEASE_BASE_URL;
if(base!=='http://127.0.0.1:3003'||!process.env.TEST_DATABASE_NAME?.startsWith('tcms_test_'))throw new Error('Use the isolated release verifier');
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/api-docs`);await page.getByRole('heading',{name:'Test Case Management API',exact:false}).waitFor();
 if(await page.locator('.opblock').count()===0)await page.locator('.opblock-tag').first().click();
 await page.locator('.opblock').last().waitFor();assert.equal(await page.locator('.opblock').count(),59);
 console.log('Release browser: locally served Swagger UI rendered all 59 operations');
 for(const role of ['admin','test-lead','tester','read-only']){
  await page.goto(`${base}/projects`);await page.getByRole('heading',{name:'Welcome back'}).waitFor();await page.getByLabel('Email address').fill(`${role}@tcms.demo`);await page.getByLabel('Password',{exact:true}).fill(process.env.DEMO_PASSWORD);
  const login=page.waitForResponse(r=>r.url()===`${base}/api/auth/login`&&r.request().method()==='POST');await page.getByRole('button',{name:'Sign in',exact:true}).click();const session=await (await login).json();assert.ok(session.accessToken);
  await page.getByRole('link',{name:'Customer Portal',exact:true}).click();await page.getByRole('link',{name:'Dashboard',exact:true}).click();await page.getByRole('article',{name:'total count',exact:true}).getByText('5',{exact:true}).waitFor();
  const users=await fetch(`${base}/api/users`,{headers:{Authorization:`Bearer ${session.accessToken}`}});assert.equal(users.status,role==='admin'?200:403);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Welcome back'}).waitFor();
  console.log(`Release browser: ${role} login/dashboard/permissions/logout passed`);
 }
 assert.deepEqual(errors,[]);await context.close();
}finally{await browser.close();}
