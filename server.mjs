import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

const reports = resolve(process.argv[2] || 'reports');
const tour = process.argv.includes('--tour');
const room = process.argv.includes('--room');
const port = room ? 4175 : tour ? 4174 : 4173;
const files = {
  '/': room ? 'web/room.html' : tour ? 'web/tour.html' : 'web/index.html', '/app.js': 'web/app.js',
  '/tour.js':'web/tour.js',
  '/room.js':'web/room.js',
  '/splats.js':'node_modules/@mkkellogg/gaussian-splats-3d/build/gaussian-splats-3d.module.js',
  '/cameras.json':resolve(reports,'gs0/cameras.json'),
  '/scene.splat':resolve(reports,'gs0/scene.splat'),
  '/three.module.js': 'node_modules/three/build/three.module.js',
  '/three.core.js': 'node_modules/three/build/three.core.js',
  '/orbit.js': 'node_modules/three/examples/jsm/controls/OrbitControls.js',
  '/ply.js': 'node_modules/three/examples/jsm/loaders/PLYLoader.js'
};
for (let i = 1; i <= 10; i++) {
  files[`/photo/${i}.jpg`] = resolve('web/walk/assets', `product${i}.jpg`);
}
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json',
               '.jpg':'image/jpeg','.csv':'text/csv','.mp4':'video/mp4'};
createServer(async (req,res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = Object.hasOwn(files, path) ? files[path] :
    /^\/(?:sfm\.json|analysis\.json|poses\.csv|v\d+\.jpg|sparse\.[\w-]+\/\d+\.ply)$/.test(path)
      ? resolve(reports, path.slice(1)) : null;
  try {
    if (!file) throw new Error();
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port));
