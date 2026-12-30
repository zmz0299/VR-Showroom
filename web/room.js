import * as T from 'three';
import {OrbitControls} from '/orbit.js';

// The overview and first-person viewer use the same measured geometry and mesh names.
if (document.getElementById('scene')) startOverview();

function startOverview(){
const $ = id => document.getElementById(id);
const scene = new T.Scene();
scene.background = new T.Color(0x081216);
scene.fog = new T.Fog(0x081216, 20, 38);
const camera = new T.PerspectiveCamera(42, innerWidth/innerHeight, .05, 60);
const renderer = new T.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
document.getElementById('scene').append(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = .08;
controls.minDistance = 5;
controls.maxDistance = 20;
controls.maxPolarAngle = Math.PI*.49;

scene.add(new T.HemisphereLight(0xdff4ff, 0x263139, 2.25));
const key = new T.DirectionalLight(0xffffff, 2.2);
key.position.set(-5,10,8);
key.castShadow = true;
scene.add(key);

const room = new T.Group();
const walls = new T.Group();
const pathGroup = new T.Group();
scene.add(room, walls, pathGroup);

const solid = color => new T.MeshStandardMaterial({color, roughness:.78, metalness:.06});
const glow = color => new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:.48, roughness:.6});
const glass = new T.MeshPhysicalMaterial({color:0x9bd9e1, roughness:.08, metalness:.12, transmission:.25, transparent:true, opacity:.42});
const wallMat = new T.MeshStandardMaterial({color:0xb8c6c5, roughness:1, transparent:true, opacity:.22, side:T.DoubleSide});

function box(parent,size,position,material,name=''){
  const mesh = new T.Mesh(new T.BoxGeometry(...size),material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}
function label(text,position,color='#e7ffff',scale=1){
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.font = '600 34px Microsoft YaHei, Segoe UI, sans-serif';
  ctx.fillStyle = color; ctx.shadowColor = '#001014'; ctx.shadowBlur = 8;
  ctx.fillText(text,18,58);
  const sprite = new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthTest:false}));
  sprite.position.set(...position);
  sprite.scale.set(3.1*scale,.47*scale,1);
  room.add(sprite);
  return sprite;
}

const textureLoader = new T.TextureLoader();
function poster(i,x){
  const texture = textureLoader.load(`/photo/${i+1}.jpg`);
  texture.colorSpace = T.SRGBColorSpace;
  const photo = new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
  photo.scale.set(.52,1.12,1);
  photo.position.set(x,2.42,2.41);
  photo.renderOrder = 10;
  room.add(photo);
}
createLayout({room,walls,box,label,poster,solid,glow,glass,wallMat});

buildRoute({pathGroup,label});
  function reset(top=false){
    controls.target.set(0,1,0);
    camera.position.set(...(top?[0,10,.01]:[9.5,6.8,9.5]));
    controls.update();
  }
  reset();
  $('home').onclick=()=>reset(false);
  $('top').onclick=()=>reset(true);
  for (const [id, group, name] of [['path',pathGroup,'路线'],['walls',walls,'墙体']]){
    $(id).onclick=()=>{
      group.visible=!group.visible;
      $(id).setAttribute('aria-pressed',String(group.visible));
      $(id).textContent=(group.visible?'隐藏':'显示')+name;
    };
  }
  addEventListener('resize',()=>{
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
  });
  renderer.setAnimationLoop(()=>{
    controls.update();
    renderer.render(scene,camera);
  });
}

export function createLayout({room,walls,box,label,poster,solid,glow,glass,wallMat}){
// Dimensions follow the annotated plan: 8.2m x 4.8m, clear height 3.5m.
box(walls,[8.2,.12,4.8],[0,0,0],solid(0x27343a),'floor');
box(walls,[8.2,3.5,.12],[0,1.75,-2.4],wallMat,'display wall back edge');
box(walls,[.12,3.5,4.8],[-4.1,1.75,0],wallMat,'short wall left');
box(walls,[.12,3.5,4.8],[4.1,1.75,0],wallMat,'short wall entrance');
box(room,[7.95,.025,4.55],[0,.08,0],solid(0xb8c1bd),'floor surface');

// Ten 0.6m glass cases and ten 0.6m light boxes along the long wall.
const productX = Array.from({length:10},(_,i)=>-3.3+i*.74);
for (let i=0;i<productX.length;i++){
  const x = productX[i];
  box(room,[.6,.12,.4],[x,2.42,2.18],glow(0x79d8e9),'product lightbox '+(i+1));
  box(room,[.6,1.2,.4],[x,2.42,2.18],solid(0xeaf6f2),'lightbox frame '+(i+1));
  poster(i,x);
  box(room,[.6,1.05,.6],[x,.525,1.92],glass,'glass case '+(i+1));
  box(room,[.68,.12,.68],[x,.12,1.92],solid(0x71858a),'case plinth');
}
label('10组展台 · 单个0.6m × 0.6m × 1.05m',[0,3.25,2.16],'#a8f6ff',.72);

// The opposite wall uses the measured 1.6m demo board and 2.9m showcase.
box(room,[1.6,1.1,.4],[-2.9,.55,-2.18],solid(0xf0f1e7),'electrical demo board');
box(room,[1.65,.08,.42],[-2.9,.98,-1.96],glow(0x4b9cff),'demo light strip');
label('演示台 1.6m × 1.1m',[-2.9,1.48,-2.05],'#ffffff',.58);

for (const x of [-1.0,0,1.0]){
  box(room,[.86,1.1,.4],[x,.55,-2.18],solid(0xe6e6dc),'showcase bay');
  for (const y of [.34,.68,1.02]) box(room,[.78,.025,.32],[x,y,-1.94],glass,'showcase shelf');
}
label('Product Showcase 2.9m × 0.4m × 1.1m',[-.35,1.48,-2.04],'#ffd38a',.48);

box(room,[1.25,1.1,.4],[2.65,.55,-2.18],solid(0xd89542),'certificate wall');
for (let i=0;i<6;i++) box(room,[.28,.25,.035],[2.2+(i%3)*.42,.58+Math.floor(i/3)*.38,-1.95],solid(0xf4e5c9),'certificate');
label('证书墙',[2.65,1.48,-2.04],'#ffd38a',.56);

}

function buildRoute({pathGroup,label}){
// Route: enter through the short side, follow the long product wall, then cross to the opposite displays.
const route = [
  [3.2,1.35,0],[3.0,1.35,1.05],[2.25,1.35,1.05],[1.3,1.35,1.05],
  [.4,1.35,1.05],[-.5,1.35,1.05],[-1.4,1.35,1.05],[-2.3,1.35,1.05],
  [-3.15,1.35,1.05],[-3.15,1.35,-.1],[-2.1,1.35,-1.1],[-.8,1.35,-1.1],
  [.8,1.35,-1.1],[2.3,1.35,-1.1]
].map(p=>new T.Vector3(...p));
const line = new T.Line(new T.BufferGeometry().setFromPoints(route),new T.LineBasicMaterial({color:0x70f0d5,transparent:true,opacity:.9}));
pathGroup.add(line);
route.forEach((p,i)=>{
  const marker = new T.Mesh(new T.SphereGeometry(.12,16,10),new T.MeshBasicMaterial({color:0x70f0d5}));
  marker.position.copy(p); pathGroup.add(marker);
  label(String(i+1),[p.x,p.y+.22,p.z],'#70f0d5',.38);
});

}
