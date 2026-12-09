import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.DOCS_TEST_URL||'http://127.0.0.1:8080/';
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(base);await page.getByRole('heading',{name:'One select runtime. Many ecosystems.'}).waitFor();
 await page.locator('#scopePicker summary').click();await page.locator('[data-scope=react]').click();await page.locator('article').waitFor();
 await page.locator('#searchOpen').click();await page.locator('#searchInput').fill('Fenwick');await page.locator('#searchResults a').first().waitFor();await page.locator('#searchClose').click();
 await page.goto(base+'#/');await page.goto(base+'#/playground');await page.locator('#runtimeBadge').getByText('Live',{exact:true}).waitFor({timeout:20000});
 const frame=page.frameLocator('#labFrame');await page.locator('[data-action=open]').click();await page.locator('[data-action=set-value]').click();await page.waitForFunction(()=>document.querySelector('#metricSelected').textContent.includes('p-1'));
 assert.deepEqual(await frame.locator('enhanced-select').evaluate(e=>e.getSelectedValues()),['p-1']);
 await page.locator('[data-action=clear]').click();await page.waitForFunction(()=>document.querySelector('#metricSelected').textContent==='[]');
 const frameworks=process.env.FULL_ADAPTER_TEST==='1'?['vanilla','react','vue','solid','svelte','angular','react-native']:['vanilla'];
 for(const f of frameworks){await page.locator('[data-key=framework]').selectOption(f);await page.waitForFunction(f=>document.querySelector('#runtimeStatus').textContent.includes(`Running actual ${f} adapter/runtime.`),f,{timeout:25000});assert.equal(await frame.locator('enhanced-select').count(),1);await page.locator('[data-action=open]').click();await page.locator('[data-action=close]').click();}
 await page.goto(base+'#/data-lab');await page.locator('#dhInstall').click();await page.getByText('Snapshot active',{exact:true}).waitFor({timeout:60000});assert.match(await page.locator('#dhInfo').textContent(),/logical rows/);await page.locator('#dhGo').click();await page.waitForTimeout(600);await page.locator('#dhLock').click();await page.getByText('Gate locked.',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);console.log('Browser smoke passed:',frameworks.join(', '),'and Data Hub lab');
} finally {await browser.close();}
