import * as T from 'three';
import {OrbitControls} from '/orbit.js';
import {PLYLoader} from '/ply.js';

const $ = id => document.getElementById(id);
async function init() {
  const clips = await (await fetch('/analysis.json')).json();
  for (const [id,c] of Object.entries(clips)) {
    const link = document.createElement('a');
    link.href = '/' + id + '.jpg';
    link.textContent = id.toUpperCase() + ' · ' + c.duration.toFixed(1) + ' 秒';
    link.target = '_blank';
    $('links').append(link);
  }
  const data = await (await fetch('/sfm.json')).json();
  $('note').textContent = '已定位 ' + data.unique_registered + ' / ' + data.inputs + ' 帧　·　' + data.models.length + ' 个独立片段';
  if (!data.models.length) throw Error('未生成稀疏模型');
  const positions = (await (await fetch('/poses.csv')).text()).trim().split(/\r?\n/).slice(1).map(x=>x.split(','));
  const frame = $('frame'), picker = $('models');
  const renderer = new T.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setClearColor(0x080c11);
  frame.append(renderer.domElement);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(48,1,.005,300);
  const controls = new OrbitControls(camera,renderer.domElement);
  controls.maxDistance = 80;
  function draw() { renderer.render(scene,camera); }
  controls.addEventListener('change',draw);
  new ResizeObserver(()=>{
    camera.aspect = frame.clientWidth/frame.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(frame.clientWidth,frame.clientHeight,false);
    draw();
  }).observe(frame);
  const loader = new PLYLoader();
  let cameras, distance;
  function reset(top=false) {
    controls.target.set(0,0,0);
    camera.position.set(...(top ? [0,distance,.001] : [0,.08*distance,distance]));
    controls.update();
    draw();
  }
  async function select() {
    const id = +picker.value, model = data.models.find(m=>m.id===id);
    $('status').textContent = '读取 PLY…';
    const geo = await loader.loadAsync('/'+data.folder+'/'+id+'.ply');
    if (id !== +picker.value) { geo.dispose(); return; }
    if (geo.attributes.position.count !== model.points) throw Error('点数与记录不符');
    for (const child of [...scene.children]) {
      child.geometry.dispose();
      child.material.dispose();
      scene.remove(child);
    }
    const up = new T.Vector3(...model.up).normalize();
    const z = new T.Vector3(...model.forward).normalize().negate();
    const x = new T.Vector3().crossVectors(up,z).normalize();
    z.crossVectors(x,up);
    const rotation = new T.Matrix4().makeBasis(x,up,z).transpose();
    geo.applyMatrix4(rotation);
    const pts = geo.attributes.position;
    const bounds = [0,1,2].map(k=>{
      const a = Array.from({length:pts.count},(_,i)=>pts.array[i*3+k]).sort((a,b)=>a-b);
      return [a[Math.floor(a.length*.02)],a[Math.ceil(a.length*.98)-1]];
    });
    const center = new T.Vector3(...bounds.map(([a,b])=>(a+b)/2));
    const [w,h,d] = bounds.map(([a,b])=>b-a);
    const scale = 2/Math.max(w,h,d,1e-5);
    distance = Math.max(1.2,scale*(Math.max(w/camera.aspect,h)*1.35+d*.55));
    geo.translate(-center.x,-center.y,-center.z).scale(scale,scale,scale);
    const cloud = new T.Points(geo,new T.PointsMaterial({size:3, sizeAttenuation:false,vertexColors:true}));
    scene.add(cloud);
    const centers = positions.filter(row=>+row[0]===id).map(row=>
      new T.Vector3(...row.slice(2).map(Number)).applyMatrix4(rotation).sub(center).multiplyScalar(scale));
    cameras = new T.Points(new T.BufferGeometry().setFromPoints(centers),
      new T.PointsMaterial({size:6,sizeAttenuation:false,color:0x60fbd5,depthTest:false}));
    cameras.visible = $('poses').getAttribute('aria-pressed')==='true';
    scene.add(cameras);
    $('stats').innerHTML = [['三维点',model.points.toLocaleString()],['注册帧',model.images],
      ['平均重投影误差',model.error_px.toFixed(2)+' px'],['平均观测次数',model.mean_track.toFixed(1)]]
      .map(([k,v])=>'<span>'+k+'<b>'+v+'</b></span>').join('');
    $('status').textContent = model.points < 100 ? '点数极少，几何结果不可靠' : '实测稀疏点云 · 无表面贴图';
    reset();
    frame.dataset.model = id;
  }
  for (const m of data.models) picker.add(new Option('片段 '+String(m.id+1).padStart(2,'0')+' · '+Object.keys(m.by_clip).sort().join(' + '),m.id));
  picker.onchange = ()=>select().catch(fail);
  $('top').onclick = ()=>reset(true);
  $('reset').onclick = ()=>reset();
  $('poses').onclick = ()=>{
    if (cameras) {
      cameras.visible = !cameras.visible;
      $('poses').setAttribute('aria-pressed', String(cameras.visible));
      draw();
    }
  };
  if (!document.fullscreenEnabled) $('full').hidden = true;
  $('full').onclick = ()=>document.fullscreenElement ? document.exitFullscreen() : document.querySelector('section').requestFullscreen();
  document.onfullscreenchange = ()=>$('full').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
  await select();
}
function fail(e) { $('status').textContent = '无法加载点云 · '+e.message; console.error(e); }
init().catch(fail);
