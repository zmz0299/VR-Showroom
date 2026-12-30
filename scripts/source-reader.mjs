import {spawn} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {isIPv4} from 'node:net'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const config=new URL('../source.local.json',import.meta.url)
const python=fileURLToPath(new URL('../../Calibration_Lab/.venv/'+
  (process.platform==='win32'?'Scripts/python.exe':'bin/python'),import.meta.url))
const script=fileURLToPath(new URL('./source-reader.py',import.meta.url))

// Only the workstation config can select a destination. The HTTP request never
// supplies a host, a port or a command. labReadings serializes calls for all viewers.
export function localReader(){
  if(!existsSync(config))return
  const {host,port}=JSON.parse(readFileSync(config,'utf8'))
  if(!isIPv4(host)||!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid source.local.json')
  let worker,lines,idle
  function close(){
    clearTimeout(idle)
    worker?.stdin.end()
    worker=undefined
  }
  async function read(){
    clearTimeout(idle)
    if(!worker){
      const child=spawn(python,['-B',script,host,String(port)],{windowsHide:true,stdio:['pipe','pipe','inherit']})
      child.on('error',()=>child.stdout.destroy())
      child.stdin.on('error',()=>child.stdout.destroy())
      worker=child
      lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]()
    }
    const child=worker
    const timeout=setTimeout(()=>child.kill(),3500)
    try{
      child.stdin.write('read\n')
      const line=await lines.next()
      if(line.done)throw Error('No source reply')
      const output=JSON.parse(line.value)
      idle=setTimeout(close,5000)
      return output
    }catch{
      close()
      return null
    }finally{
      clearTimeout(timeout)
    }
  }
  return {read,close}
}
