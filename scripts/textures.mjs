// Pack photos and sampled frames into the static site. All source files are read only.
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'
const out = 'web/walk/assets/'
const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage()
  for(const [frame,name] of [[0,'entry'],[44,'demo'],[52,'detail']])
    copyFileSync('.cache/a'+frame+'.jpg',out+name+'.jpg')
  async function texture(name,file,w,h,corners){
    const data = readFileSync(typeof file==='number'?'.cache/a'+file+'.jpg':file).toString('base64')
    const encoded=await page.evaluate(async ({data,w,h,corners})=>{
      const img=new Image()
      img.src='data:image/jpeg;base64,'+data
      await img.decode()
      const c=document.createElement('canvas')
      const g=c.getContext('2d')
      c.width=w
      c.height=h
      if(!corners){
        // The EXIF orientation is applied during decoding. Crop the dark outer frame.
        const portrait=img.height>img.width
        if(!portrait){g.translate(w,0);g.rotate(Math.PI/2)}
        const x=portrait?.154:.105, y=portrait?.105:.154
        g.drawImage(img,x*img.width,y*img.height,(1-2*x)*img.width,(1-2*y)*img.height,0,0,portrait?w:h,portrait?h:w)
      }else{
        const src=document.createElement('canvas')
        src.width=img.width
        src.height=img.height
        const ctx=src.getContext('2d')
        ctx.drawImage(img,0,0)
        const px=ctx.getImageData(0,0,img.width,img.height).data
        const dst=g.createImageData(w,h)
        const [a,b,d,e]=corners
        for(let y=0;y<h;y++){
          const v=y/(h-1)
          for(let x=0;x<w;x++){
            const u=x/(w-1)
            const coord=k=>Math.round((1-v)*((1-u)*a[k]+u*b[k])+v*((1-u)*e[k]+u*d[k]))
            const off=(coord(0)+coord(1)*img.width)*4
            dst.data.set(px.subarray(off,off+4),(x+y*w)*4)
          }
        }
        g.putImageData(dst,0,0)
      }
      return c.toDataURL('image/jpeg',.93).split(',')[1]
    },{data,w,h,corners})
    writeFileSync(out+name+'.jpg',Buffer.from(encoded,'base64'))
  }
  await texture('panel',44,685,449,[[285,93],[966,90],[973,527],[295,545]])
  await texture('brand',33.4,872,225,[[260,58],[1150,171],[1150,336],[260,342]])
  await texture('shelf1',56,461,386,[[313,335],[770,329],[770,698],[316,718]])
  await texture('shelf2',60,542,350,[[350,333],[875,313],[880,590],[367,691]])
  await texture('shelf3',60,355,278,[[885,310],[1230,295],[1244,533],[884,585]])
  await texture('cases',56,861,246,[[311,1],[1180,1],[1180,245],[318,241]])
  // The twelve original print panels are copied separately by import-posters.mjs.
} finally {await browser.close()}
