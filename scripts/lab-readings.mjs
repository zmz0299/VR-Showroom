import {allowPreview,observerGet} from './lab-camera.mjs'

const deviceId='CAL-DF6373'
const fields=['ua','ia','pa','ub','ib','pb','uc','ic','pc','freq','error1']
const historyLimit=10

// Only publish the display fields. Commands also contain meter addresses, operator
// identities and session data, and /measurements currently contains mock samples.
export function samples(commands,previous=[]){
  const rows=[...previous]
  for(const cmd of commands){
    if(cmd.device_id!==deviceId||cmd.status!=='COMPLETED'||cmd.result?.simulation!==false)continue
    const data=cmd.result.readback
    const realtime=cmd.action==='gdw_realtime_read'
    if(!realtime&&cmd.action!=='gdw_pulse_error_read')continue
    const groups=realtime?[data]:data?.groups
    if(!Array.isArray(groups)||!Number.isFinite(cmd.created_at))continue
    for(const group of groups){
      const time=group?.data_time
      if(typeof time!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time))continue
      const stamp=Date.parse(time.replace(' ','T')+'+08:00')/1000
      if(!Number.isFinite(stamp))continue
      const values=fields.map(key=>group[key])
      if(!values.every(n=>typeof n==='number'?Number.isFinite(n):
        typeof n==='string'&&/^[+-]?\d{1,12}(\.\d{1,8})?$/.test(n)))continue
      const numbers=values.map(Number)
      rows.push({time,stamp,requested:cmd.created_at,kind:realtime?'realtime':'pulse',
        phases:[numbers.slice(0,3),numbers.slice(3,6),numbers.slice(6,9)],
        frequency:numbers[9],error:numbers[10]})
    }
  }
  const recent=[]
  for(const row of rows.sort((a,b)=>b.requested-a.requested||b.stamp-a.stamp)){
    if(!recent.some(r=>r.time===row.time&&r.kind===row.kind))recent.push(row)
    if(recent.length===historyLimit)break
  }
  return recent
}

function sourceOutput(state,now){
  if(state.localOutput!==undefined)
    return state.localOutput?measuredOutput(state.localOutput,now):{status:'offline'}
  const sources=state.devices.filter(d=>d.lab_id==='LAB-001'&&d.kind==='source'&&d.driver==='three_phase_source')
  if(!sources.length)return {status:'unconfigured'}
  if(sources.length>1)return {status:'ambiguous'}
  const [device]=sources
  if(!state.agent_online)return {status:'disconnected'}
  if(device.simulation!==false)return {status:'unconfigured'}
  if(device.fault)return {status:'fault'}
  if(!device.online)return {status:'offline'}
  // Only 05 responses carry measured powers. readback also contains setpoints.
  return measuredOutput(device.actual_output,now)
}

function measuredOutput(data,now){
  if(!data)return {status:'waiting'}
  if(!Number.isFinite(data.sampled_at)||Math.abs(now-data.sampled_at)>5||data.sampled_at>now+2)
    return {status:'stale'}
  const liveMs=Math.floor(1000*(5-Math.max(0,now-data.sampled_at)))
  if(liveMs<=0)return {status:'stale'}
  const columns=[data.voltage,data.current,data.active_power,data.reactive_power]
  const numeric=v=>typeof v==='number'?Number.isFinite(v):
    typeof v==='string'&&/^[+-]?\d{1,8}(\.\d{1,4})?$/.test(v)
  if(typeof data.complete!=='boolean'||!numeric(data.total_active_power)||
    !columns.every(col=>Array.isArray(col)&&col.length===3&&col.every(numeric)))return {status:'invalid'}
  const angles=['ua_ia','ub_ib','uc_ic'].map(key=>data.angles?.[key])
  return {status:'online',liveMs,sampledAt:data.sampled_at,complete:data.complete,
    ...(angles.every(numeric)?{angles:angles.map(Number)}:{}),
    phases:[0,1,2].map(i=>columns.map(col=>Number(col[i]))),totalActive:Number(data.total_active_power)}
}

export function displayState(state,rows,now=Date.now()/1000){
  const source=sourceOutput(state,now)
  const device=state.devices.find(d=>d.lab_id==='LAB-001'&&d.id===deviceId&&
    d.kind==='calibrator'&&d.driver==='gdw12335')
  const mismatch=device?.device_info?.device_model&&device.device_info.device_model!=='DF6373'
  if(!device||mismatch||device.simulation===true)return {status:'unbound',records:[],source}
  const status=!state.agent_online?'disconnected':device.fault?'fault':
    device.online&&device.simulation===false?'online':'offline'
  const records=rows.map(({time,kind,phases,frequency,error,stamp,requested},i)=>{
    // Both clocks must be fresh. Re-reading an old instrument buffer is not a live sample.
    const age=now-Math.min(stamp,requested)
    const live=i===0&&kind==='realtime'&&status==='online'&&
      Math.max(stamp,requested)<=now+2&&age<8
    return {time,kind,phases,frequency,error,liveMs:live?Math.floor((8-age)*1000):0}
  })
  return {status,records,source}
}

async function read(path){
  const res=await observerGet(path,AbortSignal.timeout(4000))
  if(!res.ok){
    await res.body?.cancel()
    throw Error('Lab unavailable')
  }
  return res.json()
}

// One in-flight read per showroom, independent of the number of viewers.
let pending,expires=0,history=[],lastRead=0
export async function readLocalOutput(state,reader){
  if(!reader)return
  const sources=state.devices.filter(d=>d.lab_id==='LAB-001'&&d.kind==='source')
  // Yield the serial connection as soon as the lab takes over the real source.
  if(!state.agent_online||state.estop||sources.length!==1||sources[0].driver!=='mock'||
    sources[0].id!=='SRC-001'||sources[0].simulation!==true){
    reader.close()
    return
  }
  return reader.read()
}

async function refresh(reader){
  // Seed from 200 commands after an idle period. During a visit the state
  // snapshot already includes the 30 most recent commands.
  const seed=Date.now()-lastRead>15000
  const [state,commands]=await Promise.all([read('/state?lab_id=LAB-001'),seed?read('/commands'):null])
  history=seed?samples(commands):samples(state.commands,history)
  lastRead=Date.now()
  const localOutput=await readLocalOutput(state,reader)
  return {state:{devices:state.devices,agent_online:state.agent_online,localOutput},rows:history}
}
export async function labReadings(req,res,reader){
  if(!allowPreview(req,res,'readings'))return res.writeHead(403).end()
  if(req.url!=='/api/lab/readings')return res.writeHead(400).end()
  try{
    if(!pending||Date.now()>=expires){
      expires=Infinity
      const started=Date.now()
      pending=refresh(reader).finally(()=>{expires=Math.max(started+950,Date.now()+80)})
    }
    const {state,rows}=await pending
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(displayState(state,rows)))
  }catch{
    res.writeHead(503,{'Retry-After':'3'}).end()
  }
}
