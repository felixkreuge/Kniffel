import bpy,sys,os
from mathutils import Vector
OUT=sys.argv[1]; PX=int(sys.argv[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=int(os.environ.get('S','32')); s.cycles.use_denoising=True; s.render.threads_mode='FIXED'; s.render.threads=2
s.view_settings.view_transform='AgX'; s.view_settings.look='AgX - Medium High Contrast'; s.view_settings.exposure=-.1
bpy.ops.mesh.primitive_plane_add(size=1); o=bpy.context.object
m=o.modifiers.new('o','OCEAN'); m.geometry_mode='GENERATE'; m.repeat_x=3; m.repeat_y=3; m.resolution=16; m.viewport_resolution=16; m.spatial_size=60; m.size=1; m.wave_scale=1.5; m.choppiness=1.1; m.wind_velocity=9; m.wave_scale_min=.02; m.wave_alignment=.25; m.wave_direction=.8; m.random_seed=4
m.use_foam=True; m.foam_layer_name='foam'; m.foam_coverage=.02; m.time=3
W=60
for p in o.data.polygons: p.use_smooth=True
mt=bpy.data.materials.new('w'); mt.use_nodes=True; nt=mt.node_tree; b=nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value=.12; b.inputs['IOR'].default_value=1.33
geo=nt.nodes.new('ShaderNodeNewGeometry'); sep=nt.nodes.new('ShaderNodeSeparateXYZ'); mr=nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value=-1.1; mr.inputs[2].default_value=1.5
r=nt.nodes.new('ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].color=(.001,.018,.055,1); e[1].color=(.012,.17,.24,1); x=e.new(.5); x.color=(.003,.055,.12,1)
nt.links.new(geo.outputs['Position'],sep.inputs[0]); nt.links.new(sep.outputs[2],mr.inputs[0]); nt.links.new(mr.outputs[0],r.inputs[0])
at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='foam'; mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[7].default_value=(.75,.85,.9,1)
nt.links.new(at.outputs['Fac'],mx.inputs[0]); nt.links.new(r.outputs[0],mx.inputs[6]); nt.links.new(mx.outputs[2],b.inputs['Base Color'])
o.data.materials.append(mt)
w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; bg=w.node_tree.nodes['Background']; bg.inputs[0].default_value=(.25,.5,.85,1); bg.inputs[1].default_value=.8
su=bpy.data.lights.new('s','SUN'); su.energy=3.5; su.angle=.12; su.color=(1,.95,.85); so=bpy.data.objects.new('s',su); s.collection.objects.link(so); so.rotation_euler=Vector((1,-1,-1.1)).to_track_quat('-Z','Y').to_euler()
dg=bpy.context.evaluated_depsgraph_get(); ob=o.evaluated_get(dg); xs=[v.co.x for v in ob.data.vertices]; print('BB',min(xs),max(xs))
c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=(max(xs)-min(xs))/3; c.clip_end=1000; co=bpy.data.objects.new('c',c); s.collection.objects.link(co); co.location=((min(xs)+max(xs))/2,(min(xs)+max(xs))/2,200); s.camera=co
s.render.resolution_x=s.render.resolution_y=PX; s.render.image_settings.file_format='PNG'; s.render.filepath=OUT; bpy.ops.render.render(write_still=True)
