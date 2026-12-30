import {mkdirSync,copyFileSync,cpSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const lan=process.argv.includes('--lan')
const root=lan?'dist/lan/public/':'dist/walk/'
mkdirSync(root,{recursive:true})
for(const file of ['app.js','camera.js','readings.js','control.js','devices.js','scene.js','brand.js','navigation.js','index.html','style.css']){
  if(file.endsWith('.js')) execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync('web/walk/'+file)})
  copyFileSync('web/walk/'+file,root+file)
}
if(lan){
  copyFileSync('scripts/lan-server.py','dist/lan/lan-server.py')
  copyFileSync('scripts/lan_camera.py','dist/lan/lan_camera.py')
  copyFileSync('scripts/vr-showroom.service','dist/lan/vr-showroom.service')
  copyFileSync('scripts/vr-showroom-lan.service','dist/lan/vr-showroom-lan.service')
  // Publish only the presentation fields. Local camera configuration stays on the workstation.
  const source=readFileSync('web/walk/devices.js','utf8')
  const {devices}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
  const published=devices.map(({name,description,object,region,location,distance,images,videos,camera,labModel,specs})=>
    ({name,description,object,region,location,distance,images,videos,specs,
      labModel:process.argv.includes('--lab')?labModel:undefined,
      camera:process.argv.includes('--live')&&camera?.id==='cam_main'?
        {id:camera.id,label:camera.label,fps:camera.fps}:undefined}))
  writeFileSync(root+'devices.js','export const devices = '+JSON.stringify(published,null,2)+'\n')
}
// Keep the standalone page and the shadow tree inside the showroom in sync.
const bench=readFileSync('web/walk/bench.html','utf8')
const body=bench.slice(bench.indexOf('<body>')+6,bench.indexOf('<script type="module"'))
const style=readFileSync('web/walk/bench.css','utf8')+'\n'+readFileSync('web/walk/instrument.css','utf8')
const markup='<template id="benchTemplate"><style>'+style+'</style><section class="shell">'+body+'</section></template>'
writeFileSync(root+'index.html',readFileSync('web/walk/index.html','utf8').replace('<template id="benchTemplate"></template>',()=>markup))
execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync('web/walk/bench.js')})
copyFileSync('web/walk/bench.js',root+'bench.js')
execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync('web/walk/instrument.js')})
copyFileSync('web/walk/instrument.js',root+'instrument.js')
if(!lan)for(const file of ['bench.html','bench.css'])copyFileSync('web/walk/'+file,root+file)
cpSync('web/walk/assets',root+'assets',{recursive:true})
for(const [target,file] of Object.entries({
  'room.js':'web/room.js',
  'orbit.js':'node_modules/three/examples/jsm/controls/OrbitControls.js',
  'Reflector.js':'node_modules/three/examples/jsm/objects/Reflector.js',
  'three.module.js':'node_modules/three/build/three.module.js',
  'three.core.js':'node_modules/three/build/three.core.js',
  'THREE-LICENSE.txt':'node_modules/three/LICENSE'
})) copyFileSync(file,root+target)
console.log('Built '+root)
