import {chromium} from 'playwright-core'
import {readdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const browser = await chromium.launch({channel:'chrome'})
try {
 const page = await browser.newPage({viewport:{width:1200,height:880}})
 await page.goto(pathToFileURL('web/room.html').href)
 await page.setContent('<body style="margin:0;background:#234;color:white">')
 for(const dir of ['照片与视频文件/视频','materials']){
  for(const name of readdirSync(dir).filter(n=>n.endsWith('.mp4'))){
   console.log(name, await page.evaluate(async url=>{
    const video=document.createElement('video')
    video.src=url
    if(!await new Promise(r=>{video.onloadeddata=()=>r(true);video.onerror=()=>r(false);setTimeout(()=>r(false),4000)}))return video.error?.message || 'timeout'
    for(let i=0;i<10;i++){
     video.currentTime=video.duration*(.02+i*.1)
     await new Promise(r=>video.onseeked=r)
     const c=document.createElement('canvas');c.width=120;c.height=215
     c.getContext('2d').drawImage(video,0,0,120,215)
     document.body.append(c)
    }
    return [video.videoWidth,video.videoHeight,video.duration]
   },pathToFileURL(dir+'/'+name).href))
  }
 }
 await page.screenshot({path:'reports/inspect-video.jpg'})
}finally{await browser.close()}
