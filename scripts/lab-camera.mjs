import {readFile} from 'node:fs/promises'
import {parseEnv} from 'node:util'

// The observer token stays on this server. Callers use fixed, read-only API paths.
const lab='http://127.0.0.1:8000/api'
let session
async function login(){
  const password=process.env.SHOWROOM_OBSERVER_PASSWORD ||
    parseEnv(await readFile(new URL('../../Calibration_Lab/.env',import.meta.url),'utf8')).DEMO_PASSWORD
  if(!password)throw Error('Missing observer configuration')
  const res=await fetch(lab+'/auth/login',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'observer',password})
  })
  if(!res.ok)throw Error('Observer login unavailable')
  const {token,user}=await res.json()
  if(!token||user?.role!=='observer')throw Error('Observer not available')
  return token
}

export async function observerGet(path,signal){
  for(let i=0;i<2;i++){
    const active=session??=login()
    let token
    try{token=await active}
    catch(e){if(session===active)session=undefined;throw e}
    const response=await fetch(lab+path,{signal,redirect:'error',headers:{Authorization:'Bearer '+token}})
    if(response.status!==401)return response
    if(session===active)session=undefined
    await response.body?.cancel()
  }
  throw Error('Observer unavailable')
}

export function allowPreview(req,res,kind){
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  const host=req.headers.host
  return req.method==='GET'&&['127.0.0.1:4176','localhost:4176'].includes(host)&&
    req.headers['sec-fetch-site']==='same-origin'&&req.headers['x-showroom']===kind&&
    (!req.headers.origin||req.headers.origin==='http://'+host)
}

export async function cameraFrame(req,res){
  if(!allowPreview(req,res,'camera'))return res.writeHead(403).end()
  const query=new URL(req.url,'http://127.0.0.1').searchParams
  const after=query.get('after')
  if(query.get('camera_id')!=='cam_main'||(after!==null&&(!Number.isFinite(Number(after))||Number(after)<0))){
    return res.writeHead(400).end()
  }
  const path='/video/frame?camera_id=cam_main'+(after?'&after='+Number(after):'')
  const controller=new AbortController()
  res.on('close',()=>controller.abort())
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])
  try{
    const upstream=await observerGet(path,signal)
    const stamp=Number(upstream.headers.get('X-Captured-At'))
    if(upstream.ok&&upstream.headers.get('content-type')==='image/jpeg'&&stamp>0){
      const bytes=Buffer.from(await upstream.arrayBuffer())
      if(!res.destroyed)res.writeHead(200,{'Content-Type':'image/jpeg','X-Captured-At':String(stamp)}).end(bytes)
      return
    }
    await upstream.body?.cancel()
  }catch{
    // Never forward login failures, connection strings, or backend diagnostics.
  }
  if(!res.destroyed)res.writeHead(503,{'Retry-After':'3'}).end()
}
