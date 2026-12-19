import argparse
import subprocess
import time
from pathlib import Path

import moderngl as gl
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("plate", type=Path)
parser.add_argument("cache", type=Path)
parser.add_argument("--bake", action="store_true")
parser.add_argument("--portrait", action="store_true")
parser.add_argument("--frame", type=int)
parser.add_argument("--size", type=int)
parser.add_argument("--output", type=Path)
parser.add_argument("--start", type=int, default=455)
args = parser.parse_args()
base = Path(__file__).parent
context = gl.create_standalone_context(require=430)
fps = 30
frames = fps * 16
domain = (864, 576)
start = time.time()
args.cache.mkdir(exist_ok=True, parents=True)

def asset(name, components):
    filename = str(args.plate / name)
    resolution = subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=s=x:p=0',filename])
    dimensions = tuple(int(field) for field in resolution.split(b'x'))
    raw = subprocess.check_output(['ffmpeg','-loglevel','error','-i',filename,'-vf','vflip','-pix_fmt','gray' if components == 1 else 'rgb24','-f','rawvideo','pipe:1'])
    texture = context.texture(dimensions,components,raw)
    texture.repeat_x = texture.repeat_y = False
    texture.build_mipmaps()
    return texture

elevation = asset('relief.png',3)
grain = context.texture((512,512),4,np.random.default_rng(179).integers(0,256,(512,512,4),dtype=np.uint8))
grain.filter = (gl.LINEAR,gl.LINEAR)
grain.use(1)
elevation.use(2)

def pair(dtype):
    textures = [context.texture(domain,4,dtype=dtype) for _ in range(2)]
    for texture in textures:
        texture.repeat_x = texture.repeat_y = False
        texture.filter = (gl.LINEAR,gl.LINEAR)
    return textures

def filename(index):
    return args.cache / f'sea-{index:04}.bin'

def smooth_path(values, axis, sigma, boundary):
    radius = int(3*sigma)
    weights = np.exp(-.5*(np.arange(-radius, radius+1)/sigma)**2)
    def filter_row(row):
        padded = np.pad(row,radius,mode=boundary)
        return np.convolve(padded,weights/weights.sum(),mode='valid')
    return np.apply_along_axis(filter_row, axis, values)

def coastal_path(lines):
    shore = smooth_path(lines, 1, 11, 'edge')
    shore = smooth_path(shore, 0, fps*.145, 'wrap')
    speed = (np.roll(shore,-1,axis=0)-np.roll(shore,1,axis=0))*(fps/2)
    damp = np.minimum.reduce([np.roll(shore,age,axis=0)+.035*age/fps for age in range(fps*3)])
    retreat = smooth_path(damp, 0, fps*.16, 'wrap')
    field = np.stack([shore,speed,retreat],axis=-1)
    if not np.isfinite(field).all():
        raise RuntimeError('Non-finite swash front')
    np.save(args.cache/'shoreline.npy',field.astype('f4'))

