import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const url=process.argv.includes('--lan')?'http://192.168.1.253:4176/':'http://127.0.0.1:4176/'
try{
  const page=await browser.newPage({viewport:{width:1920,height:919}})
  const errors=[],videos=[]
  const live=process.argv.includes('--live')
  let polls=0,labUnavailable=false
  page.on('request',r=>{if(r.url().endsWith('/api/lab/readings'))polls++})
  let frames=0
  if(!live)await page.route('**/api/camera/frame?**',route=>route.fulfill({
    path:'web/walk/assets/demo.jpg',contentType:'image/jpeg',
    headers:{'X-Captured-At':String(Date.now()/1000)}
  }))
  if(!live)await page.route('**/api/lab/readings',route=>{
    if(labUnavailable)return route.fulfill({status:503})
    const record={time:'2026-12-28 10:00:00',kind:'pulse',liveMs:0,
      phases:[[220,1,220],[221,1,221],[222,1,222]],frequency:50,error:-0.12}
    return route.fulfill({json:{status:'online',source:{status:'unconfigured'},records:[
      {...record,kind:'realtime',time:'2026-12-28 10:00:05',liveMs:1500,error:0.03},record
    ]}})
  })
  page.on('request',r=>{if(r.url().includes('/api/camera/frame?'))frames++})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().endsWith('.mp4'))videos.push(r.url())})
  // Observe the real camera and test visibility with a separate camera. No teleporting.
  await page.route('**/app.js',async route=>{
    const res=await route.fetch()
    await route.fulfill({response:res,body:(await res.text()).replace('function home(){','window.test={camera,world,pick,T,devices}; function home(){')})
  })
  await page.goto(url)
  await page.waitForSelector('#enter:enabled')
  await page.screenshot({path:'reports/walk-welcome.png'})
  await page.click('#enter')
  await page.waitForFunction(()=>document.pointerLockElement)
  const pose=()=>page.evaluate(()=>[...test.camera.position.toArray(),test.camera.rotation.x,test.camera.rotation.y])
  const start=await pose()
  const key=async (name,condition,holdMs=0)=>{
    await page.keyboard.down(name)
    try{
      await page.waitForFunction(condition,null,{timeout:18000})
      if(holdMs)await page.waitForTimeout(holdMs)
    }
    catch(err){console.log('Key',name,await pose(),await page.evaluate(()=>[document.hasFocus(),!!document.pointerLockElement]));throw err}
    finally{await page.keyboard.up(name)}
  }
  const look=async (yaw,pitch=0)=>{
    await page.evaluate(([y,p])=>{
      const r=test.camera.rotation
      window.dispatchEvent(new MouseEvent('mousemove',{movementX:Math.round((r.y-y)/.0026),movementY:Math.round((r.x-p)/.0026)}))
    },[yaw,pitch])
    await page.waitForTimeout(350)
  }
  assert.equal(await page.locator('#target').isVisible(),false)
  const corners=await page.evaluate(()=>{
    const {camera,T}=test
    camera.updateMatrixWorld()
    return [[-3.74,2.2175,-2.016],[-2.06,1.1025,-2.016],[-3.81,1.0075,-1.681]].map(pt=>{
      const p=new T.Vector3(...pt).project(camera)
      return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2]
    })
  })
  console.log('Start framing',corners)
  for(const [i,[u,v]] of [[559,89],[1231,540],[491,624]].entries())
    assert.ok(Math.hypot(corners[i][0]-u,corners[i][1]-v)<4,'start framing')
  await page.screenshot({path:'reports/walk-entry.png'})
  await page.setViewportSize({width:1440,height:900})
  await page.mouse.down()
  await page.mouse.up()
  assert.equal(await page.locator('#panel').isVisible(),false)
  await key('d',()=>test.camera.position.x>2.48)
  await key('w',()=>test.camera.position.z< -1.81,400)
  assert.ok((await pose())[2]<-1.65,'reached certificate wall')
  assert.ok((await pose())[2]>=-1.87,'certificate wall collision')
  await page.keyboard.press('r')
  assert.deepEqual(await pose(),start)
  await key('d',()=>test.camera.position.x>-.14)
  await look(Math.PI/2)
  await key('a',()=>test.camera.position.z>1.2)
  await key('d',()=>test.camera.position.z<.06)
  assert.ok(Math.abs((await pose())[2])<.2,'walk across the cleared center')
  assert.ok(await page.evaluate(()=>test.world.bounds.every(b=>
    b.max.x< -1.35||b.min.x>1.35||b.max.z< -1.2||b.min.z>1.2)))
  await page.screenshot({path:'reports/walk-center.png'})
  await key('w',()=>test.camera.position.x< -3.66,400)
  const end=await pose()
  console.log('End wall',end)
  assert.ok(end[0]>=-3.71&&end[0]<-3.52)
  await key('s',()=>test.camera.position.x> -2.82)
  await key('d',()=>test.camera.position.z<-.64)
  const aimAt=async ([mx,my,mz])=>{
    const [x,y,z]=await pose()
    await look(Math.atan2(x-mx,z-mz),Math.atan2(my-y,Math.hypot(x-mx,z-mz)))
  }
  const meters=await page.evaluate(()=>test.devices.slice(0,3).map(d=>({
    name:d.name,point:test.world.scene.getObjectByName(d.object).position.toArray()
  })))
  assert.deepEqual(meters.map(m=>m.name),['单相电能表','三相四线电能表','三相三线电能表'])
  for(const point of [[-2.9,1.66,-2.023],[-3.32,1.86,-2.023],[-2.96,1.46,-2.023],[-2.70,1.91,-2.023]]){
    await aimAt(point)
    assert.equal(await page.locator('#target').isVisible(),false)
    assert.equal(await page.locator('#aim svg').isVisible(),false)
    await page.mouse.down()
    await page.mouse.up()
    assert.equal(await page.locator('#panel').isVisible(),false)
  }
  for(const i of [0,2,1]){
    await aimAt(meters[i].point)
    await page.waitForSelector('#target:visible',{timeout:4000})
    assert.equal(await page.locator('#meterName').textContent(),meters[i].name)
    assert.ok((await page.locator('#meterInfo').innerText()).length>10)
    assert.ok(await page.locator('#aim svg').isVisible())
    assert.equal(frames,0,'no camera until a meter is clicked')
  }
  const atBoard=await pose()
  console.log('At board',atBoard)
  const checks=await page.evaluate(async()=>{
    const {T,world,camera,pick,devices}=test
    const {createPicker}=await import('./navigation.js')
    const board=world.scene.getObjectByName('meter-three-four')
    const c=camera.clone()
    const result=[!!pick(c)]
    c.position.set(-2.9,1.61,1.1)
    c.lookAt(board.position)
    result.push(!!pick(c))
    c.position.set(-2.9,1.61,-.8)
    c.lookAt(board.position)
    const wall=new T.Mesh(new T.BoxGeometry(2,3,.1))
    wall.position.set(-2.9,1.5,-1.45)
    wall.updateMatrixWorld()
    result.push(!!createPicker({...world,occluders:[...world.occluders,wall]},devices)(c))
    const behind=world.scene.getObjectByName('demo backing')
    const region={center:[-2.9,1.61,-2.28],size:[.25,.3,.04]}
    result.push(!!createPicker(world,[{distance:2,region}])(c),!!behind)
    return result
  })
  assert.deepEqual(checks,[true,false,false,false,true])
  await page.screenshot({path:'reports/walk-device.png'})
  assert.equal(frames,0)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#panel[open] .cameraLive:visible',{timeout:15000})
  assert.equal(await page.locator('#title').innerText(),meters[1].name)
  await page.waitForFunction(()=>!document.pointerLockElement&&document.querySelector('#media canvas')?.width>0)
  const first=frames
  await page.waitForTimeout(1200)
  assert.ok(frames>first+2)
  assert.equal(await page.locator('#media .cameraLive').isVisible(),true)
  console.log(live?'Lab camera':'Test camera',await page.locator('#media canvas').evaluate(c=>[c.width,c.height]),'requests in 1.2s:',frames-first)
  await page.getByRole('button',{name:'演示台全景',exact:true}).click()
  await page.waitForSelector('#panel[open] img')
  await page.waitForFunction(()=>!document.pointerLockElement&&document.querySelector('#media img').naturalWidth>0)
  assert.equal(await page.locator('#media img').evaluate(i=>i.naturalWidth),1702)
  assert.equal(videos.length,0)
  const paused=frames
  await page.keyboard.down('w')
  await page.waitForTimeout(400)
  await page.keyboard.up('w')
  assert.equal(frames,paused)
  assert.deepEqual(await pose(),atBoard)
  await page.screenshot({path:'reports/walk-panel.png'})
  await page.getByText('电表细节',{exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('#media img').naturalWidth>0)
  await page.getByText('演示台 · 实拍录像',{exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.2)
  assert.ok(await page.locator('video').evaluate(v=>v.duration>30&&v.duration<31&&v.videoWidth===1280))
  await page.evaluate(()=>{window.clip=document.querySelector('video');clip.currentTime=28})
  await page.waitForFunction(()=>clip.currentTime>28.2&&!clip.seeking)
  await page.screenshot({path:'reports/walk-meter-video.png'})
  await page.locator('#tabs button').last().click()
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.2)
  assert.ok(videos.length>0)
  await page.waitForFunction(()=>clip.paused&&!clip.src)
  await page.evaluate(()=>{window.oldVideo=document.querySelector('video');oldVideo.currentTime=43})
  await page.waitForFunction(()=>oldVideo.currentTime>43.2&&!oldVideo.seeking)
  await page.screenshot({path:'reports/walk-video.png'})
  await page.locator('#continue').click()
  await page.waitForFunction(()=>!document.querySelector('video')&&oldVideo.paused&&!oldVideo.src&&
    oldVideo.networkState===HTMLMediaElement.NETWORK_EMPTY&&oldVideo.readyState===HTMLMediaElement.HAVE_NOTHING)
  assert.deepEqual(await pose(),atBoard)
  console.log('Video detached and network idle')
  for(const i of [0,2]){
    await aimAt(meters[i].point)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForSelector('#panel[open] .cameraLive:visible',{timeout:15000})
    assert.equal(await page.locator('#title').innerText(),meters[i].name)
    await page.click('#close')
    await page.waitForTimeout(250)
  }
  await aimAt(meters[1].point)
  console.log('PASS: all three meter hints and camera panels, inactive board and controls')
  // Use a local Playwright response for the camera contract. No external camera requests.
  await page.route('https://player.invalid/**',r=>r.fulfill({contentType:'text/html',body:
    `<script>onload=()=>setTimeout(()=>parent.postMessage({type:"camera-offline"},"${new URL(url).origin}"),200)</script>`}))
  await page.evaluate(()=>test.devices[1].liveUrl='https://player.invalid/preview')
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#panel[open]',{timeout:3000})
  await page.waitForSelector('#media .cameraLive:visible')
  await page.click('#close')
  await page.waitForTimeout(150)
  const closed=frames
  await page.waitForTimeout(500)
  assert.equal(frames,closed)
  assert.equal(await page.locator('#media canvas').count(),0)
  const samePose=async()=>assert.ok((await pose()).every((v,i)=>Math.abs(v-atBoard[i])<.003))
  await samePose()
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#panel[open]',{timeout:3000})
  await page.locator('#tabs button').last().click()
  await page.waitForSelector('#media iframe',{state:'attached'})
  await page.waitForSelector('#media p')
  assert.equal(await page.locator('#media p').innerText(),'实时画面暂不可用')
  await page.click('#close')
  assert.equal(await page.locator('iframe').count(),0)
  await samePose()
  await key('s',()=>test.camera.position.z>-.04)
  assert.notDeepEqual(await pose(),atBoard)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#resume')
  await page.locator('#home').click()
  assert.deepEqual(await pose(),start)
  await page.keyboard.press('r')
  assert.deepEqual(await pose(),start)
  await page.waitForFunction(()=>document.pointerLockElement)
  const beforePoster=frames
  await aimAt([-2.56,1.995,2.157])
  await page.mouse.down()
  await page.mouse.up()
  assert.equal(await page.locator('#panel').isVisible(),false,'adjacent poster is inactive')
  await aimAt([-3.3,1.84,2.157])
  await page.waitForSelector('#target:visible')
  assert.match(await page.locator('#meterName').innerText(),/PEC-H3A/)
  assert.equal(frames,beforePoster)
  assert.equal(polls,0)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#panel[open] .cameraLive:visible',{timeout:15000})
  assert.match(await page.locator('#title').innerText(),/PEC-H3A/)
  const benchEnabled=await page.locator('#benchHost').isVisible()
  if(!process.argv.includes('--lan'))assert.ok(benchEnabled)
  if(benchEnabled){
    assert.equal(page.context().pages().length,1)
    await page.click('#sourceKey')
    await page.click('#benchHost [data-preset=low]')
    assert.equal(await page.locator('#benchHost #power').innerText(),'660.00 W')
    assert.equal(polls,0)
    assert.equal(await page.locator('.taskGrid button').count(),7)
    assert.ok(await page.locator('.taskGrid button').evaluateAll(items=>items[6].id==='task-info'&&items[6].getBoundingClientRect().left===items[0].getBoundingClientRect().left))
    assert.equal(await page.locator('#live,#task-inspect,#query').count(),0)
    await page.click('#task-info')
    for(const label of ['PEC-H3A','设备状态','故障自检'])assert.ok((await page.locator('#display').innerText()).includes(label))
    await page.click('#menuKey')
    await page.click('#next')
    await page.click('#next')
    await page.click('#ok')
    assert.equal(await page.inputValue('#feature'),'realtime')
    await page.click('#menuKey')
    await page.click('#digit-0')
    assert.equal(await page.inputValue('#feature'),'pulse')
    await page.click('#circles')
    await page.click('#digit-1')
    assert.equal(await page.inputValue('#circles'),'2')
    await page.click('#ok')
    await page.locator('#signalText').filter({hasText:'完成'}).waitFor()
    await page.getByRole('button',{name:'数据详情',exact:true}).click()
  }
  const labEnabled=await page.locator('#sample').isVisible()
  if(!process.argv.includes('--lan'))assert.ok(labEnabled)
  if(labEnabled){
    await page.waitForSelector('#readings tr',{state:'attached'})
    await page.waitForSelector('#sourceReadings tr')
    if(!live)assert.equal(await page.locator('#sourceStatus').innerText(),'实物源未配置')
    assert.equal(await page.locator('#readings tr').count(),3)
    assert.match(await page.locator('#labModel').innerText(),/DF6373/)
    if(!live){
      await page.waitForSelector('#recordType.live')
      await page.waitForFunction(()=>!document.querySelector('#recordType').classList.contains('live'))
      assert.match(await page.locator('#recordType').innerText(),/历史/)
      await page.locator('#recordTime').selectOption({index:1})
      assert.equal(await page.locator('#meterError').innerText(),'-0.1200')
      await page.waitForResponse(r=>r.url().endsWith('/api/lab/readings'))
      assert.equal(await page.locator('#meterError').innerText(),'-0.1200')
      await page.locator('#recordTime').selectOption('latest')
      labUnavailable=true
      await page.waitForSelector('#labStatus[data-state=unavailable]')
      assert.match(await page.locator('#recordType').innerText(),/历史/)
      assert.equal(await page.locator('#meterError').innerText(),'0.0300')
      labUnavailable=false
      await page.waitForSelector('#recordType.live')
    }
  }
  assert.match(await page.locator('#specs').innerText(),/51 次/)
  assert.ok(frames>beforePoster)
  if(!live)await page.screenshot({path:'.cache/pec-panel.png'})
  await page.getByRole('button',{name:'产品展板'}).click()
  await page.waitForFunction(()=>document.querySelector('#media img')?.naturalWidth===1134)
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.locator('#panel').evaluate(p=>p.scrollWidth<=p.clientWidth))
  await page.screenshot({path:'.cache/pec-mobile.png'})
  if(benchEnabled){
    await page.getByRole('button',{name:'实时画面',exact:true}).click()
    assert.equal(await page.locator('#benchHost #power').innerText(),'660.00 W')
    assert.ok(await page.locator('#panel').evaluate(p=>p.scrollWidth<=p.clientWidth))
  }
  await page.click('#close')
  const closedPolls=polls
  await page.waitForFunction(()=>document.pointerLockElement)
  await page.setViewportSize({width:1440,height:900})
  await page.keyboard.press('r')
  await aimAt(meters[1].point)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForSelector('#panel[open]')
  assert.equal(await page.locator('#details').isVisible(),false)
  await page.click('#close')
  await page.waitForTimeout(2200)
  assert.equal(polls,closedPolls)
  console.log('PASS: PEC-H3A poster, camera, readings, specifications and return to meter')
  assert.deepEqual(errors,[])
  console.log('PASS: entry, pointer lock, walking, collisions, occlusion, panel, playback, seeking, cleanup, resume, Escape, home')
} finally {await browser.close()}
