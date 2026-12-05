import assert from 'node:assert/strict';
import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH??=resolve('.local/playwright');
const {chromium}=await import('playwright-core');
if(!process.env.TEST_DATABASE_NAME?.startsWith('tcms_test_'))throw new Error('Use disposable browser runner');
const browser=await chromium.launch({headless:true});
let page;
try{
  const context=await browser.newContext();page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://127.0.0.1:5173/api/**',route=>route.continue({url:route.request().url().replace(':5173',':3002')}));
  async function login(role){await page.goto('http://127.0.0.1:5173/login');await page.getByLabel('Email address').fill(`${role}@tcms.demo`);await page.getByLabel('Password',{exact:true}).fill(process.env.DEMO_PASSWORD);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Projects',exact:true}).waitFor();await page.getByRole('link',{name:'Customer Portal',exact:true}).click();}
  await login('test-lead');await page.getByRole('link',{name:'Test cases',exact:true}).click();
  await page.getByRole('table',{name:'Test cases',exact:true}).waitFor();
  const rows=await page.getByRole('table',{name:'Test cases'}).getByRole('row').count();assert.ok(rows<25,`Expected virtualization, saw ${rows} rows`);
  await page.getByLabel('Scrollable case rows').evaluate(el=>el.scrollTop=4000);
  await page.waitForFunction(()=>Number(document.querySelector('.virtual-list [aria-rowindex]')?.getAttribute('aria-rowindex'))>20);
  await page.getByRole('button',{name:'Next',exact:true}).last().click();await page.getByText('Page 2',{exact:true}).waitFor();
  console.log('Browser passed: pagination and bounded virtual rows');
  await page.getByRole('link',{name:'Create test case',exact:true}).click();await page.getByLabel('Title',{exact:true}).fill('Browser checkout case');await page.getByLabel('Description',{exact:true}).fill('<img src=x onerror="window.tcmsXss=true">');
  await page.getByLabel('Tags (comma separated)').fill('browser, checkout');await page.getByLabel('Assigned tester').selectOption({label:'Demo tester'});await page.getByLabel('Action for step 1',{exact:true}).fill('Submit order');await page.getByLabel('Expected result for step 1',{exact:true}).fill('Confirmation appears');
  await page.getByRole('button',{name:'Add step',exact:true}).click();await page.getByLabel('Action for step 2',{exact:true}).fill('Open invoice');await page.getByLabel('Expected result for step 2',{exact:true}).fill('Invoice appears');await page.getByRole('button',{name:'Save test case',exact:true}).click();await page.getByRole('heading',{name:'Browser checkout case',exact:true}).waitFor();
  await page.getByRole('link',{name:'Edit case',exact:true}).click();await page.getByLabel('Title',{exact:true}).fill('Browser checkout edited');await page.getByRole('button',{name:'Move up',exact:true}).nth(1).click();await page.getByRole('button',{name:'Save test case',exact:true}).click();await page.getByRole('heading',{name:'Browser checkout edited',exact:true}).waitFor();
  await page.getByText('<img src=x onerror="window.tcmsXss=true">',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.tcmsXss),undefined);assert.equal(await page.locator('main img[src=x]').count(),0);
  console.log('Browser passed: case create/edit, steps, tags, assignment and XSS rendered as text');
  await page.getByRole('link',{name:'Test suites',exact:true}).click();await page.getByRole('button',{name:'Create suite',exact:true}).click();await page.getByLabel('Suite name').fill('Browser suite');await page.getByLabel('Description',{exact:true}).fill('Browser membership test');await page.getByRole('button',{name:'Save suite',exact:true}).click();await page.getByRole('link',{name:'Browser suite',exact:true}).click();
  await page.getByRole('button',{name:'Manage cases',exact:true}).click();await page.getByLabel('Find cases').fill('Browser checkout');await page.getByRole('button',{name:'Search cases',exact:true}).click();await page.getByLabel('Include Browser checkout edited').check();await page.getByRole('button',{name:'Save membership',exact:true}).click();await page.getByRole('link',{name:'Browser checkout edited',exact:true}).waitFor();
  await page.getByLabel('Include Browser checkout edited').uncheck();await page.getByRole('button',{name:'Save membership',exact:true}).click();await page.getByText('No cases in this suite.',{exact:true}).waitFor();
  console.log('Browser passed: suite creation and membership add/remove');
  await page.getByRole('link',{name:'Test cases',exact:true}).click();await page.getByLabel('Search',{exact:true}).fill('Browser checkout');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await page.getByText('1 records',{exact:true}).waitFor();await page.getByLabel('Select Browser checkout edited').check();await page.getByLabel('New priority').selectOption('critical');await page.getByRole('button',{name:'Apply to selected',exact:true}).click();await page.getByText('1 cases updated.',{exact:true}).waitFor();await page.getByRole('table',{name:'Test cases'}).getByText('critical',{exact:true}).waitFor();
  await page.getByLabel('Select Browser checkout edited').check();await page.getByLabel('Bulk action').selectOption('delete');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Apply to selected',exact:true}).click();await page.getByText('No cases match these filters.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Welcome back'}).waitFor();
  console.log('Browser passed: filter and bulk priority/delete');
  for(const role of ['tester','read-only']){
    await login(role);await page.getByRole('link',{name:'Test cases',exact:true}).click();await page.getByRole('table',{name:'Test cases',exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:'Create test case',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Apply to selected',exact:true}).count(),0);
    await page.getByRole('table',{name:'Test cases'}).getByRole('link').first().click();await page.getByRole('heading',{name:'Test steps',exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:'Edit case',exact:true}).count(),0);
    await page.getByRole('link',{name:'Test suites',exact:true}).click();await page.getByRole('link',{name:'Browser suite',exact:true}).click();await page.getByRole('heading',{name:'Saved suite cases'}).waitFor();assert.equal(await page.getByRole('button',{name:'Manage cases',exact:true}).count(),0);
    await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Welcome back'}).waitFor();console.log(`Browser passed: ${role} view-only authoring controls`);
  }
  assert.deepEqual(errors,[]);await context.close();
}catch(error){if(page){await page.screenshot({path:'.local/phase4-browser-failure.png',fullPage:true});console.error('Browser state:',page.url(),'steps:',await page.locator('fieldset').count());}throw error;}finally{await browser.close();}
