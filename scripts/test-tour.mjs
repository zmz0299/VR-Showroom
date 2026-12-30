import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const seed = process.argv.includes('--seed');
const output = seed?'runs/seed0':'reports/gs0';
const browser = await chromium.launch({channel:'chrome', headless:true,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
  for (const mobile of [false,true]){
    const page = await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1120,height:700},hasTouch:mobile,isMobile:mobile});
    page.on('pageerror',e=>console.log(e.message));
    page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,500))});
    if(seed) for(const name of ['cameras.json','scene.splat']){
      await page.route('**/'+name,route=>route.fulfill({path:output+'/'+name}));
    }
    await page.goto('http://127.0.0.1:4174');
    await page.waitForSelector('#status[hidden]',{state:'attached',timeout:15000});
    await page.waitForTimeout(1800);
    const canvas = page.locator('#view canvas').first();
    const original = await canvas.screenshot();
    await page.screenshot({path:output+(mobile?'/mobile.png':'/tour.png')});
    await page.click('#next');
    await page.waitForTimeout(1200);
    assert(!original.equals(await canvas.screenshot()));
    await page.click('#plus');
    await page.click('#home');
    if(mobile){
      const client=await page.context().newCDPSession(page);
      for(const [type,x] of [['touchStart',120],['touchMove',200],['touchEnd',0]]) {
        await client.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:340}]:[]});
      }
    } else {
      await page.mouse.move(400,300);
      await page.mouse.down();
      await page.mouse.move(520,350,{steps:5});
      await page.mouse.up();
      await page.mouse.wheel(0,-120);
      await page.click('#full');
      await page.waitForFunction(()=>!!document.fullscreenElement);
      await page.click('#full');
    }
    console.log(mobile?'mobile':'desktop',await page.locator('#count').textContent());
    await page.close();
  }
} finally {await browser.close()}
