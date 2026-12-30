const $=id=>document.getElementById(id)
const labels={
  online:'设备在线',offline:'设备离线',fault:'设备异常',disconnected:'网关离线',
  unbound:'设备未匹配',loading:'正在连接',unavailable:'数据连接中断'
}
const sourceLabels={...labels,online:'实时',unconfigured:'实物源未配置',ambiguous:'待指定标准源',
  waiting:'等待采样',stale:'采样已过期',invalid:'读数无效'}
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hourCycle:'h23',
  hour:'2-digit',minute:'2-digit',second:'2-digit'})

function phases(table,rows,precision){
  table.replaceChildren()
  for(let i=0;i<3;i++){
    const tr=table.insertRow()
    const th=document.createElement('th')
    th.scope='row'
    th.textContent='ABC'[i]
    tr.append(th)
    precision.forEach((places,j)=>{
      tr.insertCell().textContent=rows?rows[i][j].toFixed(places):'—'
    })
  }
}

export function watchReadings(model){
  const select=$('recordTime'),status=$('labStatus'),type=$('recordType')
  const results=$('labResults'),message=$('labMessage')
  let records=[],selected,expires=0,timer,stale,sourceExpiry,request
  $('labModel').textContent=model+' 校验结果'
  select.replaceChildren()
  const key=row=>row.kind+'-'+row.time
  function showSource(source,start){
    clearTimeout(sourceExpiry)
    const badge=$('sourceStatus')
    let state=source?.status||'unavailable'
    const remaining=start+source?.liveMs-performance.now()
    if(state==='online'&&!(remaining>0))state='stale'
    const live=state==='online'
    badge.dataset.state=state
    const label=live&&!source.complete?'实时 · 短帧未校验':sourceLabels[state]||sourceLabels.invalid
    if(badge.textContent!==label)badge.textContent=label
    $('sampleTime').textContent=live?'采样 '+clock.format(source.sampledAt*1000):'采样 —'
    $('sourceTotal').textContent='总有功 '+(live?source.totalActive.toFixed(2)+' W':'—')
    phases($('sourceReadings'),live?source.phases:null,[2,4,2,2])
    if(live)sourceExpiry=setTimeout(()=>showSource({status:'stale'}),remaining+1)
  }
  function showMeter(open){
    $('meterTable').hidden=!open
    $('sourceDetails').hidden=open
    $('showMeter').setAttribute('aria-expanded',String(open))
    $('showMeter').textContent=open?'返回标准源':'查看三相'
  }
  $('showMeter').onclick=()=>showMeter($('meterTable').hidden)
  showMeter(false)
  function showStatus(state){
    status.dataset.state=state
    status.textContent=labels[state]
    results.hidden=!records.length
    if(!records.length)showMeter(false)
    message.hidden=!!records.length
    message.textContent=state==='unavailable'?'暂时无法获取校验数据，正在重连…':
      state==='loading'?'正在读取实验室记录…':'暂无可用的校验记录'
  }
  function render(){
    clearTimeout(stale)
    const row=selected||records[0]
    if(!row)return
    const remaining=expires-performance.now()
    const live=!selected&&remaining>0
    type.classList.toggle('live',live)
    type.textContent=live?'实时采样':row.kind==='pulse'?'历史 · 脉冲校验':'历史 · 误差校验'
    if(live)stale=setTimeout(render,remaining+1)
    phases($('readings'),row.phases,[4,4,4])
    $('frequency').textContent=row.frequency.toFixed(4)
    $('meterError').textContent=row.error.toFixed(4)
  }
  select.onchange=()=>{
    selected=records.find(row=>key(row)===select.value)
    render()
  }
  function update(data,start){
    if(!Object.hasOwn(labels,data.status)||!Array.isArray(data.records))throw Error('Invalid lab response')
    showSource(data.source,start)
    const rows=data.records
    // Keep an older selection visible while the latest samples continue arriving.
    if(!rows.length||selected&&key(rows[0])===key(selected))selected=undefined
    if(selected&&!rows.some(r=>key(r)===key(selected)))rows.push(selected)
    records=rows
    showStatus(data.status)
    if(!rows.length)return
    const options=[new Option('最新 · '+rows[0].time,'latest'),
      ...rows.slice(1).map(r=>new Option(r.time,key(r)))]
    if(options.length!==select.length||options.some((o,i)=>o.text!==select.options[i].text||o.value!==select.options[i].value)){
      select.replaceChildren(...options)
      select.value=selected?key(selected):'latest'
    }
    expires=data.status==='online'?start+rows[0].liveMs:0
    render()
  }
  function stop(){
    clearTimeout(timer)
    clearTimeout(stale)
    clearTimeout(sourceExpiry)
    request?.abort()
    request=undefined
    expires=0
  }
  async function poll(){
    const current=request=new AbortController()
    const start=performance.now()
    const timeout=setTimeout(()=>current.abort(),6000)
    let delay=2000
    try{
      const response=await fetch('/api/lab/readings',{
        mode:'same-origin',cache:'no-store',signal:current.signal,headers:{'X-Showroom':'readings'}
      })
      if(!response.ok)throw Error('Lab unavailable')
      const data=await response.json()
      if(data.source?.status==='online')delay=Math.max(100,1000-(performance.now()-start))
      if(current===request)update(data,start)
    }catch{
      if(current!==request)return
      delay=4000
      expires=0
      showSource({status:'unavailable'})
      showStatus('unavailable')
      render()
    }finally{
      clearTimeout(timeout)
      if(current===request)timer=setTimeout(poll,delay)
    }
  }
  function visibility(){
    stop()
    showSource({status:'loading'})
    showStatus('loading')
    render()
    if(!document.hidden)poll()
  }
  document.addEventListener('visibilitychange',visibility)
  visibility()
  return ()=>{
    document.removeEventListener('visibilitychange',visibility)
    select.onchange=null
    $('showMeter').onclick=null
    stop()
    results.hidden=true
    $('readings').replaceChildren()
    select.replaceChildren()
  }
}
