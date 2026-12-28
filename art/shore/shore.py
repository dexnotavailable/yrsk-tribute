import bpy
import math
import random
import sys
from math import cos, sin, pi, tau, exp, sqrt, radians
from mathutils import Vector, noise
from pathlib import Path

output = Path(sys.argv[sys.argv.index('--') + 1])
density = int(sys.argv[-1])
output.mkdir(parents=True, exist_ok=True)
random.seed(2104)
noise.seed_set(2104)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 14 if density < 1400 else 52
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 16
scene.cycles.transmission_bounces = 12
scene.cycles.glossy_bounces = 6
scene.cycles.diffuse_bounces = 3
scene.cycles.transparent_max_bounces = 12
scene.cycles.sample_clamp_indirect = 5
scene.cycles.device = 'GPU'
preferences = bpy.context.preferences.addons['cycles'].preferences
preferences.compute_device_type = 'CUDA'
preferences.refresh_devices()
for device in preferences.devices:
    device.use = device.type == 'CUDA'
scene.render.resolution_x = round(2.4 * density)
scene.render.resolution_y = round(1.6 * density)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.use_persistent_data = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = -0.32
scene.world = bpy.data.worlds.new('Summer sky')
scene.world.use_nodes = True
sky = scene.world.node_tree.nodes.get('Background')
sky.inputs[0].default_value = (0.32, 0.63, 1.0, 1)
sky.inputs[1].default_value = 0.51
world = scene.world.node_tree
reflection = world.nodes.new('ShaderNodeMixRGB')
reflection.inputs[1].default_value = (0.32,0.63,1.0,1)
reflection.inputs[2].default_value = (0.023,0.081,0.15,1)
world.links.new(world.nodes.new('ShaderNodeLightPath').outputs['Is Glossy Ray'],reflection.inputs[0])
world.links.new(reflection.outputs[0],sky.inputs[0])

def add(name, data):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return obj

def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

camera = add('Locked shore plate', bpy.data.cameras.new('58 mm · tide line'))
camera.location = Vector((0,-4.25,6)).normalized() * (2.4 * 58 / 36)
aim(camera, (0,0,0))
camera.data.lens = 58
camera.data.sensor_width = 36
camera.data.dof.use_dof = True
camera.data.dof.focus_distance = camera.location.length - .16
camera.data.dof.aperture_fstop = 5.6
camera.data.dof.aperture_blades = 7
scene.camera = camera

def lamp(name, kind, pos, energy, color, width, height):
    obj = add(name, bpy.data.lights.new(name, kind))
    obj.data.energy = energy
    obj.data.color = color
    obj.location = pos
    if kind == 'SUN':
        obj.data.angle = radians(2.1)
    else:
        obj.data.shape = 'RECTANGLE'
        obj.data.size = width
        obj.data.size_y = height
    aim(obj, (0,0,0))
    return obj

lamp('Sun through clouds', 'SUN', (1.9,.94,1.7), 7.55, (1,.84,.66), 0,0)
lamp('Sky window', 'AREA', (0.52, 0.62, 1.1), 8, (1,0.98,0.92), 1.2, 0.16)
lamp('Cool horizon', 'AREA', (-0.55, -0.7,0.49), 2, (0.52,0.82,1.0), 0.085, 1.0)

def mat(name, color, rough=0.5):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color,1)
    material.use_nodes = True
    shader = material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color,1)
    shader.inputs['Roughness'].default_value = rough
    return material

