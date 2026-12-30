import * as THREE from 'three';
import { Viewer } from '/splats.js';

const $ = id=>document.getElementById(id);
async function openScene(){
  const views = await (await fetch('/cameras.json')).json();
  // Convert COLMAP's +Z forward, +Y down to the Three.js camera convention.
  const trajectory = views.filter(v=>v.name.startsWith('v1/')).map(v=>{
    const m = new THREE.Matrix4().set(...v.matrix.flat()).invert().scale(new THREE.Vector3(1,-1,-1));
    return {pos:new THREE.Vector3().setFromMatrixPosition(m),q:new THREE.Quaternion().setFromRotationMatrix(m)};
  });
  const range = $('path');
  range.max = trajectory.length-1;
  range.step = '.01';
  const origin = Math.floor(trajectory.length*.46);
  range.value = origin;
  let at = origin, goal = origin, yaw=0, pitch=0, zoom=1;
  const cam = new THREE.PerspectiveCamera(45,innerWidth/innerHeight,.025,200);
  const root = $('view');
  function pose(){
    const a = Math.floor(at), b = Math.min(a+1,trajectory.length-1);
    cam.position.lerpVectors(trajectory[a].pos,trajectory[b].pos,at-a);
    cam.quaternion.slerpQuaternions(trajectory[a].q,trajectory[b].q,at-a);
    cam.rotateY(yaw);
    cam.rotateX(pitch);
    cam.aspect = innerWidth/innerHeight;
    cam.fov = Math.min(57,360/Math.PI*Math.atan(.55/cam.aspect))/zoom;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    $('count').textContent = (Math.round(at)+1)+' / '+trajectory.length;
  }
  pose();
  const viewer = new Viewer({rootElement:root,camera:cam,useBuiltInControls:false,
    sharedMemoryForWorkers:false,gpuAcceleratedSort:false,ignoreDevicePixelRatio:true,
    showControlPlane:false,sceneRevealMode:2});
  await viewer.addSplatScene('/scene.splat',{showLoadingUI:false,splatAlphaRemovalThreshold:3});
  viewer.start();
  $('status').hidden=true;
  const exposure = $('exposure');
  const exposureValue = $('exposureValue');
  function setExposure(value){
    const v = Number(value);
    root.style.filter = `brightness(${v}) contrast(1.03) saturate(1.04)`;
    exposureValue.value = `${Math.round(v*100)}%`;
    exposureValue.textContent = `${Math.round(v*100)}%`;
  }
  exposure.oninput = () => setExposure(exposure.value);
  setExposure(exposure.value);
  const clamp = THREE.MathUtils.clamp;
  const changeZoom = factor=>{zoom=clamp(zoom*factor,.85,2.1);pose()};
  let moving=false;
  function tick(){
    at += (goal-at)*.15;
    moving = Math.abs(at-goal)>.003;
    if(!moving)at=goal;
    pose();
    if(moving)requestAnimationFrame(tick);
  }
  function move(i){
    range.value=goal=clamp(i,0,trajectory.length-1);
    if(!moving)tick();
  }
  let playing = false;
  function setPlaying(value){
    playing = value;
    $('play').classList.toggle('active',playing);
    $('play').setAttribute('aria-pressed',String(playing));
    $('play').textContent = playing ? '⏸ 暂停' : '▶ 导览';
    if(playing) playFrame();
  }
  function playFrame(){
    if(!playing)return;
    const next = Math.min(trajectory.length-1, goal + .035);
    move(next);
    if(next >= trajectory.length-1){setPlaying(false);return;}
    requestAnimationFrame(playFrame);
  }
  range.oninput=()=>{setPlaying(false);move(+range.value)};
  $('play').onclick=()=>setPlaying(!playing);
  $('next').onclick=()=>move(goal+4);
  $('prev').onclick=()=>move(goal-4);
  $('home').onclick=()=>{yaw=pitch=0;zoom=1;move(origin)};
  $('plus').onclick=()=>changeZoom(1.2);
  $('minus').onclick=()=>changeZoom(1/1.2);
  if(!document.fullscreenEnabled)$('full').hidden=true;
  $('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
  document.onfullscreenchange=()=>$('full').textContent=document.fullscreenElement?'退出全屏':'全屏';
  const fingers=new Map();
  const gap=()=>{const [a,b]=[...fingers.values()];return Math.hypot(a.x-b.x,a.y-b.y)};
  root.onpointerdown=e=>{root.setPointerCapture(e.pointerId); fingers.set(e.pointerId,e)};
  root.onlostpointercapture=root.onpointercancel=root.onpointerup=e=>fingers.delete(e.pointerId);
  root.onpointermove=e=>{
    const old=fingers.get(e.pointerId);
    if(!old)return;
    const prev=fingers.size===2?gap():0;
    fingers.set(e.pointerId,e);
    if(prev>1)return changeZoom(gap()/prev);
    yaw=clamp(yaw+(e.x-old.x)*.002/zoom,-.47,.47);
    pitch=clamp(pitch+(e.y-old.y)*.002/zoom,-.36,.36);
    pose();
  };
  root.addEventListener('wheel',e=>{e.preventDefault();changeZoom(Math.exp(-e.deltaY*.001))},{passive:false});
  window.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'){e.preventDefault();setPlaying(false);move(goal+1)}
    if(e.key==='ArrowLeft'){e.preventDefault();setPlaying(false);move(goal-1)}
    if(e.key===' '){e.preventDefault();setPlaying(!playing)}
  });
  window.addEventListener('resize',pose);
}
openScene().catch(e=>{$('status').textContent='实景加载失败 · '+e.message;console.error(e)});
