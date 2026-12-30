import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'

const remote=process.argv.slice(2).find(arg=>!arg.startsWith('--'))
const url=remote || 'http://127.0.0.1:4186/'
const lab=process.argv.includes('--lab')
let server,browser
try {
  if(!remote){
    server=spawn('python',['dist/lan/lan-server.py','--interface','127.0.0.1/32','--port','4186',
      ...(lab?['--lab-port','4176']:[])],
      {windowsHide:true,stdio:['ignore','pipe','inherit']})
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited')})])
  }
  const live=process.argv.includes('--live')
  for(const path of ['.env','camera.url','lan-server.py','assets/']){
    assert.equal((await fetch(url+path)).status,404)
  }
  assert.equal((await fetch(url+'api/camera/frame?camera_id=cam_main')).status,live?403:404)
  assert.equal((await fetch(url+'api/lab/readings')).status,lab?403:404)
  if(lab){
    const headers={'X-Showroom':'readings'}
    assert.equal((await fetch(url+'api/lab/readings?device=other',{headers})).status,403)
    const response=await fetch(url+'api/lab/readings',{headers})
    assert.equal(response.status,200)
    const data=await response.json()
    assert.deepEqual(Object.keys(data).sort(),['records','source','status'])
    assert.ok(Array.isArray(data.records))
    assert.doesNotMatch(JSON.stringify(data),/token|operator_id|meter_addr|session_id|command_id/i)
  }
  const range=await fetch(url+'assets/showroom.mp4',{headers:{Range:'bytes=100-149'}})
  assert.equal(range.status,206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),readFileSync('dist/lan/public/assets/showroom.mp4').subarray(100,150))
  browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  page.on('request',r=>{if(r.url().includes('/api/'))errors.push('Unexpected API call')})
  await page.goto(url)
  await page.click('#enter:enabled',{timeout:20000})
  await page.waitForSelector('#hud:visible')
  assert.ok(await page.locator('#view canvas').isVisible())
  assert.equal(await page.evaluate(async()=>!!(await import('./devices.js')).devices[0].camera),live)
  assert.equal(await page.evaluate(async()=>(await import('./devices.js')).devices.some(d=>d.controls)),false)
  assert.equal(await page.evaluate(async()=>!!(await import('./devices.js')).devices.find(d=>d.object==='product lightbox 1')?.labModel),lab)
  await page.keyboard.down('w')
  await page.waitForTimeout(1000)
  await page.keyboard.up('w')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#resume:visible',{timeout:5000})
  await page.evaluate(async()=>{
    const video=document.createElement('video')
    video.src='assets/showroom.mp4'
    video.muted=true
    document.body.append(video)
    await video.play()
    video.currentTime=43
  })
  await page.waitForFunction(()=>document.querySelector('video').currentTime>43.2,null,{timeout:10000})
  assert.deepEqual(errors,[])
  console.log(url,'PASS: 3D entry, navigation, video range and seek, private files excluded and camera configuration checked')
} finally {
  await browser?.close()
  server?.kill()
}
