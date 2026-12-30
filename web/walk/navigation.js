import * as T from 'three'

// Match the demo board and shelf framing in the 1920 × 919 reference.
export const entrance=[-2.779,1.61,-.265]
export const entranceView={pitch:-.1642,yaw:0}
const radius=.19
export function canStand(p,bounds){
  return !bounds.some(b=>{
    const dx=p.x-T.MathUtils.clamp(p.x,b.min.x,b.max.x)
    const dz=p.z-T.MathUtils.clamp(p.z,b.min.z,b.max.z)
    return dx*dx+dz*dz<radius*radius
  })
}
export function move(p,yaw,forward,right,dt,bounds){
  const speed=1.4/Math.max(1,Math.hypot(forward,right))
  const n=Math.max(1,Math.ceil(dt*speed/.045))
  const x=(right*Math.cos(yaw)-forward*Math.sin(yaw))*speed*dt/n
  const z=(-right*Math.sin(yaw)-forward*Math.cos(yaw))*speed*dt/n
  for(let i=0;i<n;i++){
    p.x+=x
    if(!canStand(p,bounds))p.x-=x
    p.z+=z
    if(!canStand(p,bounds))p.z-=z
  }
}

export function createPicker(world,devices){
  const ray=new T.Raycaster()
  const targets=new Map()
  const meshes=world.occluders.slice()
  for(const device of devices){
    if(device.region){
      const m=new T.Mesh(new T.BoxGeometry(...device.region.size),new T.MeshBasicMaterial({side:T.DoubleSide}))
      m.position.set(...device.region.center)
      m.updateMatrixWorld()
      meshes.push(m)
      targets.set(m,device)
    }else{
      const matches=meshes.filter(m=>m.name===device.object)
      if(matches.length!==1)throw Error('设备对象缺失或名称重复：'+device.object)
      targets.set(matches[0],device)
      for(const m of meshes)if(m.userData.owner===device.object)targets.set(m,device)
    }
  }
  ray.far=Math.max(0,...devices.map(d=>d.distance))
  return (camera,point={x:0,y:0})=>{
    camera.updateMatrixWorld()
    ray.setFromCamera(point,camera)
    const hit=ray.intersectObjects(meshes,false)[0]
    const device=targets.get(hit?.object)
    return device&&hit.distance<=device.distance?device:null
  }
}
