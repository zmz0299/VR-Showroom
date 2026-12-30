import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({channel:'chrome', headless:true,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
  for (const mobile of [false,true]) {
    const page = await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},hasTouch:mobile,isMobile:mobile});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') console.log(m.text())});
    page.setDefaultTimeout(8000);
    await page.goto('http://127.0.0.1:4173');
    await page.waitForSelector('[data-model="0"]');
    const snap=()=>page.locator('canvas').screenshot();
    const before=await snap();
    await page.screenshot({path:mobile?'reports/mobile.png':'reports/desktop.png'});
    if(mobile) {
      const client=await page.context().newCDPSession(page);
      for(const [type,x] of [['touchStart',120],['touchMove',220],['touchEnd',0]]) {
        await client.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:340}]:[]});
      }
    } else {
      await page.mouse.move(500,350);
      await page.mouse.down();
      await page.mouse.move(670,420,{steps:4});
      await page.mouse.up();
      const dragged=await snap();
      assert(!before.equals(dragged));
      await page.mouse.wheel(0,350);
      await page.waitForTimeout(200);
      assert(!dragged.equals(await snap()));
      await page.click('#full');
      await page.waitForFunction(()=>document.fullscreenElement!==null);
      await page.click('#full');
      await page.waitForFunction(()=>document.fullscreenElement===null);
    }
    assert(!before.equals(await snap()));
    await page.click('#top');
    await page.click('#poses');
    assert.equal(await page.getAttribute('#poses','aria-pressed'),'true');
    await page.click('#reset');
    const count = await page.locator('#models option').count();
    for (let i=1;i<count;i++) {
      await page.selectOption('#models',String(i));
      await page.waitForSelector('[data-model="'+i+'"]');
    }
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'desktop',count,'models OK');
    await page.close();
  }
} finally { await browser.close(); }
