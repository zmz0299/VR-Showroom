"""Train a bounded single-component model on the remote GPU. Run via gpu/run.sh."""
import argparse
import json
import time
from pathlib import Path

import cv2
import gsplat
import numpy as np
import pycolmap
import torch
from scipy.spatial import cKDTree
from gsplat.strategy import DefaultStrategy

parser = argparse.ArgumentParser()
parser.add_argument('run', type=Path)
parser.add_argument('--model', type=int, default=0)
parser.add_argument('--steps', type=int, default=4000)
parser.add_argument('--prepare-only', action='store_true', help='CPU input check, no training')
args = parser.parse_args()
root = args.run
report = json.loads((root / "sfm.json").read_text())
folder = root / report["folder"] / str(args.model)
out = root / (f"seed{args.model}" if args.prepare_only else f"gs{args.model}")
out.mkdir(exist_ok=True)
ckpt = out / "checkpoint.pt"
cv2.setNumThreads(2)
torch.manual_seed(41)
device = 'cpu' if args.prepare_only else 'cuda'
if not args.prepare_only:
    torch.cuda.set_per_process_memory_fraction(2048 * 1024**2 / torch.cuda.get_device_properties(0).total_memory)
    torch.backends.cuda.matmul.allow_tf32 = True
    print(torch.cuda.get_device_name(), gsplat.__version__, torch.__version__, flush=True)

def tensor(x):
    return torch.as_tensor(x, device=device, dtype=torch.float32)

