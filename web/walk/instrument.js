// Showroom instrument face. The standalone bench and this panel share the same
// forms, calculations, camera and read-only connection.
export function instrumentPanel(root,{navigate,calibrate,apply,feature},remoteView){
  const $=id=>root.getElementById(id)
  const find=selector=>root.querySelector(selector)
  const tasks=[
    ['pulse','脉冲误差','表常数、圈数与误差','M2 16h5V6h5v10h5V6h5'],
    ['realtime','实时误差','连续采样与三相读数','M2 12h5l3-8 4 16 3-8h5'],
    ['line','接线检查','相序与电流方向','M12 12V2m0 10-9 6m9-6 9 6M9 5l3-3 3 3M3 14v4h4m10 0h4v-4'],
    ['walk','走字试验','起止示值与累计电量','M3 5h18v14H3zM7 10v4m5-4v4m5-4v4'],
    ['day','日计时','频率与日计时误差','M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 6v6l4 2'],
    ['time','校验仪校时','同步或调整仪器时钟','M4 8a9 9 0 1 1-1 8M4 3v5h5m3 0v5l3 2'],
    ['info','设备信息','仪器状态与故障自检','M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 11v5m0-9v.5']
  ]
  const tester=find('.tester'),lcd=find('.monitor'),rack=find('.sourceScreen')
  const button=(id,label,fn)=>{
    const b=document.createElement('button')
    b.type='button';b.id=id;b.textContent=label;b.onclick=fn
    return b
  }
  const group=className=>{
    const div=document.createElement('div')
    div.className=className
    return div
  }
  const menu=group('taskGrid'), settings=$('meterForm'), source=$('sourceForm')
  const consoleSlot=document.createElement('slot')
  consoleSlot.name='console'
  lcd.insertBefore(menu,$('display'))
  lcd.insertBefore(settings,$('display'))
  lcd.append(consoleSlot)
  const sourceLabels=[...rack.children]
  rack.append(source)
  const keys=group('keyDeck'), pad=group('numberPad'), controls=group('keyControls')
  const soft=find('.softkeys'), hard=find('.hardkeys')
  const plots=group('plotKeys')
  plots.append(find('[data-page=vector]'),find('[data-page=wave]'))
  for(const b of plots.children)b.querySelector('small').remove()
  const menuKey=button('menuKey','菜单',()=>navigate('menu'))
  const paramKey=button('paramKey','参数',()=>navigate('settings'))
  soft.prepend(menuKey,paramKey)
  for(const [i,b] of [...soft.children].entries()){
    b.querySelector('small')?.remove()
    const f=document.createElement('small')
    f.textContent='F'+(i+1)
    b.prepend(f)
  }
  controls.append(soft,hard)
  keys.append(pad,controls)
  const badge=group('unitBadge')
  badge.append(plots,$('dataTag'))
  find('.monitor .screenLine').append(badge)
  tester.insertBefore(keys,find('.guard.bottom'))
  const status=group('statusLine')
  status.append($('notice'),$('explain'))
  find('footer').replaceChildren(status)
  const logo=find('.model b'),sub=find('.model span')
  let state={},index=0,field,buffer='',editingSource=false
  const activate=(i,open=false)=>{
    index=(i+tasks.length)%tasks.length
    for(const [j,b] of [...menu.children].entries())b.setAttribute('aria-pressed',String(j===index))
    if(open){
      $('feature').value=tasks[index][0]
      $('feature').dispatchEvent(new Event('input',{bubbles:true}))
      if(feature()==='info'&&!editingSource)calibrate()
    }
  }
  tasks.forEach(([id,name,desc,path],i)=>{
    const tile=button('task-'+id,name,()=>activate(i,true))
    tile.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+
      '<span>'+name+'<small>'+desc+'</small></span><em>0'+(i+1)+'</em>'
    menu.append(tile)
  })
  // Both modes use the same physical keys. In remote mode the lab owns all
  // editing, authentication, measurement and command execution.
  const softNames=['menu','params','result','history']
  function remotePage(page){
    const menuOpen=page==='menu'
    for(const [i,b] of [...soft.children].entries()){
      b.disabled=i>0&&(page==='login'||page==='source')
      b.setAttribute('aria-pressed',String(softNames[i]===page))
    }
    for(const b of pad.children)b.disabled=menuOpen?!(+b.textContent>=1&&+b.textContent<=tasks.length):page!=='params'&&page!=='source'
    $('ok').textContent=({menu:'确认',login:'返回菜单',params:'操作区',result:'参数',history:'返回',source:'返回菜单'})[page]
    $('back').disabled=$('next').disabled=page==='login'
  }
  const onLabPage=e=>{if(state.remote)remotePage(e.detail)}
  root.host.addEventListener('labpage',onLabPage)
  keys.addEventListener('click',event=>{
    if(!state.remote)return
    const b=event.target.closest('button')
    if(!b)return
    event.stopPropagation()
    const key=b.parentNode===pad?'key-'+b.textContent:b.parentNode===soft?
      softNames[[...soft.children].indexOf(b)]:b.id
    remoteView(key)
  },true)
  const selectField=el=>{
    field?.classList.remove('editing')
    field=el
    buffer=''
    field?.classList.add('editing')
  }
  const inputs=()=>[...(editingSource?source:settings).querySelectorAll('input:enabled,select:enabled')].filter(el=>el.getClientRects().length)
  function edit(key){
    if(!editingSource&&state.page==='menu'){
      if(+key>=1&&+key<=tasks.length)activate(+key-1,true)
      return
    }
    if(!inputs().includes(field))selectField(inputs().find(el=>el.type==='number'))
    if(!field||field.type!=='number')return
    const current=buffer||field.value
    if(key==='退格')buffer=current.slice(0,-1)
    else if(key==='±')buffer=current.startsWith('-')?current.slice(1):'-'+current
    else if(key==='清零')buffer='0'
    else if(key==='.'&&buffer.includes('.'))return
    else if(key==='.'&&(!buffer||buffer==='-'))buffer+='0.'
    else buffer=buffer==='0'&&key!=='.'?key:buffer+key
    if(buffer.length>16)buffer=buffer.slice(0,16)
    field.value=buffer.endsWith('.')?buffer.slice(0,-1):buffer
    field.dispatchEvent(new Event('input',{bubbles:true}))
  }
  for(const key of ['1','2','3','4','5','±','退格','6','7','8','9','0','.','清零']){
    const b=button('digit-'+pad.children.length,key,()=>edit(key))
    pad.append(b)
  }
  for(const form of [source,settings]){
    form.addEventListener('focusin',event=>{
      if(event.target.matches('input,select')){
        selectField(event.target)
        updatePad()
      }
    })
    form.addEventListener('input',event=>{
      if(event.isTrusted)buffer=event.target.value
    })
  }
  function closeSource(){
    editingSource=false
    source.hidden=true
    for(const el of sourceLabels)el.hidden=false
    sourceKey.textContent='设置'
    if(source.contains(field))selectField(null)
    render(state)
  }
  const sourceKey=button('sourceKey','设置',()=>{
    if(state.remote){
      remoteView('source')
      if(innerWidth<=900)lcd.scrollIntoView({block:'center'})
      return
    }
    if(editingSource)return closeSource()
    editingSource=true
    source.hidden=false
    for(const el of sourceLabels)el.hidden=true
    sourceKey.textContent='返回'
    selectField($('volts'))
    render(state)
  })
  find('.rackKeys').insertBefore(sourceKey,$('powerKey'))
  for(const b of [$('sTable'),$('sPlot'),$('powerKey')])b.addEventListener('click',closeSource)
  function step(delta){
    if(editingSource||state.page==='settings'||lcd.classList.contains('pulseView')&&!state.running){
      const list=inputs()
      if(!list.length)return
      const input=list[(list.indexOf(field)+delta+list.length)%list.length]
      input.focus()
      if(input.type==='number')input.select()
    }else if(state.page==='menu')activate(index+delta)
    else {
      const screens=['error','vector','wave','history']
      navigate(screens[(screens.indexOf(state.page)+delta+screens.length)%screens.length])
    }
  }
  $('back').onclick=()=>step(-1)
  $('next').onclick=()=>step(1)
  $('ok').onclick=()=>{
    if(editingSource)return apply()
    if(state.running)return calibrate()
    if(state.page==='menu')return activate(index,true)
    if(state.page!=='settings'&&feature()!=='info'&&!lcd.classList.contains('pulseView'))return navigate('settings')
    calibrate()
  }
  function render(next){
    const {page,remote,running}=next
    const changed=page!==state.page
    state=next
    if(!page)return
    if((remote||running)&&editingSource)closeSource()
    sourceKey.textContent=remote?'升降源设置':editingSource?'返回':'设置'
    sourceKey.disabled=running
    logo.textContent=remote?'DF6373':'PEC-H3A'
    sub.textContent=remote?'现场操作  /  需授权':'三相电能表现场校验仪  /  模拟'
    const home=page==='menu',params=page==='settings'
    if(remote)lcd.classList.remove('pulseView')
    const pulse=lcd.classList.contains('pulseView')
    menu.hidden=!home
    settings.hidden=!params&&!pulse
    $('display').hidden=home||params&&!pulse
    plots.hidden=remote||home||params
    if(remote){remotePage('menu');return}
    $('back').disabled=$('next').disabled=false
    for(const b of soft.children)b.disabled=false
    menuKey.disabled=paramKey.disabled=running||editingSource
    if(params)index=tasks.findIndex(t=>t[0]===feature())
    if(home){
      activate(index)
      $('pageName').textContent='功能菜单'
      $('signalText').textContent=editingSource?'数字键正在编辑左侧标准源':'选择功能或按数字键 1 – 7'
      $('progressText').textContent=editingSource?'◀ ▶ 切换参数 · 确认应用':'◀ ▶ 选择 · 确认进入'
    }
    if(params&&!pulse)$('pageName').textContent='参数设置'
    if(home||params)$('progress').style.width='0%'
    if(!editingSource&&(changed||params&&!inputs().includes(field)))
      selectField(params?inputs().find(el=>el.type==='number')||inputs().at(-1):null)
    menuKey.setAttribute('aria-pressed',String(home))
    paramKey.setAttribute('aria-pressed',String(params))
    updatePad()
    if(editingSource)$('ok').textContent='应用到源'
    else if(!running&&!params&&!pulse)$('ok').textContent=home?'确认':feature()==='info'?'重新读取':'设参数'
  }
  function updatePad(){
    for(const b of pad.children){
      b.disabled=state.running||(!editingSource&&state.page==='menu'
        ?!(+b.textContent>=1&&+b.textContent<=tasks.length)
        :(!editingSource&&state.page!=='settings'&&!lcd.classList.contains('pulseView'))||field?.type!=='number')
    }
  }
  source.hidden=true
  return {render,closeSource,dispose:()=>root.host.removeEventListener('labpage',onLabPage)}
}
