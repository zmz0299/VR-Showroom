import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

// Load the actual Vue entry and Three.js scene, but intercept all API calls,
// including login, commands and the lab socket. No instrument traffic.
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'})
  if(process.env.STAGED_SHOWROOM){
    await page.route(/^http:\/\/127\.0\.0\.1:5173\/(showroom\.html|assets\/[\w.-]+)$/,route=>
      route.fulfill({path:process.env.STAGED_SHOWROOM+new URL(route.request().url()).pathname}))
  }
  page.setDefaultTimeout(12000)
  const commands=[],errors=[]
  let failStatus=false,reading=false
  let sourceSample=0,sourceStalled=false
  let dropVideo=false,dropReading=false,videoFrames=0
  let lease,role,online=true,releases=0,renews=0,conflict=false,readFailure=false,leaseDelay=0
  const actions=['query_device_info','query_device_status','query_error_check','pulse_error_set','pulse_error_read',
    'line_check','walk_word_set','walk_word_read','day_error_set','day_error_read','set_time','realtime_set','realtime_read'].map(s=>'gdw_'+s)
  const sourceActions=['source_set_parameters','source_start','source_pause_current','source_stop','source_read_actual_output']
  const sourceCommands=[]
  const bindings=[]
  let mockSource=true,short=false
  let attendance,confirmed=0
  const source=()=>({id:'SRC-001',kind:'source',lab_id:'LAB-001',simulation:mockSource,online:true,
    driver:mockSource?'mock':'three_phase_source',capabilities:{actions:sourceActions},
    attendance,guard_deadline:attendance?.idle_until??(sourceCommands.at(-1)?.action==='source_start'?Date.now()/1000+35:undefined),
    device_info:{protocol:'three_phase_source_0192'},actual_output:{complete:!short,sampled_at:Date.now()/1000,
      voltage:['220.44','220.49','220.47'],current:['5.0023','5.0054','5.0031']}})
  const state=()=>({devices:[source(),{id:'CAL-DF6373',name:'DF6373 现场校验仪',lab_id:'LAB-001',kind:'calibrator',
    driver:'gdw12335',simulation:false,online,device_info:{device_model:'DF6373'},capabilities:{actions}}],
    leases:lease&&Date.now()>=leaseDelay?[lease]:[],commands:[],agent_online:true,estop:false,time:Date.now()/1000})
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('409'))console.log(m.text().slice(0,150))})
  await page.routeWebSocket('**/ws/events',ws=>{
    let timer
    ws.onMessage(()=>{
      const send=()=>ws.send(JSON.stringify(state()))
      send()
      timer=setInterval(send,200)
    })
    ws.onClose(()=>clearInterval(timer))
  })
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,method=req.method()
    const json=(body,status=200)=>route.fulfill({status,json:body})
    if(path==='/api/camera/frame'){
      if(dropVideo)return json({},503)
      videoFrames++
      return route.fulfill({path:'web/walk/assets/demo.jpg',contentType:'image/jpeg',
        headers:{'X-Captured-At':String(Date.now()/1000)}})
    }
    if(path==='/api/lab/readings'){
      if(dropReading)return json({},503)
      const pulseRead=commands.includes('gdw_pulse_error_read')
      return json({status:'online',source:{
      status:'online',sampledAt:Date.now()/1000,complete:!sourceStalled,liveMs:sourceStalled?350:5000,
      totalActive:3309.40,angles:[0.25,0,0],phases:[[220.44,5.0023,1102.70,2.79],[220.49,5.0054,1103.66,-2],
        [220.47,5.0031,1103.04+(sourceSample++%10)/100,-1.83]]},records:[{
      time:pulseRead?'2026-12-29 11:56:27':'2026-12-28 17:33:28',kind:'pulse',
      liveMs:0,phases:[[220,1,220],[220,1,220],[220,1,220]],frequency:pulseRead?50.003:50,error:pulseRead?400:-0.14}]})
    }
    if(path==='/api/auth/login'){
      role=req.postDataJSON().username
      return json({token:'test-only',user:{role,id:role==='observer'?'visitor':'demo'}})
    }
    assert.equal(req.headers().authorization,'Bearer test-only')
    if(path==='/api/state')return json(state())
    if(path==='/api/devices'&&method==='GET')return json([source()])
    if(path==='/api/devices/SRC-001'&&method==='PATCH'){
      assert.ok(role==='admin'&&mockSource&&!lease)
      bindings.push(req.postDataJSON())
      return json({})
    }
    if(path==='/api/laboratories/LAB-001/lease'&&method==='DELETE'){
      releases++
      lease=null
      return json({})
    }
    if(path.startsWith('/api/laboratories/LAB-001/lease')&&method==='POST'){
      if(conflict)return json({detail:'occupied'},409)
      assert.equal(role,'operator')
      if(path.endsWith('/renew'))renews++
      lease={lab_id:'LAB-001',session_id:'fake-lease',operator_id:'demo',expires_at:Date.now()/1000+60}
      return json(lease)
    }
    if(path==='/api/laboratories/LAB-001/attend'&&method==='POST'){
      assert.deepEqual(req.postDataJSON(),{...attendance,session_id:lease.session_id,source_id:'SRC-001'})
      confirmed++
      attendance=undefined
      return json({confirmed:true})
    }
    if(path==='/api/commands'&&method==='POST'){
      const body=req.postDataJSON()
      assert.ok(lease&&online&&role==='operator')
      if(body.device_id==='SRC-001'){
        assert.ok(!mockSource&&sourceActions.includes(body.action)&&body.session_id===lease.session_id)
        sourceCommands.push(body)
        return json({...body,status:'COMPLETED',result:{acknowledged:true,simulation:false}})
      }
      assert.equal(body.device_id,'CAL-DF6373')
      assert.equal(body.session_id,lease.session_id)
      assert.ok(actions.includes(body.action)&&body.idempotency_key)
      commands.push(body.action)
      if(body.action.startsWith('gdw_query_')){
        assert.ok(!reading,'no overlapping requests')
        reading=true
        await new Promise(resolve=>setTimeout(resolve,170))
        reading=false
        if(failStatus&&body.action==='gdw_query_device_status')return json({status:'UNKNOWN',error:'测试超时'})
        const results={gdw_query_device_info:{device_model:'DF6373',device_address:'123456',hardware_version:'Demo',hardware_date:'2024-07-10',software_version:'Demo',software_date:'2026-08-01',response_time:'1.6秒',battery_capacity:'4000mAh'},
          gdw_query_device_status:{battery_percentage:82,battery_voltage:12.5},gdw_query_error_check:{summary:'自检通过',raw_flag:'0x00'}}
        return json({status:'COMPLETED',result:{readback:results[body.action]}})
      }
      if(readFailure)return json({id:'test',status:'UNKNOWN',error:'测试读数未确认'})
      if(body.action==='gdw_pulse_error_set')return json({status:'COMPLETED',result:{readback:{message:'设置成功',task_id:'0000000000000001'}}})
      if(body.action==='gdw_pulse_error_read')return json({status:'COMPLETED',result:{readback:{
        meter_addr:'000000000001',current_gear:'5.0',circles:20,temperature:'30.90',humidity:'25.50',
        constant1:6400,pulse_sample:0,level:2,meter_type:0,master_meter:0,
        groups:[{data_time:'2026-12-29 11:56:27',error1:'400.0000',error2:'0.0000',freq:'50.0030',
          pf_total:'0.99995',p_all:'3311.4656',q_all:'0.0424',
          ua:'220.4653',ia:'4.9966',phase_a:'0.1752',pf_a:'0.99996',pa:'1101.5530',qa:'3.4255',
          ub:'220.4873',ib:'5.0135',phase_b:'-0.0802',pf_b:'0.99999',pb:'1105.3328',qb:'-1.5319',
          uc:'220.5242',ic:'5.0090',phase_c:'-0.0948',pf_c:'0.99998',pc:'1104.5799',qc:'-1.8511'}]
      }}})
      if(body.action==='gdw_realtime_read')return json({status:'COMPLETED',result:{readback:{
        meter_addr:'000000000001',current_gear:'5.0',circles:20,temperature:'30.90',humidity:'25.50',
        constant1:6400,pulse_sample:0,level:2,meter_type:0,master_meter:0,
        data_time:'2026-12-29 11:56:29',error1:'-0.1225',error2:'0.0000',freq:'50.0030',
        pf_total:'0.99995',p_all:'3311.4656',q_all:'0.0424',
        ua:'220.4653',ia:'4.9966',ja:'0.1752',cos_a:'0.99996',pa:'1101.5530',qa:'3.4255',
        ub:'220.4873',ib:'5.0135',jb:'-0.0802',cos_b:'0.99999',pb:'1105.3328',qb:'-1.5319',
        uc:'220.5242',ic:'5.0090',jc:'-0.0948',cos_c:'0.99998',pc:'1104.5799',qc:'-1.8511'
      }}})
      return json({id:'test',status:'COMPLETED',result:{readback:{groups:[],freq:50,error1:'-0.1225',
        device_model:'DF6373',hardware_version:'Demo',software_version:'Demo',battery_capacity:'80%'}}})
    }
    errors.push(path)
    return route.abort()
  })
  await page.addInitScript(()=>{HTMLCanvasElement.prototype.requestPointerLock=undefined})
  await page.route('**/app.js',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,body:(await response.text()).replace('function home(){','window.test={camera,world}; function home(){')})
  })
  await page.goto('http://127.0.0.1:4176/')
  await page.click('#enter:enabled',{timeout:30000})
  await page.evaluate(()=>{
    test.camera.lookAt(test.world.scene.getObjectByName('product lightbox 1').position)
  })
  await page.waitForSelector('#target:visible')
  await page.mouse.click(720,450)
  await page.click('#task-pulse')
  await page.fill('#circles','32')
  await page.click('#saveParams')
  await page.locator('#notice').filter({hasText:'已保存在本机'}).waitFor()
  await page.click('#close')
  await page.waitForSelector('#target:visible')
  await page.mouse.click(720,450)
  await page.click('#task-pulse')
  assert.equal(await page.inputValue('#circles'),'32')
  await page.screenshot({path:'reports/control-saved-simulation.png'})
  await page.getByRole('button',{name:'数据详情',exact:true}).click()
  const frame=page.frameLocator('#controlDesk iframe')
  const button=text=>frame.getByRole('button',{name:text,exact:true})
  const login=async name=>{
    await frame.getByLabel('用户名').fill(name)
    await frame.getByLabel('密码').fill('fake-test-password')
    await button('登录并查看功能').click()
    await frame.locator('.gdw-tabs').waitFor()
    assert.equal(await frame.locator('.gdw-tabs .el-tabs__item').count(),7)
  }
  const sourceCell=page.locator('#sourceReadings tr:last-child td:nth-child(4)')
  const previous=await sourceCell.innerText()
  await page.waitForFunction(value=>document.querySelector('#sourceReadings tr:last-child td:nth-child(4)').textContent!==value,previous)
  assert.equal(await page.locator('#sourceTotal').innerText(),'总有功 3309.40 W')
  await page.click('#showMeter')
  await page.waitForSelector('#readings tr')
  assert.equal(await page.locator('#meterError').innerText(),'-0.1400')
  await page.click('#showMeter')
  sourceStalled=true
  await page.getByText('实时 · 短帧未校验').waitFor()
  await page.waitForSelector('#sourceStatus[data-state=stale]')
  assert.equal(await sourceCell.innerText(),'—')
  sourceStalled=false
  await page.waitForSelector('#sourceStatus[data-state=online]')
  await page.click('#operate')
  await frame.locator('.features').waitFor({timeout:25000})
  assert.equal(await frame.locator('.features button').count(),7)
  const equalWidth=async selector=>assert.ok(await frame.locator(selector).evaluateAll(items=>{
    const widths=items.map(item=>item.getBoundingClientRect().width)
    return widths.length===7&&Math.max(...widths)-Math.min(...widths)<1
  }),selector+' equal widths')
  await equalWidth('.features button')
  assert.ok(await frame.locator('.features button').evaluateAll(items=>items[6].dataset.task==='info'&&items[6].offsetLeft===items[0].offsetLeft))
  await page.screenshot({path:'reports/control-entry-test.png'})
  await page.locator('#benchHost #sLight').filter({hasText:'现场实测'}).waitFor()
  await page.locator('.sourceGrid').filter({hasText:'000.25'}).waitFor()
  await page.click('#benchHost #back')
  await frame.locator('[data-task=info][aria-pressed=true]').waitFor()
  await page.click('#benchHost #ok')
  await login('observer')
  assert.equal(await button('申请控制权').count(),0)
  assert.ok(await button('读取设备信息').isDisabled())
  assert.equal(await frame.locator('#tab-inspect').count(),0)
  assert.equal(await page.locator('#remote-inspect,#live').count(),0)
  await page.click('#sourceKey')
  await frame.locator('#pane-source').waitFor()
  assert.ok(await button('升源').isDisabled())
  assert.ok(await frame.getByLabel('A 相电压').isDisabled())
  await button('退出登录').click()
  lease={lab_id:'LAB-001',session_id:'previous',operator_id:'demo',expires_at:Date.now()/1000+60}
  await page.click('#digit-2')
  await frame.locator('header strong').filter({hasText:'接线检查'}).waitFor()
  await login('operator')
  await frame.getByText('其他会话正在操作').waitFor()
  assert.equal(await frame.locator('#tab-line').getAttribute('aria-selected'),'true')
  assert.ok(await button('申请控制权').isDisabled())
  await button('退出登录').click()
  assert.equal(releases,0)
  lease=null
  await page.click('#sourceKey')
  await frame.getByLabel('用户名').fill('admin')
  await frame.getByLabel('密码').fill('fake-test-password')
  await button('登录并查看功能').click()
  await button('接入接口 2').click()
  await button('保存实机配置').click()
  await frame.getByText(/配置已保存/).waitFor()
  assert.equal(bindings[0].driver,'three_phase_source')
  assert.equal(bindings[0].connection.host,'192.168.1.201')
  assert.equal(bindings[0].connection.port,4196)
  assert.equal(sourceCommands.length,0)
  await button('退出登录').click()
  await frame.locator('.features button').filter({hasText:'设备信息'}).click()
  await login('operator')
  await page.click('#sourceKey')
  await frame.locator('#pane-source').waitFor()
  assert.ok(await button('申请控制权').isEnabled())
  conflict=true
  await button('申请控制权').click()
  await frame.getByText(/未能取得控制权/).waitFor()
  assert.equal(commands.length,0)
  conflict=false
  leaseDelay=Date.now()+800
  await button('申请控制权').click()
  await button('释放控制权').waitFor()
  await frame.getByText(/已获实验室控制权/).waitFor()
  assert.ok(await button('升源').isDisabled())
  assert.ok(await button('下发参数').isDisabled())
  assert.equal(sourceCommands.length,0)
  await page.screenshot({path:'reports/control-lease-test.png'})
  const tab=async id=>{
    await page.click('#menuKey')
    await frame.locator('.features [data-task='+id+']').click()
    await frame.locator('#tab-'+id+'[aria-selected=true]').waitFor({state:'attached'})
  }
  const run=async text=>{
    const n=commands.length
    await button(text).click()
    if(text.includes('一键同步'))await button('确认校时').click()
    for(let i=0;i<40&&commands.length===n;i++)await page.waitForTimeout(100)
    assert.equal(commands.length,n+1,text)
  }
  await tab('info')
  assert.ok(await button('读取设备信息').isEnabled())
  await page.click('#sourceKey')
  const src=frame.locator('#pane-source')
  await src.getByText(/接口 2 当前仅供/).waitFor()
  assert.ok(await button('降源').isDisabled())
  mockSource=false
  await src.getByText('220.44').waitFor()
  const voltage=src.getByLabel('A 相电压')
  await voltage.fill('301')
  await src.getByText(/各相电压范围/).waitFor()
  assert.ok(await button('下发参数').isDisabled())
  await voltage.fill('120')
  await src.getByLabel('A 相电流').fill('1.5')
  await button('A 相同步至 B、C').click()
  await src.getByLabel('C 相电流').fill('1.2')
  await src.getByLabel('功率因数').fill('0.8')
  await button('保存参数').click()
  assert.ok(await button('升源').isDisabled())
  await button('下发参数').click()
  await button('取消').click()
  assert.equal(sourceCommands.length,0)
  await button('下发参数').click()
  await button('确认下发参数').click()
  await src.getByText(/下发参数已应答/).waitFor()
  await frame.locator('.el-overlay-message-box').last().waitFor({state:'hidden'})
  assert.deepEqual(sourceCommands[0].parameters,{voltage:[120,120,120],current:[1.5,1.5,1.2],frequency:50,power_factor:0.8,load_mode:'inductive'})
  await page.screenshot({path:'reports/control-source-test.png'})
  short=true
  await src.getByText(/等待完整实测/).waitFor()
  assert.ok(await button('升源').isDisabled())
  short=false
  await src.getByText('220.44').waitFor()
  assert.ok(await button('升源').isDisabled())
  await button('下发参数').click()
  await button('确认下发参数').click()
  await button('升源').click()
  await button('确认升源').click()
  await src.getByText(/升源已应答/).waitFor()
  assert.ok(await button('升源').isDisabled())
  await frame.locator('.source-guard').filter({hasText:/源有输出.*保护倒计时/}).waitFor()
  const held=lease.session_id
  await button('前往脉冲误差').click()
  await frame.locator('#pane-pulse').waitFor()
  await frame.locator('.source-guard').filter({hasText:/源有输出/}).waitFor()
  assert.equal(lease.session_id,held)
  assert.equal(sourceCommands.at(-1).action,'source_start')
  await page.click('#sourceKey')
  await src.waitFor()
  await button('暂停电流').click()
  await src.getByText(/暂停电流已应答/).waitFor()
  short=true
  await src.getByText(/等待完整实测/).waitFor()
  assert.ok(await button('下发参数').isDisabled())
  await button('降源').click()
  await src.getByText(/降源已应答/).waitFor()
  short=false
  await button('读取输出').click()
  await src.getByText(/读取输出已应答/).waitFor()
  assert.deepEqual(sourceCommands.map(c=>c.action),['source_set_parameters',...sourceActions])
  const canvas=await page.locator('#benchHost #feed canvas').elementHandle()
  const beforeMenu={videoFrames,sourceSample,releases}
  await page.click('#benchHost #ok')
  await frame.locator('.features [data-task=info]').waitFor()
  await button('释放控制权').waitFor()
  const live=page.locator('#benchHost .cameraLive')
  const lamp=page.locator('#benchHost #sLight')
  await page.waitForResponse(r=>r.url().includes('/api/lab/readings')&&r.ok())
  assert.ok(videoFrames>beforeMenu.videoFrames&&sourceSample>beforeMenu.sourceSample)
  assert.ok(await canvas.evaluate(c=>c.isConnected&&!c.hidden&&c.width>0))
  assert.equal(releases,beforeMenu.releases)
  assert.equal(sourceCommands.length,6)
  dropVideo=dropReading=true
  await live.filter({hasText:'画面延迟'}).waitFor()
  await lamp.filter({hasText:'重连中'}).waitFor()
  assert.ok(await canvas.evaluate(c=>!c.hidden&&c.width>0))
  assert.match(await page.locator('#benchHost #sourceBody').innerText(),/220\.44/)
  dropVideo=dropReading=false
  await live.filter({hasText:'实时'}).waitFor()
  await lamp.filter({hasText:'现场实测'}).waitFor()
  dropVideo=dropReading=true
  await page.locator('#benchHost #feed p').filter({hasText:'实时画面暂不可用'}).waitFor()
  await page.locator('#benchHost #sourceBody').filter({hasText:'暂无有效采样'}).waitFor()
  assert.ok(await canvas.evaluate(c=>c.hidden&&c.width===0))
  dropVideo=dropReading=false
  await live.filter({hasText:'实时'}).waitFor()
  await lamp.filter({hasText:'现场实测'}).waitFor()
  console.log('PASS: menu continuity, delayed preview and sample, expiry and recovery')
  await tab('info')
  await button('读取设备信息').click()
  await frame.getByText('设备信息、设备状态和故障自检已读取').waitFor()
  assert.deepEqual(commands,actions.slice(0,3))
  const info=frame.locator('#pane-info')
  await info.getByText('123456').waitFor()
  await info.getByText('82 %').waitFor()
  await info.getByText('自检通过').waitFor()
  assert.ok(await info.getByText('自检通过').evaluate(el=>el.getBoundingClientRect().bottom<=el.ownerDocument.defaultView.innerHeight))
  await page.screenshot({path:'reports/control-device-test.png'})
  await tab('pulse')
  const taskField=frame.locator('#pane-pulse .gdw-form-grid input').first()
  const expectTask=async value=>{
    for(let i=0;i<25&&await taskField.inputValue()!==value;i++)await page.waitForTimeout(80)
    assert.equal(await taskField.inputValue(),value)
  }
  await taskField.click()
  await page.click('#digit-1')
  await page.click('#digit-0')
  await expectTask('21')
  await page.click('#digit-13')
  await page.click('#digit-0')
  await expectTask('1')
  const sharedMeter=frame.locator('.shared-sync-bar input').nth(1)
  await sharedMeter.fill('000012446340')
  await button('同步到全部模块').click()
  await button('保存参数').click()
  await frame.getByText('参数已保存在本机浏览器，未向设备下发').waitFor()
  await taskField.fill('34')
  await frame.locator('.el-message').last().waitFor({state:'hidden'})
  assert.equal(commands.length,3)
  await page.screenshot({path:'reports/control-keypad-test.png'})
  await run('下发参数 (23 04)')
  await run('读取校验结果 (23 05)')
  const pulse=frame.locator('#pane-pulse')
  await pulse.getByText('400.0000%').waitFor()
  await page.click('[data-page=error]')
  await frame.locator('.el-message').last().waitFor({state:'hidden'})
  assert.equal(await pulse.locator('details').evaluate(el=>el.open),false)
  assert.equal(await frame.locator('html').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(10, 22, 33)')
  assert.equal(await pulse.locator('.pulse-lcd tbody tr').count(),3)
  assert.equal(await pulse.locator('.vectors svg g').count(),6)
  await pulse.getByText('常数 6400').waitFor()
  assert.ok(await pulse.locator('.pulse-lcd tbody tr').last().evaluate(el=>el.getBoundingClientRect().bottom<=el.ownerDocument.defaultView.innerHeight))
  await page.screenshot({path:'reports/control-pulse-test.png'})
  await page.click('[data-page=history]')
  await frame.locator('.read-history').getByText('400.0000%').waitFor()
  await page.click('#paramKey')
  await pulse.locator('input').first().waitFor()
  await page.click('[data-page=error]')
  await tab('line')
  await run('执行接线检查 (23 97)')
  await tab('walk')
  const checkAttendance=async(test)=>{
    const prior=confirmed,n=sourceCommands.length
    attendance={test,idle_until:Math.floor(Date.now()/1000)+25}
    await button('确认值守').waitFor()
    await button('确认值守').click()
    await button('取消').click()
    assert.equal(confirmed,prior)
    await button('确认值守').click()
    await button('我在值守，继续试验').click()
    await frame.locator('.attend').waitFor({state:'hidden'})
    assert.equal(confirmed,prior+1)
    assert.equal(sourceCommands.length,n)
  }
  await run('下发走字参数 (23 95)')
  await checkAttendance('walk')
  await run('读取走字结果 (23 96)')
  await tab('day')
  await run('下发日计时参数 (23 98)')
  await checkAttendance('day')
  await run('读取日计时结果 (23 99)')
  await tab('time')
  await run('一键同步当前电脑时间')
  await tab('realtime')
  await frame.locator('.el-message').last().waitFor({state:'hidden'})
  await frame.locator('input').first().evaluate(el=>el.ownerDocument.defaultView.scrollTo(0,0))
  await page.screenshot({path:'reports/control-realtime-test.png'})
  await run('下发参数 (FF 01)')
  await run('读取一次 (FF 02)')
  await frame.locator('#pane-realtime .pulse-lcd').getByText('-0.1225%').waitFor()
  assert.deepEqual(commands,actions)
  await tab('info')
  failStatus=true
  await button('读取设备信息').click()
  await info.getByText(/设备状态读取失败.*测试超时/).waitFor()
  assert.equal(await info.getByText('82 %').count(),0)
  await info.getByText('自检通过').waitFor()
  assert.deepEqual(commands.slice(-3),actions.slice(0,3))
  failStatus=false
  await tab('realtime')
  await frame.getByText('-0.1225%').waitFor()
  await button('开启实时轮询 (2s)').click()
  await button('停止实时轮询').waitFor()
  await frame.locator('[data-screen=result] #pane-realtime .stop-live').waitFor()
  await page.screenshot({path:'reports/control-live-test.png'})
  await button('停止轮询').click()
  await button('开启实时轮询 (2s)').click()
  await button('停止实时轮询').waitFor()
  await tab('info')
  await tab('realtime')
  readFailure=true
  await button('开启实时轮询 (2s)').click()
  await frame.getByText('测试读数未确认').waitFor()
  await button('开启实时轮询 (2s)').waitFor()
  readFailure=false
  await button('开启实时轮询 (2s)').click()
  await button('停止实时轮询').waitFor()
  online=false
  await frame.getByText('设备离线',{exact:true}).waitFor()
  await page.waitForTimeout(400)
  const count=commands.length
  assert.ok(await button('开启实时轮询 (2s)').isDisabled())
  await page.waitForTimeout(2200)
  assert.equal(commands.length,count)
  online=true
  await button('释放控制权').click()
  await button('申请控制权').click()
  await button('释放控制权').waitFor()
  for(let i=0;i<48&&!renews;i++)await page.waitForTimeout(500)
  assert.ok(renews>0,'the active lease is renewed')
  await page.setViewportSize({width:390,height:844})
  await frame.locator('.console header').scrollIntoViewIfNeeded()
  await page.screenshot({path:'.cache/control-mobile.png'})
  assert.ok(await frame.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await page.locator('#operate').click()
  await page.waitForSelector('#controlDesk iframe',{state:'detached'})
  await page.waitForTimeout(350)
  assert.equal(releases,2)
  await page.setViewportSize({width:1440,height:900})
  await page.click('#operate')
  await frame.locator('.features [data-task=pulse]').click()
  await login('observer')
  assert.equal(await sharedMeter.inputValue(),'211700485598')
  await expectTask('1')
  await button('退出登录').click()
  await frame.locator('.features [data-task=pulse]').click()
  await login('operator')
  await expectTask('34')
  assert.equal(await sharedMeter.inputValue(),'000012446340')
  assert.equal(await frame.locator('#pane-realtime .gdw-form-grid input').nth(1).inputValue(),'000012446340')
  assert.equal(await frame.locator('#pane-pulse .pulse-lcd').getByText('400.0000%').count(),0)
  assert.equal(commands.length,count)
  assert.ok(await button('下发参数 (23 04)').isDisabled())
  const stored=await sharedMeter.evaluate(el=>{
    const storage=el.ownerDocument.defaultView.localStorage
    return Object.keys(storage).filter(k=>k.startsWith('showroom:gdw12335:')).map(k=>storage.getItem(k))
  })
  assert.equal(stored.length,1)
  assert.doesNotMatch(stored[0],/fake-test-password|fake-lease|test-only|syncTimeValue|error1|pulseResult/)
  await page.click('#sourceKey')
  await src.waitFor()
  assert.equal(await voltage.inputValue(),'120')
  assert.ok(await button('升源').isDisabled())
  assert.equal(sourceCommands.length,6)
  await button('申请控制权').click()
  await button('释放控制权').waitFor()
  await page.click('#close')
  await page.waitForSelector('#controlDesk iframe',{state:'detached'})
  await page.waitForTimeout(400)
  assert.equal(releases,3)
  assert.deepEqual(errors,[])
  console.log('PASS: simulation remount, remote settings, account isolation, login, roles, lease conflict, 7 tabs, 13 commands, grouped reads and partial failure, polling stop, mobile, lease releases', {renews})
}catch(e){
  await browser.contexts()[0]?.pages()[0]?.screenshot({path:'.cache/control-debug.png'})
  throw e
}finally{await browser.close()}
