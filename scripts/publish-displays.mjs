// Target the existing LAN service only. Keep credentials out of the web bundle.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const run=(file,...args)=>execFileSync(file,args,{stdio:'inherit'})
const node=(...args)=>run(process.execPath,...args)

node('scripts/build-walk.mjs','--lan','--live')
const files=[
  'index.html','style.css','navigation.js','app.js','readings.js','control.js','brand.js','bench.js','instrument.js','assets/board-hd.jpg','assets/display-main.jpg','assets/display-right.jpg',
  'assets/meter-walk.mp4','devices.js','scene.js'
]
const archive='dist/display-update.tar.gz'
run('tar','-czf',archive,'-C','dist/lan/public',...files)
const hash=createHash('sha256').update(readFileSync(archive)).digest('hex')
console.log(archive,hash)
if(process.argv.includes('--package-only'))process.exit(0)

const server='ZhuMuZhou@192.168.1.253'
const remote='display-'+hash.slice(0,12)+'.tar.gz'
const options=['-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','-o','NumberOfPasswordPrompts=1']
run('scp',...options,archive,server+':vr-showroom-lan/'+remote)
run('ssh',...options,server,[
  'set -e',
  'cd ~/vr-showroom-lan',
  'echo '+hash+'  '+remote+' | sha256sum -c -',
  'test -f public/scene.js',
  'systemctl is-active vr-showroom-lan',
  'umask 077',
  'backup=$(mktemp before-displays-XXXXXXXX.tar.gz)',
  'tar -czf "$backup" public',
  'echo Backup="$backup"',
  'umask 022',
  'tar -xzf '+remote+' -C public',
  'umask 077',
  'tar -czf showroom-lan-live.tar.gz lan-server.py lan_camera.py vr-showroom-lan.service public',
  'systemctl is-active vr-showroom-lan'
].join('; '))
node('scripts/test-posters.mjs','--lan')
node('scripts/test-walk.mjs','--lan','--live')