def texture(material, scale, low, high, strength, distance, detail=3):
    tree = material.node_tree
    shader = tree.nodes.get('Principled BSDF')
    tex = tree.nodes.new('ShaderNodeTexNoise')
    tex.location = (-750,60)
    tex.inputs['Scale'].default_value = scale
    tex.inputs['Detail'].default_value = detail
    tex.inputs['Roughness'].default_value = 0.66
    geo = tree.nodes.new('ShaderNodeNewGeometry')
    geo.location = (-970,85)
    tree.links.new(geo.outputs['Position'],tex.inputs[0])
    if low:
        mix = tree.nodes.new('ShaderNodeValToRGB')
        mix.location = (-520,180)
        stops = mix.color_ramp.elements
        stops[0].position = 0.26
        stops[1].position = 0.71
        stops[0].color = (*low,1)
        stops[1].color = (*high,1)
        tree.links.new(tex.outputs[0],mix.inputs[0])
        tree.links.new(mix.outputs[0],shader.inputs['Base Color'])
    bump = tree.nodes.new('ShaderNodeBump')
    bump.location = (-440,-120)
    bump.inputs['Strength'].default_value = strength
    bump.inputs['Distance'].default_value = distance
    tree.links.new(tex.outputs[0],bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    return bump

def crystal(name, tint, ior, rough):
    material = mat(name,tint,rough)
    tree = material.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Transmission Weight'].default_value = 1
    shader.inputs['IOR'].default_value = ior
    trans = tree.nodes.new('ShaderNodeBsdfTransparent')
    trans.inputs[0].default_value = (0.29,0.55,0.64,1)
    trans.location = (0,-620)
    combine = tree.nodes.new('ShaderNodeMixShader')
    combine.location = (375,110)
    path = tree.nodes.new('ShaderNodeLightPath')
    path.location = (0,500)
    tree.links.new(path.outputs['Is Shadow Ray'],combine.inputs[0])
    tree.links.new(shader.outputs[0],combine.inputs[1])
    tree.links.new(trans.outputs[0],combine.inputs[2])
    out = tree.nodes.get('Material Output')
    out.location = (610,130)
    tree.links.new(combine.outputs[0],out.inputs[0])
    return material

glass = crystal('Blown sea glass',(0.57,0.925,0.955),1.51,0.018)
texture(glass,29,None,None,0.04,0.00075)
water = crystal('Beads of salt water',(0.98,1,1),1.333,0.035)
sand = mat('Sunlit quartz',(0.87,0.753,0.506),0.78)
texture(sand,714,(0.51,0.384,0.223),(0.99,0.91,0.702),0.31,0.0016,2.4)
paper = mat('Rice paper',(0.94,0.82,0.57),0.79)
texture(paper,470,(0.64,0.45,0.28),(1,0.92,0.71),0.25,0.0005)
paper_shader=paper.node_tree.nodes.get('Principled BSDF')
paper_shader.inputs['Emission Color'].default_value=(1,.48,.19,1)
paper_shader.inputs['Emission Strength'].default_value=1.08
stopper = mat('Natural cork',(0.41,0.176,0.056),0.94)
texture(stopper,216,(0.086,0.029,0.008),(0.67,0.317,0.105),0.48,0.0017)
cork_surface = stopper.node_tree.nodes.get('Principled BSDF')
cork_surface.inputs['Transmission Weight'].default_value = 0
cork_surface.inputs['Specular IOR Level'].default_value = .13
cork_surface.inputs['Emission Color'].default_value = (.22,.066,.014,1)
cork_surface.inputs['Emission Strength'].default_value = .35
red = mat('Vermilion cord',(0.96,0.024,0.009),0.54)
red_shader=red.node_tree.nodes.get('Principled BSDF')
red_shader.inputs['Emission Color'].default_value=(.92,.022,.008,1)
red_shader.inputs['Emission Strength'].default_value=.48
thread = mat('Flax',(0.78,0.47,0.19),0.8)
texture(thread,560,(0.32,0.14,0.04),(0.9,0.64,0.32),0.4,0.001)
ink = mat('Fountain pen · midnight blue',(.014,.029,.066))
white = mat('Nacre',(0.91,0.76,0.61),0.35)
peach = mat('Cockle',(0.81,0.39,0.21),0.36)

def surface(name, verts, faces, material, parent=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.update()
    obj = add(name,data)
    obj.parent = parent
    if material:
        data.materials.append(material)
    data.polygons.foreach_set('use_smooth', [True]*len(data.polygons))
    return obj

def grid(name, columns, rows, point, material, parent=None):
    verts = [point(col/columns,row/rows) for row in range(rows+1) for col in range(columns+1)]
    faces = []
    for row in range(rows):
        for col in range(columns):
            index = row*(columns+1)+col
            faces.append((index,index+1,index+columns+2,index+columns+1))
    return surface(name,verts,faces,material,parent)

bottle = add('To You | little marine post',None)
bottle.location = (.005,-.086,.074)
angle = radians(-123)
pitch = radians(42)
bottle.rotation_euler = (0,pitch,angle)

def shell(name,profile,material,steps=144):
    verts = []
    faces = []
    for along,radius in profile:
        for index in range(steps):
            theta = tau*index/steps
            verts.append((along,radius*cos(theta),radius*sin(theta)))
    for ring in range(len(profile)-1):
        for index in range(steps):
            first = ring*steps+index
            second = ring*steps+(index+1)%steps
            faces.append((first,second,second+steps,first+steps))
    return surface(name,verts,faces,material,bottle)

wall = [(-.218,.020),(-.218,.024),(-.217,.027),(-.215,.028),(-.211,.029),(-.201,.029),
        (-.199,.028),(-.198,.025),(-.196,.0235),(-.191,.023),(-.185,.023),(-.16,.024),(-.147,.025),
        (-.138,.026),(-.128,.029),(-.121,.034),(-.111,.047),(-.103,.059),(-.094,.069),
        (-.083,.076),(-.074,.079),(-.062,.08),(.164,.08),(.176,.0799),(.18,.0803),(.184,.081),
        (.19,.0805),(.196,.078),(.20,.072),(.202,.065),(.202,.059),(.20,.054),(.196,.049),
        (.193,.039),(.19,.019),(.187,.0001),(.176,.0001),(.18,.042),(.182,.057),(.181,.066),
        (.175,.073),(.166,.075),(-.061,.075),(-.076,.073),(-.092,.065),(-.102,.054),(-.113,.038),
        (-.128,.022),(-.14,.019),(-.153,.018),(-.208,.0175),(-.215,.0175),(-.217,.018),(-.218,.020)]
body = shell('Handblown vessel',wall,glass)
subd = body.modifiers.new('Soft shoulders','SUBSURF')
subd.levels = 1
subd.render_levels = 2
plug = shell('Stopper',[(-.251,.00001),(-.251,.019),(-.25,.022),(-.248,.023),(-.219,.022),(-.217,.01745),(-.208,.01695),(-.164,.0168),(-.162,.016),(-.162,.00001)],stopper)
for offset, radius, thick in [(-.192,.023,.0014),(.174,.0795,.0011),(.185,.08,.0014),(-.059,.0795,.0011)]:
    shell('Molded rim',[(offset+thick*sin(tau*step/16),radius+thick*cos(tau*step/16)) for step in range(17)],glass)

def strand(name,coords,radius,material,parent=bottle):
    curve = bpy.data.curves.new(name,'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.use_fill_caps = True
    path = curve.splines.new('POLY')
    path.points.add(len(coords)-1)
    for index,coord in enumerate(coords):
        path.points[index].co = (*coord,1)
    obj = add(name,curve)
    obj.parent = parent
    curve.materials.append(material)
    return obj

def postmark(name, tint, glow, roughness=.64):
    material = mat(name, tint, roughness)
    face = material.node_tree.nodes.get('Principled BSDF')
    face.inputs['Emission Color'].default_value = (*tint, 1)
    face.inputs['Emission Strength'].default_value = glow
    return material

fold = postmark('Envelope folds', (.73,.45,.19), .88)
linen = postmark('Buttercream vellum', (1,.63,.32), 1.46)
crease = postmark('Burnished deckle', (.44,.218,.085), .42)
gold = postmark('Gold leaf', (1,.57,.13), 2.4, .28)
wax = postmark('Scarlet sealing wax', (.85,.022,.011), .51, .29)
oxblood = postmark('Wax impression', (.33,.004,.003), .25, .41)

def letter(horizontal, vertical, lift=0.):
    curl = .021-.017*(horizontal/.05)**2+.002*cos(vertical*27)
    side = horizontal-.004+vertical*.048
    along = vertical-.005-horizontal*.048
    rise = curl+lift
    return along, .948*side+.318*rise, .948*rise-.318*side

def sheet(name, material, left, right, top, bottom, lift):
    def sample(column, row):
        across = left+(right-left)*column
        along = (1-row)*top(column)+row*bottom(column)
        return letter(across,along,lift)
    obj = grid(name,80,30,sample,material,bottle)
    obj.modifiers.new('Paper thickness','SOLIDIFY').thickness = .00082
    return obj

def stroke(name, points, lift, width, material):
    return strand(name,[letter(across,along,lift) for across,along in points],width,material)

def flat(value):
    return lambda column: value

def flap(column):
    return -.071+.061*(1.-abs(2*column-1))+.001*sin(pi*column)

sheet('Folded letter · back',fold,-.049,.047,lambda column: -.077+.005*column,flat(.133),-.005)
sheet('Ivory paper edge',linen,-.044,.049,lambda column: -.073-.004*column,flat(.128),-.003)
sheet('Stationery',paper,-.047,.047,flat(-.071),flat(.13),0.)
sheet('Closing flap',linen,-.047,.047,flat(-.071),flap,.0022)
for inset in [0.,.0035]:
    stroke('Crease',[(.094*step/80-.047,flap(step/80)-inset) for step in range(81)],.0031,.00063 if not inset else .00032,crease if not inset else gold)
for direction in [-1,1]:
    stroke('Marginal rule',[(direction*.043,along) for along in [-.062,.108]],.0012,.00047,fold)
    stroke('Silk binding',[(.048*step/45,-.008+direction*.00235+step*.000057*sin(step*.043)) for step in range(-45,46)],.0049,.00132,red)
    def ribbon(across, part):
        edge = (across-.5)*.007
        lateral = direction*(.024*part+.004*sin(7*part)) + edge
        tip = (.025 if direction < 0 else .021)*part + .003*part*abs(2*across-1)
        return letter(lateral,tip,.006+.001*sin(pi*part))
    grid('Silk tails',8,24,ribbon,red,bottle)

def seal(around, center):
    theta = tau*around
    radius = center*.0176*(1.+.055*sin(6*theta)+.046*cos(9*theta+.5)+.052*sin(3*theta+.8))
    height = .006+.004*(1.-center**6)+.0019*exp(-((center-.84)/.09)**2)
    return letter(cos(theta)*radius,-.008+sin(theta)*radius,height)

seal_face = grid('Hand pressed seal',112,18,seal,wax,bottle)
seal_face.modifiers.new('Wax edge','SOLIDIFY').thickness=.002
def circle_stroke(name, radius, height, width, material):
    stroke(name,[(radius*cos(tau*step/96),-.008+radius*sin(tau*step/96)) for step in range(97)],height,width,material)
circle_stroke('Stamp border',.012,.0104,.001,oxblood)
circle_stroke('Gilt rim',.0127,.0106,.00035,gold)
for petal in range(5):
    theta = tau*petal/5-pi/2
    points=[]
    for step in range(25):
        phi = pi*step/24
        radius = .0014+.0075*sin(phi)
        lean = sin(phi*2)*.39
        points.append((radius*cos(theta+lean),-.008+radius*sin(theta+lean)))
    stroke('Five petal emblem',points,.0109,.0008,gold)

def signature(points, width):
    path=[]
    for index in range(len(points)-1):
        prev=Vector(points[max(0,index-1)])
        first=Vector(points[index])
        second=Vector(points[index+1])
        following=Vector(points[min(index+2,len(points)-1)])
        for step in range(9):
            fraction=step/9
            tip=first+(second-prev)*.16
            tail=second-(following-first)*.16
            mark=(1-fraction)**3*first+3*(1-fraction)**2*fraction*tip+3*(1-fraction)*fraction**2*tail+fraction**3*second
            path.append(((mark.x-39)*.001,.038+mark.y*.001-.00011*mark.x))
    stroke('Nib stroke',path,.0016,width,ink)

signature([(3,4),(7,0),(18,1),(29,1),(31,-1)],.00083)
signature([(17,1),(14,7),(10,15),(9,18),(12,16),(17,11)],.001)
signature([(23,8),(19,9),(16,14),(17,17),(21,15),(24,10),(23,8),(21,10),(25,11),(30,9)],.00076)
signature([(36,4),(40,1),(38,9),(40,12),(47,8),(52,1),(48,10),(42,21),(35,25),(34,22),(44,17),(52,12)],.00094)
signature([(58,8),(54,9),(50,14),(52,17),(56,15),(59,10),(58,8),(56,10),(60,11),(65,8)],.00078)
signature([(66,8),(62,16),(65,17),(72,8),(69,15),(71,16),(77,12)],.00093)
signature([(17,24),(43,21),(61,21),(71,23),(66,24)],.00052)
for index in range(5):
    offset = -.187+.00365*index
    strand('Twine',[(offset+.001*sin(theta),.0253*cos(theta),.0253*sin(theta)) for theta in [tau*step/120 for step in range(121)]],.002,thread)
for offset in [-.188,-.166]:
    strand('Binding edge',[(offset,.025*cos(theta),.025*sin(theta)) for theta in [tau*step/95 for step in range(96)]],.0012,red)

def beach_height(pos_x,pos_y):
    along = (pos_x-.005)*cos(angle)+(pos_y+.086)*sin(angle)
    across = -(pos_x-.005)*sin(angle)+(pos_y+.086)*cos(angle)
    delta = sqrt(((along-.087)*.78)**2+across**2)
    dune = noise.fractal(Vector((pos_x*4,pos_y*4,.27)),1.0,2.0,5)
    grain = noise.noise(Vector((pos_x*92,pos_y*92,.32)))
    rim = (.027+.007*cos(82*along)+.005*grain)*exp(-((delta-.081)/.033)**2)
    tideline = pos_x*.673+pos_y*.74
    ripple = .00067*cos(64*tideline+4*dune+1.16*sin(8*pos_x))
    return .0036*dune+.00052*grain+ripple+rim-.008*exp(-(delta/.055)**2)
def shore_point(horizontal,vertical):
    pos_x,pos_y = horizontal*2.48-1.24,vertical*1.9-.95
    return pos_x,pos_y,beach_height(pos_x,pos_y)
grid('Wind and tide',490,368,shore_point,sand)
for index,(pos_x,pos_y,size) in enumerate([(-.58,-.28,.054),(-.535,-.295,.014),(.32,-.37,.029),(-.18,.26,.016),(-.31,-.05,.026),(.485,.085,.034),(-.72,-.43,.018),(-.056,-.36,.022),(-.165,-.22,.017),(.24,-.28,.012),(.037,.237,.021)]):
    def valve(horizontal,vertical):
        theta = (horizontal-.5)*1.8
        ridge = cos(horizontal*94.25)
        length = size*(.12+.88*vertical)*(1+.026*ridge+.008*cos(horizontal*190))
        depth = size*(.34*sin(pi*vertical*.96)+.05*cos(theta))*(.35+.65*cos(theta*1.7))+.029*size*ridge*(.35+.65*vertical)
        return length*sin(theta),length*cos(theta),depth
    obj = grid('Shell fragment',120,36,valve,white if index%3 else peach)
    if index == 10:
        pos_x += .29
    obj.location = (pos_x,pos_y,beach_height(pos_x,pos_y)+.0016)
    obj.rotation_euler[2] = random.uniform(0,tau)
    solid = obj.modifiers.new('Nacre','SOLIDIFY')
    solid.thickness = .0008

bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=1)
proto = bpy.context.object
pebble = proto.data
bpy.data.objects.remove(proto,do_unlink=True)
pebble.polygons.foreach_set('use_smooth',[True]*len(pebble.polygons))
def instance_shape(material):
    data = pebble.copy()
    data.materials.append(material)
    return data
flakes = [instance_shape(mat('Sand mineral',color)) for color in [(.62,.426,.239),(.37,.24,.127),(.83,.618,.332),(.96,.91,.783),(.98,.815,.58),(.79,.753,.662)]]
for index in range(6800):
    pos_x = random.uniform(-1.16,.78)
    pos_y = random.uniform(-.89,.89)
    if index < 980:
        theta = random.uniform(0,tau)
        along = .087+cos(theta)*.12+random.gauss(0,.016)
        across = sin(theta)*.086+random.gauss(0,.012)
        pos_x = along*cos(angle)-across*sin(angle)+.005
        pos_y = along*sin(angle)+across*cos(angle)-.086
    size = random.uniform(.00035,.0011)+.00255*random.random()**16
    obj = add('Shell sand',random.choice(flakes))
    obj.location = (pos_x,pos_y,beach_height(pos_x,pos_y))
    obj.scale = (size,size*random.uniform(.51,1),size*.45)
    obj.rotation_euler = (0,random.uniform(-.3,.3),random.uniform(0,tau))
drop = instance_shape(water)
for index in range(210):
    theta = random.uniform(.15,2.82)
    along = random.uniform(-.06,.166)
    size = .00063+.0043*random.random()**4
    if .67 < theta < 1.85 and -.05 < along < .112:
        size *= .19
    obj = add('Droplet',drop)
    obj.parent = bottle
    obj.location = (along,.0798*cos(theta),.0798*sin(theta))
    obj.scale = (size*1.13,size,size*.79)

scuff = mat('Frosted hairlines',(.51,.76,.73),.38)
scuff.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.63
for index in range(56):
    along=random.uniform(-.036,.158)
    theta=random.uniform(.1,2.94)
    slope=random.uniform(-1.3,1.3)
    for layer in range(random.randint(1,3)):
        width=random.uniform(.000075,.00031)
        origin=theta+layer*random.uniform(.008,.048)
        length=random.uniform(.002,.025)
        line=[]
        for step in range(15):
            offset=(step/14-.5)*length
            arc=origin+offset*12.5*sin(slope)+random.uniform(-.0007,.0007)+offset*offset*28.
            line.append((along+offset*cos(slope),.08014*cos(arc),.08014*sin(arc)))
        strand('Fine abrasions',line,width,scuff)

for point,dimensions,light in [((.31,.42,.47),(.58,.025,1),10), ((-.55,-.68,.21),(.8,.065,1),2.2), ((.42,.36,.055),(.95,.08,1),.001), ((-.26,-.42,.46),(.58,.007,1),11)]:
    sheet = surface('Flag',[(-1,-1,0),(1,-1,0),(1,1,0),(-1,1,0)],[(0,1,2,3)],mat('Bounce',(0,0,0)))
    sheet.location=point
    sheet.scale=dimensions
    aim(sheet,(0,0,0))
    sheet.visible_camera=False
    sheet.visible_shadow=False
    sheet.visible_diffuse=False
    sheet.visible_transmission=False
    shader=sheet.data.materials[0].node_tree.nodes.get('Principled BSDF')
    shader.inputs['Emission Color'].default_value=(.8,.94,1,1)
    tree=sheet.data.materials[0].node_tree
    emit=tree.nodes.new('ShaderNodeEmission')
    emit.inputs[0].default_value=(.74,.96,1,1)
    emit.inputs[1].default_value=light
    through=tree.nodes.new('ShaderNodeBsdfTransparent')
    flags=tree.nodes.new('ShaderNodeMixShader')
    tree.links.new(tree.nodes.new('ShaderNodeLightPath').outputs['Is Glossy Ray'],flags.inputs[0])
    tree.links.new(through.outputs[0],flags.inputs[1])
    tree.links.new(emit.outputs[0],flags.inputs[2])
    tree.links.new(flags.outputs[0],tree.nodes.get('Material Output').inputs[0])
    sheet.data.materials[0].cycles.emission_sampling = 'NONE'

paint = mat('Painted skylight',(1.,.98,.91),.25)
paint_shader=paint.node_tree.nodes.get('Principled BSDF')
paint_shader.inputs['Emission Color'].default_value=(.91,.975,1,1)
paint_shader.inputs['Emission Strength'].default_value=2.6
for begin,end,latitude,width in [(-.068,.037,.27,.046),(.053,.114,.277,.023),(-.056,-.019,.385,.009),(-.025,.018,2.38,.011),(-.061,-.046,1.88,.01),(-.059,.098,2.55,.019)]:
    def reflected_line(horizontal,vertical):
        position=begin+(end-begin)*horizontal
        tip=min(1,horizontal*9,(1-horizontal)*4)
        theta=latitude+(vertical-.5)*width*tip*2+.009*sin(horizontal*5)
        return (position,.08045*cos(theta),.08045*sin(theta))
    grid('Brush highlight',24,2,reflected_line,paint,bottle)
for along,radius,begin,end,width in [(-.213,.0295,.4,1.58,.0015),(-.211,.0295,1.72,2.25,.0006),(-.197,.0259,.52,1.42,.0008),(-.079,.078,1.31,2.21,.0012),(-.081,.077,.84,1.08,.001),(-.062,.0803,.21,.78,.0007)]:
    strand('Rim glint',[(along,radius*cos(theta),radius*sin(theta)) for theta in [begin+(end-begin)*step/32 for step in range(33)]],width,paint)
for detail in bottle.children:
    detail.pass_index = 1 if detail == plug else 2
scene.render.filepath=str(output/'shore.png')
bpy.ops.wm.save_as_mainfile(filepath=str(output/'To-You.blend'))
bpy.ops.render.render(write_still=True)
height = mat('Sea height',(1,1,1))
tree = height.node_tree
geo = tree.nodes.new('ShaderNodeNewGeometry')
split = tree.nodes.new('ShaderNodeSeparateXYZ')
tree.links.new(geo.outputs['Position'],split.inputs[0])
glow = tree.nodes.new('ShaderNodeEmission')
pack = tree.nodes.new('ShaderNodeCombineXYZ')
levels = tree.nodes.new('ShaderNodeMath')
levels.operation = 'MULTIPLY'
levels.inputs[1].default_value = 5.6
tree.links.new(split.outputs['Z'], levels.inputs[0])
tree.links.new(levels.outputs[0],pack.inputs[0])
identity = tree.nodes.new('ShaderNodeObjectInfo')
for channel in (1,2):
    matte = tree.nodes.new('ShaderNodeMath')
    matte.operation = 'COMPARE'
    matte.inputs[1].default_value = channel
    matte.inputs[2].default_value = .01
    tree.links.new(identity.outputs['Object Index'],matte.inputs[0])
    tree.links.new(matte.outputs[0],pack.inputs[channel])
tree.links.new(pack.outputs[0],glow.inputs[0])
tree.links.new(glow.outputs[0],tree.nodes.get('Material Output').inputs[0])
camera.data.dof.use_dof=False
scene.view_layers[0].material_override=height
scene.cycles.samples=5
scene.cycles.use_denoising=False
scene.view_settings.view_transform='Raw'
scene.view_settings.exposure=0
scene.render.filepath=str(output/'relief.png')
bpy.ops.render.render(write_still=True)
