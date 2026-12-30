import * as T from 'three'

// Sign drawing in local coordinates, origin at the upper left. Keep the relief
// and the soft cast shadow registered even when the sign is resized.
function signDrawing(){
  const shapes=[]
  function glyph(x,outline,...holes){
    function path(points){
      return points.map(([u,v])=>new T.Vector2(x+u,-v))
    }
    const shape=new T.Shape(path(outline))
    shape.holes=holes.map(h=>new T.Path(path(h)))
    shapes.push(shape)
  }
  const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
  const bracket=[[110,0],[110,7]]
  for(let i=0;i<=36;i++){
    const a=Math.PI*i/36
    bracket.push([87-49*Math.sin(a),58-51*Math.cos(a)])
  }
  bracket.push([110,109],[110,116],[6,116],[2,114],[0,110],[0,6],[2,2],[6,0])
  glyph(0,bracket)
  glyph(0,bracket.map(([x,y])=>[246-x,y]))
  // Slanted KHPEC monogram.
  function letter(x,outline,...holes){
    const italic=path=>path.map(([u,v])=>[.865*(u+(40-v)*.16),v+38])
    glyph(x,italic(outline),...holes.map(italic))
  }
  letter(50,[[0,0],[15,0],[15,3],[12,4],[12,18],[23,4],[19,3],[19,0],[32,0],[32,3],[28,4],[19,15],[29,36],[32,37],[32,40],[16,40],[16,37],[19,36],[12,21],[12,36],[15,37],[15,40],[0,40],[0,37],[3,36],[3,4],[0,3]])
  letter(80,[[0,0],[15,0],[15,3],[12,4],[12,17],[21,17],[21,4],[18,3],[18,0],[33,0],[33,3],[30,4],[30,36],[33,37],[33,40],[18,40],[18,37],[21,36],[21,21],[12,21],[12,36],[15,37],[15,40],[0,40],[0,37],[3,36],[3,4],[0,3]])
  letter(111,[[0,0],[18,0],[24,1],[28,5],[29,11],[28,17],[24,21],[18,23],[12,23],[12,36],[16,37],[16,40],[0,40],[0,37],[3,36],[3,4],[0,3]],[[12,4],[16,4],[19,6],[20,11],[19,17],[16,19],[12,19]])
  letter(139,[[0,0],[26,0],[26,11],[23,11],[21,6],[18,4],[12,4],[12,17],[16,17],[18,12],[20,12],[20,26],[18,26],[16,21],[12,21],[12,36],[19,36],[23,33],[25,28],[28,28],[27,40],[0,40],[0,37],[3,36],[3,4],[0,3]])
  letter(166,[[25,0],[27,0],[27,13],[24,13],[21,6],[17,4],[13,6],[11,12],[11,28],[13,34],[17,36],[21,34],[25,27],[28,28],[26,35],[22,39],[16,41],[9,39],[4,35],[1,28],[0,20],[1,12],[4,5],[9,1],[16,-1],[23,2]])
  // 科荟电器 — condensed strokes from the wall lettering.
  glyph(266,[[0,4],[37,0],[37,13],[25,15],[25,29],[37,29],[37,43],[25,43],[25,115],[12,115],[12,43],[0,43],[0,29],[12,29],[12,16],[0,17]])
  glyph(266,rect(0,50,8,56))
  glyph(266,rect(29,50,8,49))
  glyph(266,[[55,1],[68,1],[68,77],[72,77],[72,90],[68,90],[68,115],[55,115],[55,90],[40,90],[40,77],[55,77]])
  for(const y of [6,42])glyph(266,[[39,y],[50,y],[53,y+28],[42,y+28]])
  glyph(347,[[0,6],[12,6],[12,0],[25,0],[25,6],[47,6],[47,0],[60,0],[60,6],[72,6],[72,18],[60,18],[60,24],[47,24],[47,18],[25,18],[25,24],[12,24],[12,18],[0,18]])
  glyph(347,[[0,40],[26,28],[46,28],[72,40],[72,52],[63,49],[63,60],[9,60],[9,49],[0,52]],[[13,48],[33,39],[39,39],[59,48]])
  glyph(347,[[0,67],[72,67],[72,80],[32,80],[20,100],[53,100],[47,87],[62,87],[73,113],[1,114],[1,102],[16,80],[0,80]])
  glyph(429,[[1,14],[28,14],[28,0],[42,0],[42,14],[69,14],[69,86],[42,86],[42,101],[59,101],[59,92],[72,92],[72,109],[67,114],[33,114],[28,109],[28,86],[1,86]],rect(14,27,14,16),rect(42,27,14,16),rect(14,56,14,17),rect(42,56,14,17))
  for(const x of [511,552])for(const y of [1,76])glyph(x,rect(0,y,30,38),rect(11,y+11,8,16))
  glyph(511,[[0,48],[27,48],[28,42],[43,42],[42,48],[71,48],[71,59],[54,59],[71,65],[71,73],[54,73],[35,63],[17,73],[0,73],[0,65],[16,59],[0,59]])
  return shapes
}