def simulate():
    wave = context.compute_shader((base/'surf.comp').read_text())
    advect = context.compute_shader((base/'drift.comp').read_text())
    wave['grain'] = 1
    advect['grain'] = 1
    advect['state'] = 3
    advect['memoryMap'] = 4
    steps = 30
    along = ((np.arange(512)+.5)/512-.5)*2
    across = np.linspace(-.4,.375,256)[:,None]
    columns = np.clip(((.741*along+.671*across)/2.4+.5)*domain[0],0,domain[0]-1).astype(int)
    rows = np.clip(((-.671*along+.741*across)/1.6+.5)*domain[1],0,domain[1]-1).astype(int)
    sections = []
    wave['delta'] = 1/(fps*steps)
    advect['delta'] = 1/fps
    current, future = pair('f4')
    previous, foam = pair('f2')
    previous.write(bytes(domain[0]*domain[1]*8))
    def advance(program):
        program.run(domain[0]//16,domain[1]//16)
        context.memory_barrier()
    wave['initial'] = True
    future.bind_to_image(0,read=True,write=False)
    current.bind_to_image(1,read=False,write=True)
    advance(wave)
    wave['initial'] = False
    for frame in range(-2*frames,frames):
        for step in range(steps):
            current.bind_to_image(0,read=True,write=False)
            future.bind_to_image(1,read=False,write=True)
            wave['phase'] = ((frame+step/steps)/frames)%1
            advance(wave)
            current,future = future,current
        current.use(3)
        previous.use(4)
        foam.bind_to_image(2,read=False,write=True)
        advect['phase'] = (frame/frames)%1
        advance(advect)
        previous,foam = foam,previous
        if frame >= 0:
            values = np.frombuffer(current.read(),dtype=np.float32).reshape(domain[1],domain[0],4)
            if not np.isfinite(values).all() or values[:,:,0].max() > 1:
                raise RuntimeError(f'Unstable step: {frame}')
            depth = values[rows,columns,0]
            coverage = np.clip((depth-.0004)/.003,0.,1.)
            front = across[-1,0]-(across[-1,0]-across[0,0])*coverage.mean(axis=0)
            sides = np.abs(along-.05)>.118
            sections.append(np.interp(along,along[sides],front[sides]))
            with filename(frame).open('wb') as target:
                target.write(values.astype(np.float16).tobytes())
                target.write(previous.read())
        if frame%48 == 0:
            print(frame, round(time.time()-start,1),flush=True)
    coastal_path(np.asarray(sections))

def render():
    vertex = """#version 430
    void main(){
        vec2 position=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        gl_Position=vec4(position*2.-1.,0.,1.);
    }"""
    program = context.program(vertex_shader=vertex,fragment_shader=(base/'grade.frag').read_text(encoding='utf-8'))
    quad = context.vertex_array(program,[])
    for unit,name in enumerate(['substrate','grain','elevation','state','drift']):
        if name in program:
            program[name] = unit
    plate = asset('shore.png',3)
    plate.use(0)
    grain.use(1)
    elevation.use(2)
    current,foam = pair('f2')
    current.use(3)
    foam.use(4)
    lines = np.load(args.cache/'shoreline.npy')
    shoreline = context.texture((lines.shape[1],frames),3,lines,dtype='f4')
    shoreline.repeat_x = False
    shoreline.filter = (gl.LINEAR,gl.LINEAR)
    shoreline.use(8)
    program['shoreline'] = 8
    portrait = args.portrait
    size = args.size or (2240 if portrait else 1440)
    dimensions = (int(round(size*(9/16 if portrait else 16/9)/2))*2,size)
    supersample = 2
    rendered = tuple(axis*supersample for axis in dimensions)
    buffer = context.texture(rendered,4,dtype='f2')
    buffer.repeat_x = buffer.repeat_y = False
    currents = context.texture(rendered,4,dtype='f2')
    currents.filter = (gl.LINEAR,gl.LINEAR)
    currents.repeat_x = currents.repeat_y = False
    layer = context.framebuffer(color_attachments=[buffer,currents])
    pigment = context.texture(rendered,4,dtype='f2')
    pigment.repeat_x = pigment.repeat_y = False
    canvas = context.framebuffer(color_attachments=[pigment])
    paint = context.program(vertex_shader=vertex,fragment_shader=(base/'paint.frag').read_text())
    strokes = context.vertex_array(paint,[])
    paint['film'] = 5
    paint['currents'] = 7
    paint['grain'] = 1
    paint['size'] = rendered
    paint['portrait'] = portrait
    optics = context.program(vertex_shader=vertex,fragment_shader=(base/'optics.frag').read_text())
    lens = context.vertex_array(optics,[])
    optics['film'] = 6
    optics['size'] = rendered
    optics['portrait'] = portrait
    target = context.simple_framebuffer(rendered,components=3)
    program['size'] = rendered
    program['portrait'] = portrait
    exposure = (-.32,0.,.32)
    program['exposureWeight'] = 1/len(exposure)
    context.blend_func = (gl.ONE,gl.ONE)
    first = args.frame if args.frame is not None else args.start
    count = frames if args.frame is None else 1
    options = ['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{rendered[0]}x{rendered[1]}','-r',str(fps),'-i','pipe:0','-an']
    scale = f'scale={dimensions[0]}:{size}:flags=lanczos'
    if count > 1:
        options += ['-vf',scale+':out_color_matrix=bt709','-c:v','libx264','-pix_fmt','yuv420p',
                    '-crf','16','-maxrate','6500k' if not portrait else '4500k','-bufsize','9M',
                    '-threads','12','-preset','slow','-movflags','+faststart',
                    '-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709']
    else:
        options += ['-vf',scale,'-frames:v','1']
        if args.output.suffix == '.webp':
            options += ['-quality','90','-compression_level','6']
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with subprocess.Popen([*options,str(args.output)],stdin=subprocess.PIPE) as encoder:
        for offset in range(count):
            index = (first+offset)%frames
            data = filename(index).read_bytes()
            current.write(data[:len(data)//2])
            foam.write(data[len(data)//2:])
            layer.use()
            layer.clear()
            context.enable(gl.BLEND)
            for shutter in exposure:
                program['turn'] = (index+shutter)*tau/frames
                quad.render(gl.TRIANGLES,vertices=3)
            context.disable(gl.BLEND)
            buffer.build_mipmaps(max_level=6)
            buffer.use(5)
            currents.use(7)
            canvas.use()
            paint['turn'] = index*tau/frames
            strokes.render(gl.TRIANGLES,vertices=3)
            pigment.build_mipmaps(max_level=6)
            pigment.use(6)
            target.use()
            lens.render(gl.TRIANGLES,vertices=3)
            encoder.stdin.write(target.read(components=3,alignment=1))
            if offset%48==0:
                print(index, round(time.time()-start,1),flush=True)
    if encoder.returncode:
        raise RuntimeError('Video export failed')

tau = 2*np.pi
if args.bake:
    simulate()
else:
    render()
