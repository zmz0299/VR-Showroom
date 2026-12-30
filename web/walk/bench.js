import {previewCamera} from './camera.js'

export function mountBench(root=document,device,createInstrument){
const $=id=>root.getElementById(id)
const all=selector=>[...root.querySelectorAll(selector)]
const put=(id,value)=>$(id).textContent=value
const press=(el,on)=>el.setAttribute('aria-pressed',String(on))
const number=id=>Number($(id).value)
const fmt=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—'
const signed=x=>Number.isFinite(x)?(x>0?'+':'')+fmt(x,4)+'%':'—'
const colors=['#ffe074','#6bf1bd','#ff8987']
const pages={error:'误差校验',vector:'三相相量',wave:'交流波形',history:'校验记录'}
const presets={normal:[220,5,50,1],low:[220,1,50,1],lag:[220,5,50,.5]}
const params=['volts','amps','hz','pf']
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const time=()=>clock.format(new Date())
let remote=false,output=true,page='error',plot=false,dirty=false,model,trial,result,history=[]
let sample,fetching,pollTimer,expiry,camStop,frame
let sourceStatus='waiting',misses=0
const sourceLabels={waiting:'等待读数',stale:'采样已过期',offline:'标准源离线',disconnected:'网关离线',
  fault:'标准源异常',invalid:'读数无效',unconfigured:'标准源未配置',ambiguous:'待指定标准源',unavailable:'数据重连中'}
let paused=false,clockOffset=0
let instrument
const feature=()=>$('feature').value
const stage=root.querySelector('.stage')
const keyboardToggle=$('keyboardToggle')
const keyboardClose=$('keyboardClose')
let keyboardOpen=false
function setKeyboard(open){
  keyboardOpen=Boolean(open&&remote)
  stage?.classList.toggle('keyboard-open',keyboardOpen)
  keyboardToggle.hidden=!remote||keyboardOpen
  keyboardToggle.setAttribute('aria-expanded',String(keyboardOpen))
  $('feed').classList.toggle('keyboard-active',keyboardOpen)
}
keyboardToggle.onclick=event=>{event.stopPropagation();setKeyboard(true)}
keyboardClose.onclick=event=>{event.stopPropagation();setKeyboard(false)}
root.querySelector('#feed').addEventListener('click',event=>{
  if(!remote||keyboardOpen||event.target.closest('button'))return
  setKeyboard(true)
})
const keyboardEscape=event=>{if(event.key==='Escape'&&keyboardOpen)setKeyboard(false)}
document.addEventListener('keydown',keyboardEscape)
const featureName=()=>$('feature').selectedOptions[0].text
const actions={pulse:'开始校验',walk:'开始走字',line:'检查接线',day:'计算日误差',realtime:'连续采样',time:'设置时钟',info:'读取设备信息'}

function notice(text,warn=false){
  put('notice',text)
  $('notice').classList.toggle('warn',warn)
}
// Persist only editable settings. Never restore a running test, readings or navigation.
const settingsKey='showroom:pec-h3a:simulation:v1'
const fields=all('#sourceForm input,#sourceForm select,#meterForm input,#meterForm select').filter(el=>el.id!=='feature')
const savedValues={}
function restoreParams(){
  try{
    const data=JSON.parse(localStorage.getItem(settingsKey))
    if(!data)return
    for(const el of fields){
      const value=data[el.id]
      if(typeof value!=='string'||!value)continue
      const initial=el.value
      el.value=value
      if(!el.value||!el.validity.valid)el.value=initial
      else savedValues[el.id]=el.value
    }
  }catch{ /* Unavailable storage or a damaged entry leaves the form usable. */ }
}
function persistParams(){
  for(const el of fields){
    if(!el.disabled&&el.value&&el.validity.valid)savedValues[el.id]=el.value
  }
  try{
    localStorage.setItem(settingsKey,JSON.stringify(savedValues))
    $('saveParams').textContent='保存参数'
    return true
  }catch{
    $('saveParams').textContent='保存失败'
    notice('浏览器无法保存参数，请检查网站存储权限或可用空间。',true)
    return false
  }
}
$('saveParams').onclick=()=>{
  if(remote||trial)return
  if(!$('sourceForm').checkValidity()||!$('meterForm').checkValidity()){
    notice('参数未保存，请检查标准源和校验仪的输入范围。',true)
    return
  }
  if(persistParams())notice(dirty?'已保存，下次进入会恢复。当前虚拟源仍需点击应用。':'参数已保存在本机浏览器，下次进入自动恢复。')
}
function camera(){
  if(camStop||paused)return
  const video=$('feed').querySelector('video')
  if(video){
    video.play().catch(()=>{video.controls=true})
    camStop=()=>video.pause()
  }else if(device&&!device.camera){
    const poster=new Image()
    poster.src=device.images[0].src
    poster.alt=device.name
    $('feed').replaceChildren(poster)
    put('stamp','产品展板 · 摄像头未开放')
    root.querySelector('.focus').hidden=true
  }else{
    const config=device?.camera??{id:'cam_main',label:'实验室'}
    camStop=previewCamera({...config,fps:15},$('feed'),$('stamp'))
  }
}
for(const b of all('[data-view]'))b.onclick=()=>{
  $('feed').dataset.view=b.dataset.view
  for(const el of all('[data-view]'))if(el.tagName==='BUTTON')press(el,b===el)
}

function table(rows){
  const cols=['电压 V','电流 A','有功 W']
  return '<table><thead><tr><th>相</th>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map((r,i)=>'<tr><td>'+'ABC'[i]+'</td>'+cols.map((_,j)=>'<td>'+fmt(r[j],j===1?4:2)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
function sourceTable(data){
  const fixed=(x,d,width)=>Number.isFinite(x)?Math.abs(x).toFixed(d).padStart(width,'0'):'—'
  const rows=data.phases.map(([u,i,p,q],j)=>{
    const angle=remote?data.angles?.[j]:output&&u&&i?(360+model.phi*180/Math.PI)%360:null
    return '<tr><th>'+'ABC'[j]+'</th><td>'+fixed(u,2,6)+'</td><td>'+fixed(i,4,8)+'</td><td>'+
      (p<0?'−':'+')+fixed(p,2,8)+'</td><td>'+fixed(angle,2,6)+'</td></tr>'
  }).join('')
  const aux=remote?['Qa '+fmt(data.phases[0][3]),'Qb '+fmt(data.phases[1][3]),'Qc '+fmt(data.phases[2][3])+' var']:
    ['Un='+fmt(model.volts)+'V','Ib='+fmt(model.amps)+'A','PF='+fmt(model.pf,2)+(model.load===1?'L':'C')]
  return '<table class="sourceGrid"><thead><tr><th></th><th>U (V)</th><th>I (A)</th><th>P (W)</th><th>θ (°)</th></tr></thead><tbody>'+rows+
    '</tbody></table><div class="errorStrip"><span>E1: ---.---%</span><span>E2: ---.---%</span></div>'+
    '<div class="sourceAux">'+aux.map(x=>'<span>'+x+'</span>').join('')+'</div>'
}
function bars(rows){
  const max=Math.max(1,...rows.map(row=>Math.abs(row[2])))
  return rows.map((row,i)=>'<div class="chartRow"><span>'+'ABC'[i]+'</span><b><i style="background:'+colors[i]+';width:'+100*Math.abs(row[2])/max+'%"></i></b><strong>'+fmt(row[2])+' W</strong></div>').join('')
}
function polar(angle,length){
  return [Math.cos(angle)*length,-Math.sin(angle)*length]
}
function phasor(large,labels=false){
  const rad=Math.PI/180
  let svg='<svg viewBox="-110 -104 220 208" role="img" aria-label="正相序电压和电流相量图" class="'+(large?'widePlot':'')+'">'
  for(const r of [40,82])svg+='<circle r="'+r+'" fill="none" stroke="#385566" stroke-width="1.5"/>'
  svg+='<path d="M-92 0H92M0-92V92" stroke="#385566"/>'
  colors.forEach((color,i)=>{
    const a=(90-i*120)*rad
    const [tx,ty]=polar(a,94)
    svg+='<text x="'+tx+'" y="'+(ty+5)+'" text-anchor="middle" font-size="17" fill="'+color+'">'+(labels?'U'+'abc'[i]:'ABC'[i])+'</text>'
    for(const current of [false,true]){
      if(!output||!(current?model.amps:model.volts))continue
      const [x,y]=polar(a-(current?model.phi:0),current?56:81)
      if(labels&&current)svg+='<text x="'+(x+9)+'" y="'+(y+12)+'" font-size="15" fill="'+color+'">I'+'abc'[i]+'</text>'
      svg+='<path d="M0 0L'+x+' '+y+'" fill="none" stroke="'+color+'" stroke-width="'+(large?2:3)+'" '+(current?'stroke-dasharray="6 4"':'')+'/><circle cx="'+x+'" cy="'+y+'" r="'+(current?5:3)+'" fill="'+color+'"/>'
    }
  })
  return svg+'</svg>'
}
function wave(){
  let svg='<svg viewBox="0 0 320 190" class="widePlot" role="img" aria-label="三相电压正弦波">'
  for(let i=0;i<=8;i++)svg+='<path d="M'+i*40+' 0v190 M0 '+i*23.75+'h320" stroke="#203e50"/>'
  colors.forEach((c,i)=>{
    const curve=Array.from({length:321},(_,x)=>x+','+fmt(95-(output?model.volts:0)*.28*Math.sin(2*Math.PI*(model.hz*x*.04/320-i/3)),1))
    svg+='<polyline points="'+curve.join(' ')+'" fill="none" stroke="'+c+'" stroke-width="2"/>'
  })
  return svg+'</svg>'
}
function mini(pairs){
  return '<div class="mini">'+pairs.map(([name,value])=>'<div><span>'+name+'</span><strong>'+value+'</strong></div>').join('')+'</div>'
}
function pulseDisplay(){
  const values=trial?.values||result?.values||[]
  const avg=values.length?values.reduce((sum,x)=>sum+x,0)/values.length:null
  const phi=model.phi*180/Math.PI
  const q=model.phases[0][3]*3
  const phases=model.phases.map(([u,i,p,reactive],j)=>
    '<tr><th>'+'ABC'[j]+'</th><td>'+fmt(u,3)+'</td><td>'+fmt(i,5)+'</td><td>'+(u&&i?fmt(phi,4):'—')+
    '</td><td>'+fmt(p)+'</td><td>'+fmt(reactive,4)+'</td></tr>').join('')
  return '<div class="pulseTop"><div class="pulseErrors"><div class="errMain"><span>Err (%) · '+values.length+' 组</span><strong>'+
    signed(values.at(-1))+'</strong><div class="errList">'+values.slice(-4).map(v=>'<b>'+fmt(v,4)+'</b>').join('')+
    '</div></div><div class="errMean">平均值<b>'+fmt(avg,4)+'</b><span>修约值</span><b>'+fmt(avg,2)+'</b></div></div>'+
    '<div class="pulseVector">'+phasor(false,true)+'</div></div>'+
    '<table class="pulseGrid"><thead><tr><th></th><th>U (V)</th><th>I (A)</th><th>Φ (°)</th><th>P (W)</th><th>Q (var)</th></tr></thead><tbody>'+
    phases+'</tbody></table><div class="pulseSum"><b>cosφ '+fmt(model.pf,3)+'</b><b>F '+fmt(model.hz,3)+' Hz</b><b>ΣP '+fmt(model.totalActive)+' W</b><b>ΣQ '+fmt(q)+' var</b></div>'
}
function drawSource(){
  const data=remote?sample:model
  const delayed=remote&&!!sample&&misses>0
  const label=sample?(sample.complete?'现场实测':'短帧未校验'):sourceLabels[sourceStatus]||sourceLabels.invalid
  put('sLight',remote?(delayed?'上次采样 · 重连中':label):output?'模拟输出':'模拟待机')
  $('sLight').toggleAttribute('data-delayed',delayed)
  $('sLight').classList.toggle('off',remote?!sample:!output)
  put('sPage',delayed?(sample.complete?'上次采样':'短帧未校验'):plot?'分相有功':remote?'实测   Uabc   Iabc':'3P4W 有功   正   Uabc   Iabc   '+(output?'输出':'待机'))
  put('sTime',remote?(sample?clock.format(sample.sampledAt*1000):'—'):fmt(model.hz)+' Hz')
  $('sourceBody').innerHTML=data?(plot?bars(data.phases):sourceTable(data)):'<div class="empty">暂无有效采样</div>'
  put('power',data?fmt(data.totalActive)+' W':'—')
  $('powerKey').hidden=remote
  put('powerKey',output?'待机':'输出')
  $('powerKey').disabled=remote
  press($('sTable'),!plot)
  press($('sPlot'),plot)
}
function drawMeter(){
  if(remote){
    instrument.render({remote,page,running:false})
    return
  }
  const view=$('display')
  const pulseView=feature()==='pulse'&&(page==='error'||page==='settings')
  root.querySelector('.monitor').classList.toggle('pulseView',pulseView)
  put('pageName',page==='error'?featureName():pages[page])
  put('dataTag','H3A · 模拟')
  for(const b of all('[data-page]'))press(b,b.dataset.page===page)
  if(pulseView){
    put('pageName',trial?'脉冲误差采样中':result?'脉冲误差任务运行完成':'脉冲误差 · 单表 / 光电脉冲 / 有功')
    view.innerHTML=pulseDisplay()
  }else if(page==='history'){
    const rows=history
    view.innerHTML=rows.length?'<table><thead><tr><th>时间</th><th>项目</th><th>结果</th></tr></thead><tbody>'+
      rows.slice(0,6).map(r=>'<tr><td>'+r.time.slice(-8)+'</td><td>'+r.name+'</td><td>'+r.value+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">尚无校验记录</div>'
  }else if(page==='vector'){
    view.innerHTML=phasor(true)+mini([['实线','电压'],['虚线','电流'],['相位差',fmt(model.phi*180/Math.PI,1)+'°']])
  }else if(page==='wave'){
    view.innerHTML=wave()+mini([['电压有效值',fmt(output?model.volts:0,1)+' V'],['频率',fmt(model.hz)+' Hz'],['时基','5 ms/格']])
  }else if(result?.pairs){
    view.innerHTML='<div class="reading"><div><span>'+result.title+'</span><strong>'+result.value+'</strong></div></div>'+
      '<div class="report">'+result.pairs.map(([label,v])=>'<div><span>'+label+'</span><b>'+v+'</b></div>').join('')+'</div>'
  }else if(!['pulse','realtime'].includes(feature())){
    view.innerHTML='<div class="reading"><div><span>模拟任务</span><strong>'+actions[feature()]+'</strong></div></div>'+table(model.phases)
  }else{
    view.innerHTML='<div class="reading"><div><span>主表误差</span><strong>'+signed(result?.error)+'</strong></div>'+
      phasor(false)+'</div>'+table(model.phases)+
      mini([['频率',fmt(model.hz)+' Hz'],['功率因数',fmt(model.pf,3)],['总有功',fmt(model.totalActive)+' W']])
  }
  put('ok',trial?'停止采样':actions[feature()])
  put('start',trial?'停止模拟采样':feature()==='pulse'?'开始模拟校验':actions[feature()]+' · 模拟')
  $('progress').style.width=result?'100%':'0%'
  put('signalText',trial?'模拟采样中':result?'完成 · '+result.time:output?'等待操作':'虚拟源待机')
  put('progressText',trial?.count?'第 '+trial.count+' 次 · '+result.time:result?.circles?result.circles+' 圈':'')
  instrument?.render({remote,page,running:!!trial})
}
function navigate(key){page=key;drawMeter()}
for(const b of all('[data-page]'))b.onclick=()=>navigate(b.dataset.page)
function move(dir){
  const keys=Object.keys(pages)
  navigate(keys[(keys.indexOf(page)+dir+keys.length)%keys.length])
}
$('back').onclick=()=>move(-1)
$('next').onclick=()=>move(1)
$('sTable').onclick=()=>{plot=false;drawSource()}
$('sPlot').onclick=()=>{plot=true;drawSource()}

function seconds(){
  if(feature()==='walk')return number('energy')*3600000/model.totalActive
  return number('groups')*number('circles')*3600000/(model.totalActive*number('constant'))
}
function estimate(){
  const s=seconds()
  put('duration',s>0&&isFinite(s)?(s<.01?'< 0.01':fmt(s))+' 秒':'—')
}
function syncInputs(){
  $('saveParams').disabled=!!trial
  for(const group of all('[data-for]')){
    const keys=group.dataset.for.split(' ')
    group.hidden=!keys.includes(feature())
  }
  for(const el of all('#sourceForm input,#sourceForm button,#sourceForm select,#meterForm input,#meterForm select'))el.disabled=!!trial||!!el.closest('[hidden][data-for]')
}
function stopTrial(){
  cancelAnimationFrame(frame)
  clearInterval(trial?.timer)
  trial=null
  syncInputs()
}
function calculate(){
  const {volts,amps,pf,load}=model
  model.phi=Math.acos(pf)*load
  const va=output?volts*amps:0
  model.phases=Array.from({length:3},()=>[output?volts:0,output?amps:0,va*pf,va*Math.sin(model.phi)])
  model.totalActive=3*va*pf
  result=null
  drawSource();drawMeter();estimate()
}
function apply(saveParams=true){
  if(remote||trial||!$('sourceForm').reportValidity())return
  model=Object.fromEntries(params.map(id=>[id,number(id)]))
  model.load=number('load')
  output=true
  dirty=false
  for(const b of all('[data-preset]'))press(b,model.load===1&&presets[b.dataset.preset].every((v,i)=>v===model[params[i]]))
  calculate()
  instrument?.closeSource()
  notice('虚拟源已更新，H3A 同步显示三相读数。')
  if(saveParams)persistParams()
}
$('sourceForm').onsubmit=e=>{e.preventDefault();apply()}
$('sourceForm').oninput=()=>{
  dirty=true
  for(const b of all('[data-preset]'))press(b,false)
  notice('参数有改动，请先应用到虚拟源。',true)
  persistParams()
}
for(const b of all('[data-preset]'))b.onclick=()=>{
  params.forEach((id,i)=>$(id).value=presets[b.dataset.preset][i])
  $('load').value='1'
  apply()
}
$('powerKey').onclick=()=>{
  stopTrial()
  output=!output
  calculate()
  notice(output?'已恢复虚拟输出。':'已停止模拟输出。')
}
$('meterForm').oninput=event=>{
  result=null;syncInputs();navigate(instrument?'settings':'error');estimate()
  notice('模拟参数已更新，按仪器中央键或下方按钮执行。')
  if(event.target.id!=='feature')persistParams()
}
function save(reading){
  result={name:featureName(),time:time(),...reading}
  history=[result,...history].slice(0,6)
}
function readVirtual(){
  const reading=(title,value,...pairs)=>({title,value,pairs})
  const deviceClock=()=>clock.format(Date.now()+clockOffset*1000)
  switch(feature()){
    case 'info':
      return reading('设备信息','PEC-H3A',
        ['接线方式','三相四线'],['校验仪时间',deviceClock()],
        ['设备状态',output?'虚拟源输出中':'虚拟源待机'],['总有功',fmt(model.totalActive)+' W'],
        ['故障自检（模拟）',model.totalActive>0?'有功可测':'无有功输入'])
    case 'line':{
      const wiring=$('wiring').value
      const p=model.totalActive/3
      return reading('模拟接线诊断',{abc:'相序正常',acb:'逆相序',reverse:'A 相反接'}[wiring],['电压相序',wiring==='acb'?'ACB':'ABC'],['A 相有功',fmt(wiring==='reverse'?-p:p)+' W'],['B / C 相各有功',fmt(p)+' W'],['合计',fmt(wiring==='reverse'?p:3*p)+' W'])
    }
    case 'walk':{
      const energy=number('energy'),measured=energy*(1+number('bias')/100)
      return reading('走字误差',signed(number('bias')),['起始示值',fmt(number('initial'),6)+' kWh'],['终止示值',fmt(number('initial')+measured,6)+' kWh'],['标准电量',fmt(energy,6)+' kWh'],['表计增量',fmt(measured,6)+' kWh'])
    }
    case 'day':{
      const deviation=(number('testHz')/number('refHz')-1)*86400
      return reading('日计时误差',fmt(deviation,4)+' s/d',['标准频率',fmt(number('refHz'),6)+' Hz'],['模拟频率',fmt(number('testHz'),6)+' Hz'],['时钟趋势',deviation===0?'同步':deviation>0?'偏快':'偏慢'])
    }
    case 'time':
      clockOffset=number('offset')
      return reading('虚拟校验仪时间',deviceClock(),['电脑时间',time()],['时差',clockOffset+' 秒'],['时区','北京时间'])
  }
}
function calibrate(){
  if(remote)return
  if(trial){stopTrial();drawMeter();notice(result?'已停止连续采样。':'已中止本次模拟采样。');return}
  if(dirty)return notice('请先将新参数应用到虚拟源。',true)
  if(!$('meterForm').reportValidity())return
  if(['pulse','walk','realtime'].includes(feature())&&model.totalActive<=0)return notice('请先设置非零有功功率并开启虚拟输出。',true)
  if(feature()==='line'&&(!output||!model.volts||!model.amps))return notice('接线检查需要电压和电流输入。',true)
  page='error'
  if(feature()==='realtime'){
    trial={count:0}
    syncInputs()
    const sampleError=()=>{
      trial.count++
      save({error:number('bias'),value:signed(number('bias'))})
      drawMeter()
    }
    page='error'
    sampleError()
    trial.timer=setInterval(sampleError,number('interval')*1000)
    notice('正在按设定偏差模拟连续采样，按停止键结束。')
    return
  }
  if(!['pulse','walk'].includes(feature())){
    save(readVirtual());navigate('error');notice('模拟完成，可按 F4 查看最近 6 条记录。')
    return
  }
  const duration=seconds()
  const span=Math.max(2.5,Math.min(6,duration))
  trial={start:performance.now(),span,circles:number('circles'),error:number('bias'),groups:number('groups'),values:[]}
  syncInputs()
  result=null
  navigate('error')
  notice('模拟采样约 '+fmt(span,1)+' 秒，按设定偏差生成结果。')
  function tick(now){
    if(!trial)return
    const ratio=Math.max(0,(now-trial.start)/(1000*trial.span))
    if(feature()==='pulse'){
      const done=Math.min(trial.groups,Math.floor(ratio*trial.groups))
      if(done!==trial.values.length){
        trial.values=Array(done).fill(trial.error)
        drawMeter()
      }
    }
    if(ratio<1){
      $('progress').style.width=ratio*100+'%'
      put('progressText',feature()==='walk'?fmt(number('energy')*ratio,5)+' kWh':'第 '+(trial.values.length+1)+' 组 · '+Math.floor(trial.circles*(ratio*trial.groups%1))+' / '+trial.circles+' 圈')
      frame=requestAnimationFrame(tick)
    }else{
      save(feature()==='walk'?readVirtual():{circles:trial.circles,values:trial.values,error:trial.error,value:signed(trial.error)})
      stopTrial()
      drawMeter()
      notice('模拟校验完成，已保存到本次记录。')
    }
  }
  frame=requestAnimationFrame(tick)
}
$('meterForm').onsubmit=e=>{e.preventDefault();calibrate()}
$('ok').onclick=calibrate
$('reset').onclick=()=>{
  stopTrial()
  $('sourceForm').reset();$('meterForm').reset()
  for(const id of Object.keys(savedValues))delete savedValues[id]
  history=[];plot=false;page=instrument?'menu':'error';clockOffset=0
  syncInputs()
  apply()
}

function clearPolling(){
  clearTimeout(pollTimer);clearTimeout(expiry)
  fetching?.abort()
  fetching=null
  sourceStatus='waiting'
  misses=0
}
function expire(){
  clearTimeout(expiry)
  if(sample){
    const remaining=sample.until-performance.now()
    if(remaining>0)expiry=setTimeout(expire,remaining+1)
    else {
      sample=null
      sourceStatus='stale'
    }
  }
  drawSource()
}
async function refresh(){
  if(!remote||paused||document.hidden||fetching)return
  clearTimeout(pollTimer)
  const request=fetching=new AbortController()
  const start=performance.now()
  const timeout=setTimeout(()=>request.abort(),5500)
  let delay=1000
  try{
    const response=await fetch('/api/lab/readings',{headers:{'X-Showroom':'readings'},cache:'no-store',mode:'same-origin',signal:request.signal})
    if(!response.ok)throw Error()
    const data=await response.json()
    if(fetching!==request)return
    misses=0
    sourceStatus=data.source?.status||'invalid'
    sample=sourceStatus==='online'?{...data.source,until:start+data.source.liveMs}:null
  }catch{
    if(fetching!==request)return
    // Only a transport failure can retain the previous reading, with its
    // original expiry. Explicit offline/fault responses clear it immediately.
    sourceStatus='unavailable'
    misses++
    delay=misses===1?500:misses===2?1000:3500
  }finally{
    clearTimeout(timeout)
    if(fetching===request){
      fetching=null
      expire()
      pollTimer=setTimeout(refresh,Math.max(150,delay-(performance.now()-start)))
    }
  }
}
function suspend(){
  clearPolling()
  sample=null
  if(remote)drawSource()
}
const lifecycle=new AbortController()
const opts={signal:lifecycle.signal}
document.addEventListener('visibilitychange',()=>document.hidden?suspend():refresh(),opts)
function unload(){
  suspend()
  camStop?.();camStop=null
  if(!$('feed').querySelector('video'))$('feed').replaceChildren()
}
window.addEventListener('pagehide',unload,opts)
window.addEventListener('pageshow',()=>{camera();refresh()},opts)
if(location.protocol==='file:')put('stamp','实验室录像')
if(createInstrument){
  instrument=createInstrument({navigate,calibrate,apply,feature})
  page='menu'
}
restoreParams()
syncInputs()
apply(false)
if(Object.keys(savedValues).length)notice('已恢复上次保存的模拟参数。')
camera()
return {
  pause(){
    paused=true
    if(trial){stopTrial();drawMeter();notice('已停止模拟采样。')}
    unload()
  },
  resume(){paused=false;camera();refresh()},
  setRemote(enabled){
    if(remote===enabled)return
    remote=enabled
    setKeyboard(false)
    root.host?.toggleAttribute('remote',remote)
    if(trial){stopTrial();result=null}
    clearPolling()
    sample=null
    plot=false
    page=remote?'error':'menu'
    $('reset').disabled=remote
    put('explain',remote?'点击左侧「升降源设置」调整三相标准源。':'虚拟操作仅用于演示，不会改变现场仪器输出。')
    drawSource()
    drawMeter()
    if(remote)refresh()
    else notice(dirty?'请先应用修改后的参数。':'已切换至虚拟操作。',dirty)
  },
  dispose(){
    lifecycle.abort()
    instrument?.dispose()
    stopTrial()
    unload()
    root.host?.removeAttribute('remote')
    setKeyboard(false)
    document.removeEventListener('keydown',keyboardEscape)
  }
}
}

if(document.getElementById('sourceForm'))mountBench()
