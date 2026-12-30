// The control frame owns authentication and leases. No credentials or commands
// cross the window boundary. The public LAN build has no control entry.
export function controlDesk(panel){
  const $=id=>document.getElementById(id)
  const origin='http://127.0.0.1:5173'
  const supported=['http://127.0.0.1:4176','http://localhost:4176'].includes(location.origin)
  const desk=$('controlDesk'),button=$('operate'),status=$('controlStatus')
  let frame,timeout,ready=false
  function remove(){
    clearTimeout(timeout)
    frame?.remove()
    frame=null
    ready=false
  }
  function connect(){
    remove()
    $('controlNotice').textContent='正在连接实验室操作台…'
    status.hidden=false
    $('controlRetry').hidden=true
    frame=document.createElement('iframe')
    frame.title='DF6373 校验仪操作面板'
    frame.referrerPolicy='origin'
    frame.src=origin+'/showroom.html'
    frame.style.visibility='hidden'
    desk.append(frame)
    timeout=setTimeout(()=>{
      remove()
      $('controlNotice').textContent='无法连接实验室操作台，请检查本机 Calibration_Lab 前端服务（5173）。'
      $('controlRetry').hidden=false
    },15000)
  }
  function close(){
    if(desk.hidden)return
    desk.hidden=true
    panel.classList.remove('operating')
    button.setAttribute('aria-expanded','false')
    button.textContent='远程操作'
    if(!ready)return remove()
    frame.contentWindow.postMessage('showroom:close',origin)
    timeout=setTimeout(remove,1500)
  }
  window.addEventListener('message',event=>{
    if(event.origin!==origin||!frame||event.source!==frame.contentWindow)return
    if(event.data==='lab:closed'&&desk.hidden)return remove()
    if(ready&&!desk.hidden&&typeof event.data==='string'&&/^lab:page:(menu|login|params|result|history|source)$/.test(event.data)){
      $('benchHost').dispatchEvent(new CustomEvent('labpage',{detail:event.data.slice(9)}))
      return
    }
    if(event.data!=='lab:ready'||desk.hidden)return
    clearTimeout(timeout)
    ready=true
    status.hidden=true
    frame.style.visibility='visible'
  })
  $('controlRetry').onclick=connect
  function navigate(key){
    if(ready&&!desk.hidden)frame.contentWindow.postMessage('showroom:view:'+key,origin)
  }
  return {supported,close,navigate,toggle(){
    if(!desk.hidden)return close()
    if(!supported||button.hidden)return
    panel.classList.add('operating')
    desk.hidden=false
    button.setAttribute('aria-expanded','true')
    button.textContent='退出操作'
    connect()
    if(innerWidth<=900)desk.scrollIntoView({block:'start'})
  }}
}
