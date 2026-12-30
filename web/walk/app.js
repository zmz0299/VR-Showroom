import * as T from 'three'
import {devices} from './devices.js'
import {previewCamera} from './camera.js'
import {watchReadings} from './readings.js'
import {controlDesk} from './control.js'
import {mountBench} from './bench.js'
import {instrumentPanel} from './instrument.js'
import {buildRoom} from './scene.js'
import {entrance,entranceView,move,createPicker,canStand} from './navigation.js'

const $=id=>document.getElementById(id)
const panel=$('panel')
const desk=controlDesk(panel)
let disposeMedia=()=>{}
let disposeReadings=()=>{}
let bench
const benchHost=$('benchHost')
const benchRoot=benchHost.attachShadow({mode:'open'})

function showDetails({labModel,specs=[]}){
  const visible=!!(labModel||specs.length)
  panel.classList.toggle('hasDetails',visible)
  $('details').hidden=!visible
  $('sample').hidden=!labModel
  $('parameters').hidden=!specs.length
  $('specs').replaceChildren()
  for(const [label,value] of specs){
    const term=document.createElement('dt'),detail=document.createElement('dd')
    term.textContent=label
    detail.textContent=value
    $('specs').append(term,detail)
  }
}

function mediaTabs(device){
  const tabs=$('tabs'), media=$('media')
  const instrument=device.object==='product lightbox 1'
  tabs.replaceChildren()
  const items=[
    ...(instrument?[{kind:'bench',name:device.camera?'实时画面':'仪器操作'}]:[]),
    ...(device.camera?[{kind:'camera',name:instrument?'数据详情':'实时画面'}]:[]),
    ...(device.images||[]).map(m=>({...m,kind:'image'})),
    ...(device.videos||[]).map(m=>({...m,kind:'video'}))
  ]
  if(device.liveUrl)items.push({kind:'live',name:device.camera?'平台直播':'实时画面',src:device.liveUrl})
  for(const item of items){
    const button=document.createElement('button')
    button.textContent=item.kind==='video'?item.name+' · 实拍录像':item.name
    tabs.append(button)
    button.onclick=()=>{
      if(button.getAttribute('aria-pressed')==='true')return
      if(panel.classList.contains('operating')){
        desk.close()
        bench?.setRemote(false)
      }
      disposeMedia()
      disposeReadings()
      disposeReadings=()=>{}
      panel.scrollTop=0
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(b===button))
      if(item.kind==='bench'){
        panel.classList.add('benching')
        benchHost.hidden=false
        if(bench)bench.resume()
        else{
          benchRoot.replaceChildren($('benchTemplate').content.cloneNode(true))
          bench=mountBench(benchRoot,device,options=>instrumentPanel(benchRoot,options,desk.navigate))
        }
        bench.setRemote(panel.classList.contains('operating'))
        disposeMedia=()=>{
          bench.pause()
          benchHost.hidden=true
          panel.classList.remove('benching')
        }
        return
      }
      if(device.labModel)disposeReadings=watchReadings(device.labModel)
      let cleanup=()=>{}
      const message=text=>{
        const p=document.createElement('p')
        p.textContent=text
        media.replaceChildren(p)
      }
      disposeMedia=()=>{cleanup();media.replaceChildren()}
      if(item.kind==='camera'){
        cleanup=previewCamera(device.camera,media,$('caption'))
      }else if(item.kind==='image'){
        const img=new Image()
        img.alt=item.name
        img.onerror=()=>message('实拍图片暂不可用')
        cleanup=()=>{img.onerror=null}
        img.src=item.src
        media.append(img)
        $('caption').textContent=item.caption||'设备实拍 · '+item.name
      }else if(item.kind==='video'){
        const v=document.createElement('video')
        v.controls=true
        v.playsInline=true
        v.onerror=()=>message('录像加载失败，请检查文件或切换浏览器')
        cleanup=()=>{v.onerror=null;v.pause();v.removeAttribute('src');v.load()}
        v.src=item.src
        media.append(v)
        $('caption').textContent=item.scope==='showroom'?'展厅实拍录像 · 非设备专属画面，绑定待确认':'设备实拍录像'
        v.play().catch(()=>{}) // Native controls remain available if autoplay is disabled.
      }else{
        $('caption').textContent='实时画面 · 正在连接'
        const fail=()=>{disposeMedia();message('实时画面暂不可用');$('caption').textContent='请稍后重试或查看实拍素材'}
        let url
        try{url=new URL(item.src)}catch{return fail()}
        if(url.protocol!=='https:'||url.username||url.password||!navigator.onLine)return fail()
        const frame=document.createElement('iframe')
        frame.title='实时画面'
        frame.allow='autoplay; fullscreen'
        frame.referrerPolicy='no-referrer'
        const timer=setTimeout(fail,12000)
        const status=e=>{
          if(e.origin!==url.origin||e.source!==frame.contentWindow)return
          if(e.data?.type==='camera-offline')fail()
          if(e.data?.type==='camera-playing'){
            clearTimeout(timer)
            $('caption').textContent='实时画面 · 播放中'
          }
        }
        addEventListener('message',status)
        addEventListener('offline',fail)
        frame.onerror=fail
        frame.onload=()=>{
          clearTimeout(timer)
          $('caption').textContent='实时画面 · 若播放器未显示或离线，实时画面暂不可用'
        }
        cleanup=()=>{
          clearTimeout(timer)
          removeEventListener('message',status)
          removeEventListener('offline',fail)
          frame.onload=frame.onerror=null
          frame.remove()
        }
        frame.src=url.href
        media.append(frame)
      }
    }
  }
  if(tabs.firstChild)tabs.firstChild.click()
  else $('caption').textContent='暂无设备媒体'
}