export function buildBrandWall({scene,block,solid,glow}){
  const width=3.68,height=3.16,scale=.004,center=1.95
  const shapes=signDrawing()
  const canvas=document.createElement('canvas')
  canvas.width=1536
  canvas.height=1320
  const g=canvas.getContext('2d')
  g.fillStyle='#ffffff'
  g.fillRect(0,0,canvas.width,canvas.height)
  g.translate(canvas.width/2,canvas.height*(1-center/height))
  g.scale(scale*canvas.width/width,-scale*canvas.height/height)
  g.translate(-291,58)
  g.beginPath()
  for(const s of shapes)for(const p of [s,...s.holes]){
    p.getPoints().forEach(({x,y},i)=>i?g.lineTo(x,y):g.moveTo(x,y))
    g.closePath()
  }
  g.fillStyle='#7e8797'
  for(const [blur,y] of [[19,9],[5,3]]){
    g.shadowColor='rgba(30,43,64,0.49)'
    g.shadowBlur=blur
    g.shadowOffsetY=y
    g.shadowOffsetX=2
    g.fill('evenodd')
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  const plaster=new T.MeshBasicMaterial({map})
  // Shallow, staggered waves with indirect blue light in the edge reveals.
  plaster.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 p=vMapUv;
      float x=p.x*2.-1., y=p.y;
      float wave=6.283185*(y*57.+.18*sin(18.*x+22.*y)+.09*sin(9.*x-32.*y));
      float relief=sin(wave)+.42*sin(2.*wave-.6);
      float edge=exp(-24.*(1.-abs(x)));
      float wash=exp(-4.*(1.-y))*pow(.5+.5*cos(x*10.),2.);
      vec3 c=vec3(.79,.78,.746)+.105*wash-.09*x*x-.18*pow(1.-y,3.);
      c+=vec3(-.23,-.14,.24)*edge+.046*relief;
      diffuseColor.rgb*=c;
    `)
  }
  const wall=block([width,height,.13],[-3.96,height/2,0],plaster,'brand wall',true)
  wall.rotation.y=Math.PI/2
  const letters=new T.ExtrudeGeometry(shapes,{depth:7,bevelThickness:.8,bevelSize:.65,bevelSegments:3})
  const face=new T.MeshStandardMaterial({color:0x174ec2,emissive:0x062375,roughness:.37,metalness:.15})
  const logo=new T.Mesh(letters,[face,solid(0x0c337f)])
  logo.scale.setScalar(scale)
  logo.rotation.y=Math.PI/2
  logo.position.set(-3.891,center+58*scale,291*scale)
  logo.name='KHPEC relief'
  scene.add(logo)
  for(const side of [-1,1]){
    block([.07,height,.025],[-3.927,height/2,side*1.85],glow(0xb9d5ff))
    block([.21,height,.54],[-3.95,height/2,side*2.13],solid(0xe9e8e5),'corner return',true)
  }
  block([.042,.067,width],[-3.876,.034,0],solid(0xbcc2c6))
  block([.31,.36,4.8],[-3.94,3.335,0],solid(0xf7f6f3))
  block([.065,.012,3.68],[-3.839,3.15,0],glow(0xfff9ea))
}
