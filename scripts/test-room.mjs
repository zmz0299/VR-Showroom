import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch({channel:'chrome',headless:true,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4175');
  await page.waitForSelector('#scene canvas');
  await page.waitForTimeout(700);
  await page.screenshot({path:'reports/room.png'});
  await page.click('#top');
  await page.click('#path');
  await page.click('#walls');
  await page.click('#home');
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#scene canvas').count(),1);
  console.log('room blockout OK');
} finally { await browser.close(); }
