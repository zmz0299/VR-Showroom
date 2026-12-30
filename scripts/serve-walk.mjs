import {createServer} from 'node:http'
import {createReadStream,statSync} from 'node:fs'
import {extname} from 'node:path'
import {cameraFrame} from './lab-camera.mjs'
import {labReadings} from './lab-readings.mjs'
import {localReader} from './source-reader.mjs'

const source=localReader()

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.jpg':'image/jpeg','.mp4':'video/mp4','.png':'image/png','.webp':'image/webp','.txt':'text/plain'}
createServer((req,res)=>{
  const path=req.url.split('?')[0]
  res.setHeader('Content-Security-Policy',"frame-ancestors 'none'")
  if(path==='/api/camera/frame')return cameraFrame(req,res)
  if(path==='/api/lab/readings')return labReadings(req,res,source)
  const name=path==='/'?'index.html':path.slice(1)
  const file='dist/walk/'+name
  const stat=/^(assets\/)?[a-zA-Z0-9_.-]+$/.test(name)&&statSync(file,{throwIfNoEntry:false})
  if(!stat?.isFile()||!types[extname(name)]) return res.writeHead(404).end()
  const size=stat.size
  let start=0,end=size-1
  const headers={'Content-Type':types[extname(name)],'Accept-Ranges':'bytes','Cache-Control':'no-cache'}
  const range=req.headers.range
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range)
    if(m){
      start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
      if(m[1]&&m[2])end=Math.min(end,Number(m[2]))
    }
    if(!m||start>end)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size
  }
  res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1})
  if(req.method==='HEAD')return res.end()
  const stream=createReadStream(file,{start,end})
  res.on('close',()=>stream.destroy())
  stream.on('error',()=>res.destroy()).pipe(res)
}).listen(4176,'127.0.0.1',()=>console.log('http://127.0.0.1:4176/'))
