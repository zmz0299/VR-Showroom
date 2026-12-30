import * as T from 'three'
import {Reflector} from './Reflector.js'
import {buildBrandWall} from './brand.js'
import {createLayout} from './room.js'

export async function buildRoom(onProgress){
  const scene=new T.Scene()
  scene.background=new T.Color(0xe2e7ec)
  const loader=new T.TextureLoader()
  const maps={}
  const names=['board-hd','display-main','display-right','about','honor',
    ...Array.from({length:10},(_,i)=>'product'+(i+1))]
  let count=0
  await Promise.all(names.map(async name=>{
    const path='assets/'+name+'.jpg'
    const map=await loader.loadAsync(path).catch(()=>{throw Error('无法读取贴图 '+path)})
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=8
    maps[name]=map
    onProgress(++count,names.length)
  }))

  const solids=[], occluders=[]
  const solid=color=>new T.MeshStandardMaterial({color,roughness:.78,metalness:.06})
  const glow=color=>new T.MeshBasicMaterial({color})
  const white=solid(0xf5f4ee), wallMat=solid(0xe8e7e3), metal=solid(0x8899a6)
  const dark=solid(0x273342), light=glow(0xfaffff)
  const glass=new T.MeshBasicMaterial({color:0xb8d6dc,transparent:true,opacity:.16,depthWrite:false})
  const unit=new T.BoxGeometry()
  function block(size,pos,mat,name='',collision=false){
    const m=new T.Mesh(unit,mat)
    m.scale.set(...size)
    m.position.set(...pos)
    m.name=name
    scene.add(m)
    if(!mat.transparent)occluders.push(m)
    if(collision)solids.push(m)
    return m
  }
  function photo(name,w,h,x,y,z,angle=0,object=''){
    const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:maps[name]}))
    m.position.set(x,y,z)
    m.rotation.y=angle
    m.name=object
    scene.add(m)
    occluders.push(m)
    return m
  }
  function gradient(stops){
    const canvas=document.createElement('canvas')
    canvas.width=2
    canvas.height=256
    const g=canvas.getContext('2d')
    const ramp=g.createLinearGradient(0,0,0,256)
    stops.forEach(([t,c])=>ramp.addColorStop(t,c))
    g.fillStyle=ramp
    g.fillRect(0,0,2,256)
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace
    return new T.MeshBasicMaterial({map})
  }
  const strip=gradient([[0,'#e3ecfa'],[.28,'#b9ccf9'],[.75,'#90a9e6'],[1,'#819add']])
  const skirting=gradient([[0,'#556787'],[.16,'#7a9ae0'],[.42,'#aabfe9'],[1,'#c1c7d1']])
  const chrome=gradient([[0,'#c3c5c6'],[.28,'#667079'],[.49,'#cbd4dc'],[.6,'#fff'],[1,'#6e7c85']])
  // Contact shadows under furniture, independent of GPU shadow-map support.
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=128
  const ctx=canvas.getContext('2d')
  ctx.filter='blur(10px)'
  ctx.fillRect(19,19,90,90)
  const shade=new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,opacity:.46,depthWrite:false})
  function shadow(x,z,w,d){
    const m=new T.Mesh(new T.PlaneGeometry(w*1.48,d*1.48),shade)
    m.rotation.x=-Math.PI/2
    m.position.set(x,.006,z)
    scene.add(m)
  }
  // Read UV coordinates in source pixels. Each opening uses its own four
  // corners so sloping edges in the video line up with the 3D frame.
  function crop(key,w,h,x,y,z,[tl,tr,bl,br],name){
    const plane=photo(key,w,h,x,y,z,0,name)
    const image=maps[key].image
    const uv=plane.geometry.attributes.uv
    ;[tl,tr,bl,br].forEach(([u,v],i)=>uv.setXY(i,u/image.width,1-v/image.height))
    return plane
  }
  function rectangle(l,t,r,b){
    return [[l,t],[r,t],[l,b],[r,b]]
  }
  function demoBoard(x){
    const w=1.60,h=1.035,cy=1.66,z=-2.023
    block([1.91,2.84,.20],[-2.905,1.65,-2.245],wallMat,'demo backing',true)
    block([1.68,h+.08,.115],[x,cy,z-.06],metal,'demo frame',true)
    for(const sign of [-1,1]){
      block([w+.08,.04,.014],[x,cy+sign*(h+.04)/2,z],chrome)
      block([.04,h,.014],[x+sign*(w+.04)/2,cy,z],chrome)
    }
    const board=crop('board-hd',w,h,x,cy,z,[[25,164],[1672,147],[0,1207],[1698,1235]],'electrical demo board')
    // Invert the board's bilinear UV mapping to locate raised parts.
    function position(px,py){
      let v=.5,u
      for(let i=0;i<4;i++){
        u=(px-25+25*v)/(1647+51*v)
        v=(py-164+17*u)/(1043+45*u)
      }
      return [x+(u-.5)*w,cy+(.5-v)*h]
    }
    // Keep the original image intact. Sample adjacent enamel behind the
    // housings so there isn't a second printed meter from oblique angles.
    board.material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        vec2 px=vec2(vMapUv.x,1.-vMapUv.y)*vec2(1702.,1276.);
        if(px.x>120.&&px.x<277.&&px.y>319.&&px.y<489.)px.x=95.;
        if(px.x>646.&&px.x<831.&&px.y>287.&&px.y<551.)px.x=628.;
        if(px.x>1228.&&px.x<1435.&&px.y>317.&&px.y<606.)px.x=1200.;
        diffuseColor*=texture2D(map,vec2(px.x/1702.,vMapUv.y));
      `)
    }
    function part(l,t,r,b,depth,finish,id,owner){
      const [left,top]=position(l,t),[right,bottom]=position(r,b)
      const mx=(left+right)/2,my=(top+bottom)/2,width=right-left,height=top-bottom
      const body=block([width,height,depth],[mx,my,z+depth/2],finish,id+' housing')
      if(owner)body.userData.owner=owner
      const contact=new T.Mesh(new T.PlaneGeometry(width*1.43,height*1.44),shade)
      contact.position.set(mx+.005,my-.01,z+.0002)
      scene.add(contact)
      const face=crop('board-hd',width,height,mx,my,z+depth+.0005,rectangle(l,t,r,b),id)
      if(owner)face.userData.owner=owner
    }
    const ivory=gradient([[0,'#b7b6a9'],[.48,'#c3c1b7'],[.51,'#9f9d92'],[.54,'#b0afa7'],[1,'#88877d']])
    const graphite=gradient([[0,'#242532'],[.14,'#1f222a'],[.84,'#131722'],[1,'#0f1116']])
    part(125,322,249,450,.061,ivory,'meter-single','meter-single')
    part(141,450,250,488,.046,metal,'single terminals','meter-single')
    part(652,290,823,502,.073,ivory,'meter-three-four','meter-three-four')
    part(663,502,820,551,.055,metal,'four-wire terminals','meter-three-four')
    part(1249,321,1431,554,.078,graphite,'meter-three-three','meter-three-three')
    part(1249,554,1405,605,.059,graphite,'three-wire terminals','meter-three-three')
    part(648,668,834,740,.038,metal,'terminal left')
    part(1245,668,1393,740,.038,metal,'terminal right')
    for(const [px,py] of [[353,532],[918,533],[1499,531]]){
      const [mx,my]=position(px,py)
      const knob=new T.Mesh(new T.CylinderGeometry(.029,.032,.026,32),solid(0x930e15))
      knob.rotation.x=Math.PI/2
      knob.position.set(mx,my,z+.014)
      scene.add(knob)
      occluders.push(knob)
      block([.011,.05,.018],[mx,my,z+.031],solid(0xb2181c)).rotation.z=-.12
    }
    block([1.82,.035,.47],[x,.99,-1.916],white,'demo shelf',true)
    block([1.77,.012,.026],[x,.966,-1.76],light)
    for(const dx of [-.69,.69]){
      block([.025,.036,.32],[x+dx,.95,-1.992],metal)
      block([.025,.2,.025],[x+dx,.87,-2.125],metal)
    }
    block([1.9,.23,.085],[-2.905,.115,-2.188],skirting)
    shadow(x,-2.14,1.83,.45)
  }

  function showcase(){
    const cx=-.25,width=3.4,front=-2.107
    block([width,2.86,.055],[cx,1.65,-2.3],white,'showcase back',true)
    const inner=gradient([[0,'#cdb998'],[.13,'#f4e7c9'],[1,'#d1c6ae']])
    const trim=solid(0xc6cec9)
    const led=glow(0xfff3cc)
    // Each row spans 3.4 m including the surround. Row heights match
    // the worktop and the margins around the meter board next door.
    for(const [y,h] of [[.69,.92],[1.765,.10],[2.72,.7]])
      block([width,h,.18],[cx,y,front-.09],white,'case rail',true)
    const bays=[
      [1.435,[
        [1,'main',[[141,322],[351,326],[138,502],[347,507]],false],
        [1,'main',[[394,326],[611,330],[389,512],[607,517]],true],
        [1,'main',[[617,331],[844,335],[612,517],[841,524]],false],
        [1,'main',[[850,337],[1083,341],[847,525],[1077,535]],true],
        [1,'right',[[738,341],[918,341],[738,495],[918,495]],false]
      ]],
      [2.095,[
        [2,'main',[[148,98],[584,100],[144,280],[582,286]],true],
        [1,'main',[[630,100],[846,100],[626,287],[841,290]],true],
        [2,'right',[[548,148],[916,150],[550,302],[917,304]],true]
      ]]
    ]
    for(const [y,row] of bays){
      let left=cx-width/2
      const postWidths=row.length===5?[.09,.10,.009,.009,.10,.09]:[.09,.10,.10,.09]
      const bayUnit=(width-postWidths.reduce((a,b)=>a+b))/5
      for(let i=0;i<=row.length;i++){
        const post=postWidths[i]
        block([post,.56,.18],[left+post/2,y,front-.09],post<.01?trim:white,'case divider')
        left+=post
        if(i===row.length)break
        const [span,key,corners,shelf]=row[i]
        const w=span*bayUnit,x=left+w/2
        const frame=crop('display-'+key,w,.56,x,y,front-.108,corners,'exhibit')
        frame.material.color.set(0xfffdf9)
        for(const side of [-1,1])block([.003,.56,.11],[x+side*(w/2-.002),y,front-.056],inner)
        block([w,.013,.11],[x,y-.276,front-.055],inner)
        block([w,.009,.11],[x,y+.276,front-.055],inner)
        block([w-.026,.006,.012],[x,y+.267,front-.02],led)
        if(shelf){
          block([w,.008,.1],[x,y+.004,front-.056],glass)
          block([w,.006,.006],[x,y+.004,front-.008],solid(0x66817a))
        }
        left+=w
      }
    }
    block([.635,.195,.025],[cx,2.57,front+.012],metal)
    crop('display-right',.621,.18,cx,2.57,front+.026,[[332,61],[505,65],[332,108],[505,113]],'Product Showcase')
    block([width,.23,.08],[cx,.115,-2.18],skirting)
    block([3.12,.28,.36],[cx,.14,-2.043],solid(0x959eaa),'recessed base',true)
    block([3.12,.025,.014],[cx,.235,-1.859],glow(0xb2caff))
    for(let i=-1;i<=1;i++){
      const x=cx+i*1.06
      block([1.054,.049,.455],[x,.922,-1.89],white,'counter',true)
      block([1.054,.63,.33],[x,.585,-1.964],wallMat,'cabinet',true)
      block([1.03,.012,.012],[x,.888,-1.738],led)
      block([1.03,.04,.032],[x,.845,-1.796],trim)
      shadow(x,-1.99,1.06,.45)
    }
  }
  // Adapt the measured overview meshes for eye-level viewing. Posters face into the room.
  function box(parent,size,pos,mat,name){
    let [x,y,z]=pos
    if(name==='floor'){
      block([8.3,.12,4.9],[0,-.064,0],solid(0xd8d4ce))
      return
    }
    if(name==='floor surface'){
      const floor=new Reflector(new T.PlaneGeometry(8.2,4.8),{textureWidth:512,textureHeight:320,multisample:0,color:0x888888})
      floor.rotation.x=-Math.PI/2
      floor.material.fragmentShader=floor.material.fragmentShader.replace('blendOverlay( base.rgb, color )','mix(vec3(0.68,0.68,0.655),base.rgb,0.19)')
      scene.add(floor)
      const grout=solid(0xb6b7b7)
      for(let i=-4;i<=4;i++)block([.003,.002,4.8],[i*.9,.001,0],grout)
      for(let i=-2;i<=2;i++)block([8.2,.002,.003],[0,.001,i*.9],grout)
      return
    }
    if(name==='short wall entrance'){
      block([.1,3.5,4.8],[4.13,1.75,0],wallMat,name,true)
      return
    }
    if(name==='short wall left'||name==='display wall back edge'){
      block(size,pos,mat,name,true)
      return
    }
    if(name.startsWith('lightbox frame')){
      block([.60,1.20,.14],[x,1.995,2.24],chrome,name)
      block([.548,1.148,.01],[x,1.995,2.165],light)
      return
    }
    if(name.startsWith('glass case')){
      shadow(x,z,.67,.68)
      block([.56,.8,.56],[x,.45,z],white,name,true)
      block([.6,.2,.6],[x,.95,z],glass)
      for(const h of [.85,1.06])block([.6,.018,.6],[x,h,z],h>1?glass:solid(0xa6b6b6))
      for(const s of [-.296,.296]){
        block([.6,.009,.008],[x,1.06,z+s],metal)
        block([.008,.009,.6],[x+s,1.06,z],metal)
      }
      for(const dx of [-.29,.29])for(const dz of [-.29,.29])block([.009,.2,.009],[x+dx,.95,z+dz],metal)
      block([.49,.012,.48],[x,.87,z],light)
      return
    }
    if(name==='case plinth')return block([.58,.09,.58],[x,.05,z],metal)
    if(name==='electrical demo board')return demoBoard(x)
    if(name==='showcase bay'&&x===0)return showcase()
    if(name==='certificate wall'){
      block([2.25,2.81,.19],[2.57,1.66,-2.23],white,name,true)
      for(const [tex,cx] of [['honor',2.065],['about',3.075]]){
        block([.88,1.16,.08],[cx,1.78,-2.09],chrome,'certificate frame',true)
        block([.828,1.108,.006],[cx,1.78,-2.05],light)
        photo(tex,.80,1.08,cx,1.78,-2.046)
      }
      block([2.25,.22,.08],[2.57,.13,-2.2],skirting)
      return
    }
  }
  createLayout({room:scene,walls:scene,box,label:()=>{},solid,glow,glass,wallMat,
    poster:(i,x)=>photo('product'+(i+1),.52,1.12,x,1.995,2.157,Math.PI,'product lightbox '+(i+1))})
  block([8.2,3.5,.12],[0,1.75,2.4],wallMat,'product wall',true)
  buildBrandWall({scene,block,solid,glow})
  block([8.3,.12,4.9],[0,3.55,0],white,'ceiling')
  block([7.22,.04,2.57],[0,3.46,0],dark)
  for(let i=-24;i<=24;i++)block([.012,.063,2.57],[i*.15,3.4,0],solid(0x485059))
  for(let i=-8;i<=8;i++)block([7.22,.06,.012],[0,3.4,i*.15],solid(0x485059))
  for(const side of [-1,1]){
    block([8.1,.23,1],[0,3.32,side*1.79],white)
    block([8.08,.32,.02],[0,3.14,side*2.313],strip)
    block([8.08,.067,.16],[0,2.995,side*2.25],white)
    for(let i=-5;i<=5;i++){
      const lamp=new T.Mesh(new T.CylinderGeometry(.069,.069,.018,20),light)
      lamp.position.set(i*.68,3.2,side*1.66)
      scene.add(lamp)
    }
    for(let i=-5;i<=5;i++)block([.006,2.97,.012],[i*.74+.37,1.49,side*2.33],metal)
  }
  scene.add(new T.HemisphereLight(0xf5faff,0xc0c7d4,2.15))
  const key=new T.DirectionalLight(0xfff5e2,1.16)
  key.position.set(3,6,2)
  scene.add(key)
  for(const [x,z,c,power] of [[-2.85,-1.24,0xfff4e2,2.05],[.1,-1.39,0xffecd0,1.68],[-3.07,0,0xf6f7ff,1.1],[1,1,0xdfecff,2.1]]){
    const lamp=new T.PointLight(c,power,3)
    lamp.position.set(x,2.72,z)
    scene.add(lamp)
  }
  scene.updateMatrixWorld(true)
  return {scene,occluders,bounds:solids.map(m=>new T.Box3().setFromObject(m))}
}
