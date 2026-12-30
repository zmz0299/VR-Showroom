import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const url=process.argv.includes('--lan')?'http://192.168.1.253:4176/':'http://127.0.0.1:4176/'
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1600,height:1000}})
  const files=['about','honor',...Array.from({length:10},(_,i)=>'product'+(i+1))]
  const loaded=new Map()
  page.on('response',r=>{
    const match=r.url().match(/assets\/(about|honor|product\d+)\.jpg$/)
    if(match)loaded.set(match[1],r.body())
  })
  await page.route('**/app.js',async route=>{
    const response=await route.fetch()
    const body=(await response.text()).replace('function home(){','window.preview={camera,world}; function home(){')
    await route.fulfill({response,body})
  })
  await page.goto(url)
  await page.click('#enter:enabled')
  for(const name of files){
    const expected=readFileSync('web/walk/assets/'+name+'.jpg')
    assert.ok((await loaded.get(name))?.equals(expected),'Unexpected poster: '+name)
  }
  const count=await page.evaluate(()=>{
    const {world}=window.preview
    const panels=world.occluders.filter(m=>m.material.map?.image?.naturalWidth===1134)
    for(const m of panels){
      const {width,height}=m.geometry.parameters
      const img=m.material.map.image
      if(![1531,2442].includes(img.naturalHeight)||Math.abs(width/height-img.naturalWidth/img.naturalHeight)>.001)
        throw Error('Incorrect aspect ratio '+m.name)
    }
    if(world.scene.getObjectByName('meeting table')||world.scene.getObjectByName('meeting chair'))throw Error('Furniture still present')
    if(world.scene.children.some(m=>/screen|partition|portal|door lintel|glass entrance/.test(m.name)))
      throw Error('Entrance structure still present')
    if(world.bounds.some(b=>b.min.x<3.9&&b.max.x>3.1&&b.min.z<1.3&&b.max.z>-1.5))
      throw Error('Entrance collision still present')
    if(!world.scene.getObjectByName('short wall entrance'))throw Error('Missing outside wall')
    return panels.length
  })
  assert.equal(count,12)
  for(const [name,x,z,yaw,pitch] of [
    ['brand',-1.38,0,Math.PI/2,.015],['demo',-2.90,-.71,0,.02],
    ['showcase',-.25,.02,0,.06],['corner',-.95,.62,.88,.01],
    ['products',-.34,.72,Math.PI,.22],['company',2.57,-.52,0,.1],['entrance',1.45,0,-Math.PI/2,0]]){
    await page.evaluate(([x,z,yaw,pitch])=>{
      const {camera}=window.preview
      camera.position.set(x,1.61,z)
      camera.rotation.set(pitch,yaw,0)
    },[x,z,yaw,pitch])
    await page.waitForTimeout(650)
    await page.screenshot({path:'reports/hd-'+name+'.png'})
  }
  console.log(url,'12 original JPEGs rendered at correct aspect ratios; clear center')
}finally{await browser.close()}
