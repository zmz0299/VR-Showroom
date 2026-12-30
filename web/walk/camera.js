// Same-origin, sequential JPEG preview. The lab handles RTSP and shared decoding.
export function previewCamera(camera,media,caption){
  const screen=document.createElement('canvas')
  screen.setAttribute('aria-label',camera.label)
  // Prefer a CPU-backed surface for the JPEG preview. Sharing the 3D renderer's
  // GPU queue can stall the main thread when the instrument panel repaints.
  const ctx=screen.getContext('2d',{alpha:false,willReadFrequently:true})
  const message=document.createElement('p')
  const badge=document.createElement('span')
  badge.className='cameraLive'
  badge.textContent='实时'
  media.append(screen,message,badge)
  let next,stale,slow,request,after
  const interval=1000/Math.max(1,Math.min(25,camera.fps||10))
  function delayed(){
    badge.dataset.delayed=''
    badge.textContent='画面延迟'
  }

  function clear(text){
    screen.hidden=badge.hidden=true
    screen.width=0
    message.textContent=text
    message.hidden=false
    caption.textContent=camera.label
    after=undefined
  }
  function stop(){
    clearTimeout(next)
    clearTimeout(stale)
    clearTimeout(slow)
    request?.abort()
    request=undefined
  }
  function offline(){
    stop()
    clear('实时画面暂不可用')
    caption.textContent=camera.label+' · 正在重连，也可切换到实拍素材'
    next=setTimeout(poll,3000)
  }
  async function poll(){
    const current=request=new AbortController()
    const timeout=setTimeout(()=>current.abort(),11000)
    const start=performance.now()
    try{
      const query=new URLSearchParams({camera_id:camera.id})
      if(after)query.set('after',String(after))
      const res=await fetch('/api/camera/frame?'+query,{
        signal:current.signal,cache:'no-store',mode:'same-origin',headers:{'X-Showroom':'camera'}
      })
      const stamp=Number(res.headers.get('X-Captured-At'))
      if(!res.ok||!Number.isFinite(stamp)||stamp<=(after||0))throw Error('No fresh frame')
      const frame=await createImageBitmap(await res.blob())
      try{
        if(request!==current)return
        if(screen.width!==frame.width||screen.height!==frame.height){
          screen.width=frame.width
          screen.height=frame.height
        }
        ctx.drawImage(frame,0,0)
      }finally{frame.close()}
      after=stamp
      if(screen.hidden){
        screen.hidden=badge.hidden=false
        message.hidden=true
      }
      if(badge.hasAttribute('data-delayed')){
        badge.removeAttribute('data-delayed')
        badge.textContent='实时'
      }
      const label=camera.label+' · '+new Date(stamp*1000).toLocaleTimeString('zh-CN',{hour12:false})
      if(caption.textContent!==label)caption.textContent=label
      clearTimeout(stale)
      clearTimeout(slow)
      slow=setTimeout(delayed,Math.max(1200,interval*2))
      stale=setTimeout(offline,3500)
      next=setTimeout(poll,Math.max(0,interval-(performance.now()-start)))
    }catch{
      if(request!==current)return
      if(!after)return offline()
      // A missed frame must never extend the last good frame's deadline.
      delayed()
      next=setTimeout(poll,500)
    }finally{clearTimeout(timeout)}
  }
  function visibility(){
    stop()
    clear(document.hidden?'画面已暂停':'正在连接摄像头…')
    if(!document.hidden)poll()
  }
  document.addEventListener('visibilitychange',visibility)
  visibility()
  return ()=>{
    document.removeEventListener('visibilitychange',visibility)
    stop()
    screen.width=0
  }
}