export async function start(){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
  const canvas=renderer.domElement
  $('view').append(canvas)
  const camera=new T.PerspectiveCamera(68,1,.025,24)
  camera.rotation.order='YXZ'
  function resize(){
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
    renderer.setSize(innerWidth,innerHeight)
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
  }
  resize()
  addEventListener('resize',resize)
  const world=await buildRoom((n,total)=>$('progress').textContent='加载展厅 '+Math.round(n/total*100)+'%')
  const pick=createPicker(world,devices)
  const targetBounds=new Map()
  for(const mesh of world.occluders){
    const id=mesh.userData.owner||mesh.name
    if(!devices.some(device=>device.object===id))continue
    const bounds=targetBounds.get(id)||new T.Box3()
    targetBounds.set(id,bounds.expandByObject(mesh))
  }
  const projection=new T.Matrix4(),screenBounds=new T.Box3()
  function placeHint(device){
    const bounds=targetBounds.get(device.object)
    let offset=46
    if(bounds){
      // Leave the entire meter visible, even when standing close to it.
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      const bottom=screenBounds.copy(bounds).applyMatrix4(projection).min.y
      offset=Math.max(offset,Math.round(-bottom*innerHeight/2)+14)
    }
    $('target').style.setProperty('--gap',offset+'px')
  }
  function home(){
    camera.position.fromArray(entrance)
    camera.rotation.set(entranceView.pitch,entranceView.yaw,0)
  }
  home()
  if(!canStand(camera.position,world.bounds))throw Error('入口碰撞范围需要调整')
  renderer.render(world.scene,camera)
  let playing=false,drag=false,dragged=false,entered=false
  const keys=new Set()
  const locked=()=>document.pointerLockElement===canvas
  function pause(){
    playing=false
    keys.clear()
    drag=false
    $('resume').hidden=panel.open||!entered
    $('target').hidden=$('aim').hidden=true
    if(locked())document.exitPointerLock()
  }
  function fallback(){
    if(playing&&!locked())$('look').textContent='按住鼠标拖动环顾'
  }
  function resume(){
    playing=true
    $('resume').hidden=true
    $('aim').hidden=false
    $('look').textContent='鼠标环顾'
    if(!locked()){
      try{
        if(canvas.requestPointerLock)canvas.requestPointerLock()?.catch(fallback)
        else fallback()
      }catch{fallback()}
    }
  }
  document.addEventListener('pointerlockerror',fallback)
  document.addEventListener('pointerlockchange',()=>{
    if(locked()){
      if(!playing)document.exitPointerLock()
      else $('look').textContent='鼠标环顾'
    }else if(playing)pause()
  })
  function turn(dx,dy){
    camera.rotation.y-=dx*.0026
    camera.rotation.x=T.MathUtils.clamp(camera.rotation.x-dy*.0026,-1.43,1.43)
  }
  canvas.onmousedown=e=>{if(playing&&e.button===0){dragged=false;drag=true}}
  addEventListener('mouseup',()=>drag=false)
  addEventListener('mousemove',e=>{
    if(!playing||(!locked()&&!drag))return
    if(!locked()&&drag&&(e.movementX||e.movementY))dragged=true
    turn(e.movementX,e.movementY)
  })
  canvas.onclick=e=>{
    if(!playing||dragged)return
    const device=locked()?pick(camera):pick(camera,{x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight})
    if(!device)return
    $('title').textContent=device.name
    $('location').textContent=device.location||'设备详情'
    $('operate').hidden=!device.controls||!desk.supported
    showDetails(device)
    panel.showModal()
    pause()
    mediaTabs(device)
  }
  function closePanel(){
    if(!panel.open)return
    desk.close()
    disposeReadings()
    disposeReadings=()=>{}
    disposeMedia()
    disposeMedia=()=>{}
    bench?.dispose()
    bench=undefined
    benchRoot.replaceChildren()
    panel.close()
    resume()
  }
  panel.oncancel=e=>{e.preventDefault();closePanel()}
  $('operate').onclick=()=>{
    if(benchHost.hidden)$('tabs').firstElementChild.click()
    desk.toggle()
    bench?.setRemote(panel.classList.contains('operating'))
  }
  $('continue').onclick=$('close').onclick=closePanel
  $('home').onclick=()=>{home();resume()}
  $('resume').onclick=resume
  $('enter').onclick=()=>{
    entered=true
    $('intro').hidden=true
    $('hud').hidden=false
    resume()
  }
  $('progress').textContent='进入展厅'
  $('enter').disabled=false
  addEventListener('blur',()=>{if(playing)pause()})
  addEventListener('keydown',e=>{
    if(!playing||e.ctrlKey||e.altKey||e.metaKey)return
    if(e.code==='Escape')return pause()
    if(e.code==='KeyR')home()
    keys.add(e.code)
  })
  addEventListener('keyup',e=>keys.delete(e.code))
  const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
  let last=performance.now(),previous,dirty=true
  addEventListener('resize',()=>dirty=true)
  function frame(now){
    const dt=Math.min(.08,(now-last)/1000)
    last=now
    requestAnimationFrame(frame)
    if(playing){
      turn(axis('ArrowRight','ArrowLeft')*dt*650,axis('ArrowDown','ArrowUp')*dt*650)
      move(camera.position,camera.rotation.y,axis('KeyW','KeyS'),axis('KeyD','KeyA'),dt,world.bounds)
      const device=pick(camera)
      $('aim').classList.toggle('active',!!device)
      $('target').hidden=!device
      if(device)placeHint(device)
      if(device&&$('meterName').textContent!==device.name){
        $('meterName').textContent=device.name
        $('meterInfo').textContent=device.description||''
        $('meterInfo').hidden=!device.description
        $('action').textContent=device.specs?(device.camera?'点击查看现场画面和校验数据':'点击查看产品资料'):
          device.camera?'点击查看实时画面':'点击查看实拍资料'
      }
      const {x,z}=camera.position
      const guide=Math.cos(camera.rotation.y)<-.65?'对准最右侧的 PEC-H3A 展板，点击查看详情':
        x>1.45?'朝科荟标识墙直行，尽头右转':x> -1.6||z>0?'电能表演示台在科荟标识墙右侧':'对准上方任意一块电表，查看介绍'
      $('guide').hidden=!!device
      if($('guide').lastElementChild.textContent!==guide)$('guide').lastElementChild.textContent=guide
    }
    const pose=camera.position.toArray().concat(camera.rotation.x,camera.rotation.y).join(',')
    if((playing&&pose!==previous)||dirty){
      renderer.render(world.scene,camera)
      previous=pose
      dirty=false
    }
  }
  requestAnimationFrame(frame)
}
