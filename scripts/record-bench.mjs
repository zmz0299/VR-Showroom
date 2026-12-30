// Run explicitly on the local lab PC. Contains real camera footage. Never publish via the static site.
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

const ffmpeg=process.env.FFMPEG||'ffmpeg'
const base='http://127.0.0.1:4176/'
const fps=15
mkdirSync('reports',{recursive:true})
mkdirSync('.cache',{recursive:true})
function encode(path,fps,quality){
  const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),
    '-vcodec','mjpeg','-i','pipe:0','-an','-pix_fmt','yuv420p','-c:v','libx264','-threads','3','-preset','veryfast',
    '-crf',String(quality),'-movflags','+faststart',path],{windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=once(child,'exit')
  return {
    async send(buf){if(!child.stdin.write(buf))await once(child.stdin,'drain')},
    async end(){child.stdin.end();assert.equal((await done)[0],0)}
  }
}
async function captureLoop(){
  const clip=encode('.cache/bench-loop.mp4',8,24)
  let stamp=0
  try{
    for(let i=0;i<80;i++){
      const t=performance.now()
      const res=await fetch(base+'api/camera/frame?camera_id=cam_main&after='+stamp,{
        headers:{'X-Showroom':'camera','Sec-Fetch-Site':'same-origin'},signal:AbortSignal.timeout(8000)})
      assert.equal(res.status,200)
      stamp=Number(res.headers.get('x-captured-at'))
      await clip.send(Buffer.from(await res.arrayBuffer()))
      await sleep(Math.max(0,125-(performance.now()-t)))
    }
  }finally{await clip.end()}
}
async function offline(){
  if(!process.argv.includes('--reuse-clip'))await captureLoop()
  const asset=name=>readFileSync('web/walk/'+name,'utf8')
  const video=readFileSync('.cache/bench-loop.mp4').toString('base64')
  const script=asset('bench.js').replace("import {previewCamera} from './camera.js'",'')
  const html=asset('bench.html')
    .replace('<link rel="stylesheet" href="bench.css">',()=>'<style>'+asset('bench.css')+'</style>')
    .replace('<script type="module" src="bench.js"></script>',()=>'<script type="module">'+script+'</script>')
    .replace('<div id="feed"></div>',()=>'<div id="feed"><video loop muted autoplay playsinline src="data:video/mp4;base64,'+
      video+'"></video><span class="cameraLive">现场录像</span></div>')
  writeFileSync('reports/PEC-H3A.html',html)
  console.log('Offline bench ready')
}
async function record(){
  const browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1600,height:900}})
  try{
    page.on('pageerror',e=>console.error(e.message))
    await page.goto(base+'bench.html')
    await page.waitForSelector('.cameraLive:visible')
    await page.evaluate(()=>{
      const cursor=document.createElement('div')
      cursor.id='pointer'
      cursor.style.cssText='position:fixed;z-index:50;top:0;left:0;pointer-events:none;filter:drop-shadow(1px 2px 2px #0009)'
      cursor.innerHTML='<svg viewBox="0 0 36 42" width="30"><path fill="#fff" stroke="#152a40" stroke-width="2" stroke-linejoin="round" d="M2 2L3 34 12 25 19 39 26 35 19 22 32 22Z"/></svg>'
      document.body.append(cursor)
    })
    const events=[
      [0,'#sim','虚拟操作  ·  标准源与 H3A 同步显示三相数据'],
      [2,'[data-view=source]','局部放大  ·  查看标准源实物'],
      [4,'[data-preset=low]','轻载  ·  电流切换到 1 A，三相有功降至 660 W'],
      [6.5,'[data-preset=lag]','感性负载  ·  功率因数调整为 0.5'],
      [8,'[data-page=vector]','相量  ·  电流滞后电压 60°'],
      [10.5,'[data-page=wave]','波形  ·  三相电压依次相差 120°'],
      [12.5,'[data-view=meter]','局部放大  ·  查看现场校验仪'],
      [14,'[data-preset=normal]','额定负载  ·  220 V、5 A、50 Hz'],
      [15,'#circles','校验参数  ·  设定 20 圈，脉冲常数 6400 imp/kWh'],
      [16.6,'#ok','模拟采样  ·  根据有功功率、脉冲常数和圈数计算时长'],
      [20.6,null,'模拟完成  ·  这里使用预设的表计偏差 −0.14%'],
      [22.5,'[data-page=history]','校验记录  ·  查看本次虚拟校验结果'],
      [24,'[data-view=all]','画面返回实验室全景'],
      [25.4,'[data-page=error]','校验结果  ·  查看模拟误差及三相读数']
    ]
    const cdp=await page.context().newCDPSession(page)
    const video=encode('reports/PEC-H3A.mp4',fps,16)
    let idx=0,last=0,frames=0
    const began=performance.now()
    try{
      while(true){
        const t=(performance.now()-began)/1000
        if(t>=31)break
        while(idx<events.length&&t>=events[idx][0]){
          const [,target,text]=events[idx++]
          await page.evaluate(({target,text})=>{
            const cursor=document.getElementById('pointer')
            const footer=document.getElementById('explain')
            const el=target&&document.querySelector(target)
            if(el){
              const box=el.getBoundingClientRect()
              const x=box.left+box.width*.72,y=box.top+box.height*.6
              cursor.style.transform='translate('+x+'px,'+y+'px)'
              if(target==='#circles'){
                el.value=20
                el.dispatchEvent(new Event('input',{bubbles:true}))
              }else if(target!=='#sim')el.click()
              el.animate([{outline:'3px solid #83f6db',outlineOffset:'1px'},{outline:'1px solid #83f6db00',outlineOffset:'10px'}],700)
            }
            footer.style.cssText='font-size:16px;font-weight:600;color:#7df5de'
            footer.textContent=text
          },{target,text})
          console.log(t.toFixed(2),target)
        }
        const next=events[idx]
        if(next?.[1]&&next[0]-t<.55)await page.evaluate(selector=>{
          const el=document.querySelector(selector)
          const r=el.getBoundingClientRect()
          const c=document.querySelector('#pointer')
          c.style.transition='transform .44s ease-in-out'
          c.style.transform='translate('+(r.left+r.width*.72)+'px,'+(r.top+r.height*.6)+'px)'
        },next[1])
        const shot=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:92,optimizeForSpeed:true})
        const buf=Buffer.from(shot.data,'base64')
        const until=Math.min(31*fps,Math.round((performance.now()-began)/1000*fps))
        while(last<until){await video.send(buf);last++}
        frames++
        await sleep(Math.max(0,began+(last+.15)*1000/fps-performance.now()))
      }
      console.log({frames,last,source:await page.locator('#sLight').innerText()})
      assert.equal(await page.locator('#sLight').innerText(),'现场实测')
    }finally{await video.end()}
  }finally{await browser.close()}
}
if(!process.argv.includes('--video-only'))await offline()
if(!process.argv.includes('--offline-only'))await record()
