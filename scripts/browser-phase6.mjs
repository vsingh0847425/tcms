import assert from 'node:assert/strict';
import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH??=resolve('.local/playwright');
const {chromium}=await import('playwright-core');
if(!process.env.TEST_DATABASE_NAME?.startsWith('tcms_test_'))throw new Error('Use disposable browser runner');
const browser=await chromium.launch({headless:true});let page;
try{
 const context=await browser.newContext();page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://127.0.0.1:5173/api/**',route=>route.continue({url:route.request().url().replace(':5173',':3002')}));
 await page.goto('http://127.0.0.1:5173/login');
 await page.getByRole('button',{name:'Dark mode',exact:true}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 24, 39)');
 await page.reload();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 assert.equal(await page.getByRole('button',{name:'Dark mode',exact:true}).getAttribute('aria-pressed'),'true');
 console.log('Browser passed: theme context changes palette and survives reload without session storage');
 async function login(role){await page.goto('http://127.0.0.1:5173/login');await page.getByLabel('Email address').fill(`${role}@tcms.demo`);await page.getByLabel('Password',{exact:true}).fill(process.env.DEMO_PASSWORD);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Projects',exact:true}).waitFor();await page.getByRole('link',{name:'Customer Portal',exact:true}).click();await page.getByRole('link',{name:'Dashboard',exact:true}).click();}
 async function known(){await page.getByRole('article',{name:'total count',exact:true}).getByText('5',{exact:true}).waitFor();await page.getByRole('article',{name:'Execution coverage',exact:true}).getByText('60.0%',{exact:true}).waitFor();await page.getByRole('article',{name:'Pass rate',exact:true}).getByText('50.0%',{exact:true}).waitFor();await page.getByRole('article',{name:'Defects per 100 executed cases',exact:true}).getByText('66.7',{exact:true}).waitFor();}
 for(const role of ['admin','test-lead','tester','read-only']){
  await login(role);await known();await page.getByTestId('status-chart').locator('.recharts-sector').first().waitFor();assert.ok(await page.getByTestId('trend-chart').locator('.recharts-line').count()>=2);assert.ok(await page.getByTestId('priority-chart').locator('.recharts-bar').count()>=2);await page.getByRole('table',{name:'Priority distribution'}).waitFor();await page.getByRole('table',{name:'Tester progress'}).getByText('Demo tester',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await known();
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['tcms.theme']);
  console.log(`Browser passed: ${role} dashboard values, all three charts and theme switch preserves session`);
  if(role!=='read-only'){await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Welcome back'}).waitFor();}
 }
 await page.getByTestId('status-chart').locator('.recharts-sector').first().hover();await page.getByTestId('status-chart').locator('.recharts-default-tooltip').waitFor({state:'visible'});
 await page.getByLabel('From (UTC)',{exact:true}).fill('2026-01-02');await page.getByLabel('Through (UTC)',{exact:true}).fill('2026-01-02');await page.getByRole('button',{name:'Apply report filters',exact:true}).click();await page.getByRole('article',{name:'pending count',exact:true}).getByText('5',{exact:true}).waitFor();await page.getByRole('article',{name:'Pass rate',exact:true}).getByText('N/A',{exact:true}).waitFor();await page.getByText('No execution activity in this period.',{exact:true}).waitFor();
 await page.getByLabel('From (UTC)',{exact:true}).fill('2026-01-03');await page.getByLabel('Through (UTC)',{exact:true}).fill('2026-01-01');await page.getByRole('button',{name:'Apply report filters',exact:true}).click();await page.getByRole('alert').filter({hasText:'start must be before'}).waitFor();await page.getByRole('button',{name:'All time',exact:true}).click();await known();
 console.log('Browser passed: chart interaction, UTC date filtering, invalid range and empty-period rates');
 await page.getByRole('link',{name:'Test suites',exact:true}).click();await page.getByRole('link',{name:'Release smoke checks',exact:true}).click();await page.getByRole('link',{name:'View suite report',exact:true}).click();await page.getByRole('heading',{name:'Suite report',exact:true}).waitFor();await known();
 await page.getByRole('link',{name:'Test runs',exact:true}).click();await page.getByRole('link',{name:'Analytics fixture run',exact:true}).click();await page.getByRole('link',{name:'View run report',exact:true}).click();await page.getByRole('heading',{name:'Run report',exact:true}).waitFor();await known();await page.getByRole('button',{name:'All time',exact:true}).click();await page.getByRole('heading',{name:'Run report',exact:true}).waitFor();
 console.log('Browser passed: suite/run reports and retained run scope');
 await page.getByRole('link',{name:'Projects',exact:true}).click();await page.getByRole('link',{name:'Empty analytics project',exact:true}).click();await page.getByRole('link',{name:'Dashboard',exact:true}).click();await page.getByRole('article',{name:'total count',exact:true}).getByText('0',{exact:true}).waitFor();await page.getByRole('article',{name:'Execution coverage',exact:true}).getByText('N/A',{exact:true}).waitFor();await page.getByText('No cases in this report population.',{exact:true}).waitFor();assert.deepEqual(errors,[]);
 console.log('Browser passed: empty-project charts and undefined denominators');await context.close();
}catch(error){if(page){await page.screenshot({path:'.local/phase6-browser-failure.png',fullPage:true});console.error('Browser failed at',page.url());}throw error;}finally{await browser.close();}