model = pycolmap.Reconstruction(str(folder))
assert model.num_points3D() > 300, 'insufficient initial points'
images = sorted(model.images.values(), key=lambda x:x.name)
views = []
frames = []
matrices = []
for im in images:
    camera = model.cameras[im.camera_id]
    assert camera.model.name == 'SIMPLE_RADIAL'
    focal, cx, cy, k = camera.params
    rgb = cv2.imread(str(root / 'images' / im.name))
    h, w = rgb.shape[:2]
    intr = np.array([[focal,0,cx],[0,focal,cy],[0,0,1]])
    # Correct radial distortion before rendering with a pinhole model.
    maps = cv2.initUndistortRectifyMap(intr, np.array([k,0.,0.,0.]), None, intr, (w,h), cv2.CV_32FC1)
    rgb = cv2.remap(rgb, *maps, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    view = np.eye(4)
    view[:3] = im.cam_from_world.matrix()
    views.append(dict(name=im.name, matrix=view.tolist(), focal=focal, width=w, height=h))
    frames.append(cv2.cvtColor(rgb, cv2.COLOR_BGR2RGB))
    matrices.append(view)

# Fixed evaluation split. Only the SfM stage saw the entire sequence.
hold = list(range(7,len(images),16))
training = [i for i in range(len(views)) if i not in hold]
for i,v in enumerate(views):
    v['validation'] = i in hold
(out/'cameras.json').write_text(json.dumps(views))
viewmats = tensor(np.stack(matrices))
centers = np.linalg.inv(matrices)[:,:3,3]
extent = max(0.05, float(np.linalg.norm(centers - centers.mean(axis=0),axis=1).max()))
points = list(model.points3D.values())
xyz = np.array([pt.xyz for pt in points])
dist = cKDTree(xyz).query(xyz, k=4)[0][:,1:].mean(axis=1).clip(1e-5, extent*.04)
n = len(points)
init = dict(means=tensor(xyz), scales=tensor(np.log(dist))[:,None].repeat(1,3),
            quats=torch.randn(n,4,device=device), opacities=tensor(np.full(n,-1.7)),
            colors=torch.logit(tensor(np.array([pt.color for pt in points]))/255.,eps=.01))
rates = dict(means=.00016*extent, scales=.006, quats=.002, opacities=.05, colors=.025)
strategy = DefaultStrategy(refine_start_iter=150, refine_every=80, refine_stop_iter=2800,
                           reset_every=10000, grow_grad2d=.00018)
state = strategy.initialize_state(scene_scale=extent)
start = 0
if ckpt.exists():
    saved = torch.load(ckpt, map_location='cpu', weights_only=True)
    assert saved['names'] == [v['name'] for v in views]
    init = {k:t.cuda() for k,t in saved['params'].items()}
    state = {k:t.cuda() if torch.is_tensor(t) else t for k,t in saved['state'].items()}
    start = saved['step']
params = torch.nn.ParameterDict({k:torch.nn.Parameter(t) for k,t in init.items()})
opts = {k:torch.optim.Adam([p], lr=rates[k], eps=1e-15) for k,p in params.items()}
strategy.check_sanity(params,opts)
if start:
    for k, opt in opts.items():
        opt.load_state_dict(saved['opts'][k])
    torch.set_rng_state(saved['cpu_rng'])
    torch.cuda.set_rng_state(saved['gpu_rng'])
    del saved
    print('resumed',start)

def checkpoint(step):
    torch.save(dict(step=step,params=params.state_dict(),state=state,
                    names=[v['name'] for v in views],cpu_rng=torch.get_rng_state(),
                    gpu_rng=torch.cuda.get_rng_state(),opts={k:o.state_dict() for k,o in opts.items()}),
               out/'checkpoint.tmp')
    (out/'checkpoint.tmp').replace(ckpt)

def render(i, scale):
    width,height = int(w*scale),int(h*scale)
    f = views[i]['focal']*scale
    K = tensor([[[f,0,width*.5],[0,f,height*.5],[0,0,1]]])
    rgb, _, info = gsplat.rasterization(params['means'],params['quats'],params['scales'].exp(),
        params['opacities'].sigmoid(),params['colors'].sigmoid(),viewmats[i:i+1],K,
        width,height,packed=False,near_plane=0.02)
    return rgb[0],info

def reference(i,scale):
    if scale==1:
        return tensor(frames[i])/255
    return tensor(cv2.resize(frames[i],(int(w*scale),int(h*scale)),interpolation=cv2.INTER_AREA))/255

@torch.no_grad()
def export(step):
    metrics = []
    for i in ([] if args.prepare_only else hold):
        pred,_ = render(i,1.)
        target = reference(i,1.)
        psnr = -10 * torch.log10((pred-target).square().mean())
        metrics.append(dict(view=i, name=views[i]['name'], psnr=psnr.item()))
        pair = torch.cat([target, pred],dim=1).clamp(0,1)
        cv2.imwrite(str(out/f'validation-{i}.jpg'),(pair*255).byte().cpu().numpy()[:,:,::-1])
    # Standard 32-byte .splat records with scalar-first rotations.
    scale = params['scales'].exp()
    alpha = params['opacities'].sigmoid()
    order = (scale.prod(dim=1)*alpha).argsort(descending=True)
    order = order[alpha[order]>.01]
    pos_scale = torch.cat([params['means'],scale],1)[order].cpu().numpy().astype('<f4')
    color = torch.cat([params['colors'].sigmoid(),alpha[:,None]],1)
    q = torch.nn.functional.normalize(params['quats'],dim=1)
    rgba_q = torch.cat([color*255,q*128+128],1)[order].round().clamp(0,255).byte().cpu().numpy()
    assert np.isfinite(pos_scale).all()
    np.concatenate([pos_scale.view('uint8'),rgba_q],1).tofile(out/'scene.tmp')
    (out/'scene.tmp').replace(out/'scene.splat')
    result = dict(step=step, model=args.model, training=len(training), validation=metrics,
                  splats=len(order), peak_reserved_MB=0 if args.prepare_only else torch.cuda.max_memory_reserved()/1024**2)
    (out/'summary.json').write_text(json.dumps(result,indent=2))
    print(result,flush=True)

if args.prepare_only:
    export(0)
    raise SystemExit
clock = time.time()
for step in range(start+1, args.steps+1):
    if step % 50 == 1 and torch.cuda.mem_get_info()[0] < 1500*1024**2:
        checkpoint(step-1)
        print('paused due to low free GPU memory',step-1)
        raise SystemExit(75)
    scale = .5 if step <= 1300 else (.75 if step <= 3000 else 1.)
    i = training[int(torch.randint(len(training),(1,)).item())]
    opts['means'].param_groups[0]['lr'] = rates['means'] * .07**(min(step,4000)/4000)
    pred,info = render(i,scale)
    gt = reference(i,scale)
    strategy.step_pre_backward(params,opts,state,step,info)
    loss = (pred-gt).abs().mean()
    loss.backward()
    for opt in opts.values():
        opt.step()
        opt.zero_grad(set_to_none=True)
    if len(params['means']) < 120000:
        strategy.step_post_backward(params,opts,state,step,info)
    if step % 100 == 0 or step==1:
        print(step, round(loss.item(),5), len(params['means']), round(time.time()-clock,1),
              torch.cuda.max_memory_reserved()//1024**2, 'MiB peak',flush=True)
    if step % 500 == 0 or step == args.steps:
        if not torch.isfinite(loss):
            raise ValueError('non-finite loss')
        checkpoint(step)
if args.steps >= start:
    export(args.steps)
