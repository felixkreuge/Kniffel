# Rendert die Schiffe von oben (Blender, Cycles). Einheit = 1 Feld, Schiff liegt längs auf x, Bug rechts
import bpy, sys, math, os, random
from mathutils import Vector
OUT=sys.argv[1]; PX=int(sys.argv[2]); only=sys.argv[3].split(',') if len(sys.argv)>3 else None
SAMPLES=int(os.environ.get('S','48'))
def mat(name,col,metal=0.0,rough=.5,noise=0.0,emit=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Metallic'].default_value=metal; b.inputs['Roughness'].default_value=rough
    if noise:
        n=nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=9; n.inputs['Detail'].default_value=8
        r=nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position=.35; r.color_ramp.elements[1].position=.7
        r.color_ramp.elements[0].color=(*[c*(1-noise) for c in col],1); r.color_ramp.elements[1].color=(*[min(1,c*(1+noise*.6)) for c in col],1)
        tc=nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tc.outputs['Object'],n.inputs['Vector'])
        nt.links.new(n.outputs['Fac'],r.inputs['Fac']); nt.links.new(r.outputs['Color'],b.inputs['Base Color'])
    return m
def planks(name,col):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value=.7
    tc=nt.nodes.new('ShaderNodeTexCoord'); w=nt.nodes.new('ShaderNodeTexWave'); w.wave_type='BANDS'; w.bands_direction='Y'; w.inputs['Scale'].default_value=9; w.inputs['Distortion'].default_value=.15
    n=nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=5
    r=nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position=.0; r.color_ramp.elements[1].position=.3
    r.color_ramp.elements[0].color=(*[c*.45 for c in col],1); r.color_ramp.elements[1].color=(*col,1)
    nt.links.new(tc.outputs['Object'],w.inputs['Vector']); nt.links.new(w.outputs['Color'],r.inputs['Fac'])
    mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.blend_type='MULTIPLY'; mx.inputs[0].default_value=.45
    nt.links.new(r.outputs['Color'],mx.inputs[6]); nt.links.new(n.outputs['Color'],mx.inputs[7]); nt.links.new(mx.outputs[2],b.inputs['Base Color'])
    return m
SKINS={
 'grau': dict(hull=(.11,.14,.17),deck=(.12,.145,.17),sup=(.40,.44,.48),gun=(.23,.26,.29),wood=False,metal=.25,rough=.5,stripe=(.75,.78,.8)),
 'spree':dict(hull=(.012,.09,.33),deck=(.50,.32,.17),sup=(.86,.88,.90),gun=(.03,.2,.55),wood=True,metal=.1,rough=.35,stripe=(.9,.92,.95)),
 'rost': dict(hull=(.26,.075,.025),deck=(.20,.11,.07),sup=(.42,.21,.10),gun=(.17,.09,.06),wood=False,metal=.2,rough=.85,stripe=(.35,.28,.2)),
 'gold': dict(hull=(.62,.33,.05),deck=(.22,.10,.05),sup=(.95,.62,.17),gun=(.8,.45,.08),wood=True,metal=.85,rough=.26,stripe=(1,.85,.5)),
 'rot':  dict(hull=(.50,.012,.015),deck=(.42,.25,.13),sup=(.88,.87,.85),gun=(.35,.02,.025),wood=True,metal=.1,rough=.35,stripe=(.95,.95,.95)),
 'camo': dict(hull=(.06,.115,.035),deck=(.10,.105,.05),sup=(.17,.23,.085),gun=(.05,.07,.03),wood=False,metal=.05,rough=.85,stripe=(.30,.27,.13)),
 'pirat':dict(hull=(.012,.012,.015),deck=(.20,.095,.045),sup=(.05,.05,.058),gun=(.42,.015,.02),wood=True,metal=.3,rough=.35,stripe=(.65,.02,.03)),
 'flamingo':dict(hull=(.80,.08,.27),deck=(.86,.62,.62),sup=(.95,.80,.84),gun=(.60,.04,.20),wood=False,metal=.05,rough=.35,stripe=(1,1,1)),
 'karibik':dict(hull=(.0,.36,.36),deck=(.62,.44,.25),sup=(.93,.92,.86),gun=(.95,.42,.05),wood=True,metal=.05,rough=.35,stripe=(1,.75,.15)),
 'lila': dict(hull=(.13,.03,.42),deck=(.09,.06,.20),sup=(.42,.26,.78),gun=(.02,.55,.70),wood=False,metal=.45,rough=.3,stripe=(.1,.85,1)),
 'retter':dict(hull=(.90,.20,.01),deck=(.17,.30,.22),sup=(.92,.92,.92),gun=(.05,.14,.35),wood=False,metal=.05,rough=.4,stripe=(.05,.15,.5)),
 # Sölden: Pistenrot, Schnee auf Deck, Aufbauten wie eine Holzhütte
 'soelden':dict(hull=(.60,.012,.02),deck=(.90,.94,.99),sup=(.36,.17,.07),gun=(.82,.88,.95),wood=False,metal=.05,rough=.5,stripe=(1,1,1)),
 'weiss':dict(hull=(.82,.85,.88),deck=(.55,.34,.17),sup=(.95,.95,.95),gun=(.03,.12,.33),wood=True,metal=.05,rough=.25,stripe=(.03,.16,.5)),
}
def new(mesh,name,m):
    o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o); o.data.materials.append(m); return o
def bevel(o,w=.012,s=2):
    b=o.modifiers.new('b','BEVEL'); b.width=w; b.segments=s; b.limit_method='ANGLE'; return o
def prism(pts,z0,z1,m,taper=1.0,bw=.012):
    n=len(pts); v=[(x*1,y*1,z0) for x,y in pts]+[(x,y*taper,z1) for x,y in pts]
    f=[tuple(range(n))[::-1],tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    me=bpy.data.meshes.new('p'); me.from_pydata(v,[],f); me.update(); return bevel(new(me,'p',m),bw)
def box(x,y,z,sx,sy,sz,m,bw=.012): 
    return prism([(x-sx/2,y-sy/2),(x+sx/2,y-sy/2),(x+sx/2,y+sy/2),(x-sx/2,y+sy/2)],z,z+sz,m,1,bw)
def cyl(x,y,z,r,h,m,r2=None,rot=None,seg=32):
    bpy.ops.mesh.primitive_cone_add(vertices=seg,radius1=r,radius2=r if r2 is None else r2,depth=h,location=(x,y,z+h/2) if rot is None else (x,y,z),rotation=rot or (0,0,0))
    o=bpy.context.object; o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth=len(p.vertices)==4
    return bevel(o,min(.008,r*.3),1)
def hullpts(L,W,bow=.32,stern=.12,sq=.55,n=14):
    # Umriss: spitzer Bug bei +x, runderes Heck
    top=[]; a=-L/2; b=L/2
    for i in range(n+1):
        t=i/n; top.append((a+stern*L*t, W/2*(sq+(1-sq)*math.sin(t*math.pi/2))))
    for i in range(n+1):
        t=i/n; top.append((b-bow*L*(1-t), W/2*(1-t**1.9)+(.004 if t<1 else 0)))
    pts=[(x,-y) for x,y in top]+[(x,y) for x,y in reversed(top) if y>.0001 or x<b-.001]
    return pts
def scale(pts,k,dx=0,ky=None): return [(x*k+dx,y*(ky or k)) for x,y in pts]
def turret(x,z,s,ang,M,n=2,y=0):
    c,si=math.cos(ang),math.sin(ang)
    def T(px,py): return (x+px*c-py*si, y+px*si+py*c)
    cyl(x,y,z,.105*s,.03*s,M['dark']); 
    prism([T(*p) for p in [(-.13*s,-.085*s),(.05*s,-.10*s),(.12*s,-.06*s),(.12*s,.06*s),(.05*s,.10*s),(-.13*s,.085*s)]],z+.03*s,z+.12*s,M['gun'],1,.015*s)
    for i in range(n):
        off=(i-(n-1)/2)*.062*s; px,py=T(.10*s,off); L=.30*s
        cx,cy=px+c*L/2,py+si*L/2
        cyl(cx,cy,z+.085*s,.0155*s,L,M['gun'],.011*s,(0,math.pi/2,ang),12)
        ex,ey=px+c*L,py+si*L; cyl(ex,ey,z+.085*s,.019*s,.03*s,M['dark'],None,(0,math.pi/2,ang),12)
def funnel(x,z,s,M,y=0,h=.24):
    o=cyl(x,y,z,.085*s,h*s,M['sup'],.075*s); o.scale=(1.35,1,1); i=cyl(x,y,z+h*s,.062*s,.012,M['black']); i.scale=(1.35,1,1)
    b=cyl(x,y,z+h*s*.72,.083*s,.035*s,M['stripe']); b.scale=(1.35,1,1)
def mast(x,z,h,M,s=1):
    cyl(x,0,z,.014*s,h,M['dark'],.008*s,None,10)
    for k,w in ((.55,.22),(.8,.15)): box(x,0,z+h*k,.014*s,w*s,.012,M['dark'],.002)
    d=cyl(x+.03*s,0,z+h*.9,.05*s,.018,M['sup'],.05*s)
def radar(x,y,z,s,M): 
    cyl(x,y,z,.02*s,.05*s,M['dark']); o=box(x,y,z+.05*s,.035*s,.2*s,.05*s,M['sup'],.008); 
def rails(pts,z,M):
    for i in range(len(pts)):
        (x0,y0),(x1,y1)=pts[i],pts[(i+1)%len(pts)]
        d=math.hypot(x1-x0,y1-y0)
        if d<1e-4: continue
        a=math.atan2(y1-y0,x1-x0); cyl((x0+x1)/2,(y0+y1)/2,z+.05,.0045,d,M['rail'],None,(0,math.pi/2,a),6)
        for k in range(max(1,int(d/.12))): 
            t=k/max(1,int(d/.12)); cyl(x0+(x1-x0)*t,y0+(y1-y0)*t,z,.004,.05,M['rail'],None,None,6)
def boat(x,y,z,s,M):
    prism([(x+p*s,y+q*s) for p,q in hullpts(.24,.085,.4,.2,.6,6)],z,z+.05*s,M['stripe'],1,.006); prism([(x+p*s*.8,y+q*s*.7) for p,q in hullpts(.24,.085,.4,.2,.6,6)],z+.05*s,z+.056*s,M['boat'],1,.002)
def aa(x,y,z,s,ang,M):
    cyl(x,y,z,.045*s,.03*s,M['dark']); 
    for o in (-.012,.012):
        cx=x+math.cos(ang)*.06*s-math.sin(ang)*o*s; cy=y+math.sin(ang)*.06*s+math.cos(ang)*o*s
        cyl(cx,cy,z+.045*s,.006*s,.12*s,M['gun'],None,(0,math.pi/2,ang),8)
def hull(L,W,M,z=.2,**k):
    p=hullpts(L,W,**k); prism(scale(p,.985,0,.93),-.12,z-.02,M['hull'],1.075,.01); prism(p,z-.03,z,M['hull'],1,.006)
    prism(scale(p,.975,0,.90),z,z+.008,M['deck'],1,.001); rails(scale(p,.985,0,.955),z+.005,M)
    # Anker, Poller, Luken
    for s in (-1,1):
        for t in (.36,-.36): cyl(L*t,s*W*.27*(.75 if t>0 else 1),z,.012,.03,M['dark'],None,None,10); 
    box(L*.40,0,z+.005,.05,.07,.025,M['dark'],.005); cyl(L*.44,0,z,.018,.02,M['dark'])
    return z+.008
def battleship(M):
    z=hull(4.72,.70,M,.22,bow=.36,stern=.13)
    turret(1.28,z,1.25,0,M,3); box(.80,0,z,.36,.36,.07,M['sup']); turret(.80,z+.07,1.25,0,M,3); turret(-1.42,z,1.25,math.pi,M,3)
    prism(scale(hullpts(1.75,.44,.22,.2,.7),1,-.25),z,z+.10,M['sup']); prism(scale(hullpts(1.05,.34,.3,.2,.7),1,.05),z+.10,z+.20,M['sup'])
    box(.36,0,z+.20,.26,.28,.13,M['sup']); box(.38,0,z+.33,.17,.34,.05,M['glass'],.01); box(.36,0,z+.38,.14,.2,.08,M['sup']); radar(.36,0,z+.46,1.1,M)
    funnel(.02,z+.2,1.15,M); funnel(-.36,z+.12,1.15,M); mast(-.14,z+.2,.5,M); box(-.80,0,z+.10,.2,.2,.12,M['sup']); radar(-.8,0,z+.22,.9,M)
    for s in (-1,1):
        for x in (.42,.10,-.22,-.55): turret(x,z,.52,s*math.pi/2*(.75 if x>0 else 1.2),M,2,s*.265)
        boat(-.62,s*.13,z+.105,.95,M); boat(-.95,s*.16,z+.02,.9,M); aa(1.72,s*.1,z,1,s*.5,M); aa(-1.02,s*.27,z,1,s*2.2,M); aa(.62,s*.25,z,1,s*1,M)
    cyl(-2.02,0,z,.15,.006,M['stripe']); cyl(-2.02,0,z+.003,.13,.006,M['deck']); box(1.9,0,z,.16,.12,.02,M['sup'],.004)
def cruiser(M):
    z=hull(3.74,.58,M,.2,bow=.38,stern=.12)
    turret(1.02,z,1.0,0,M,2); box(.66,0,z,.28,.28,.06,M['sup']); turret(.66,z+.06,1.0,0,M,2)
    prism(scale(hullpts(1.35,.38,.25,.15,.75),1,-.1),z,z+.09,M['sup']); box(.28,0,z+.09,.26,.27,.12,M['sup']); box(.31,0,z+.21,.15,.31,.045,M['glass'],.01); box(.28,0,z+.255,.12,.18,.06,M['sup']); radar(.28,0,z+.315,1,M)
    funnel(-.06,z+.09,1.0,M); mast(-.24,z+.09,.48,M); funnel(-.42,z+.09,.9,M)
    for s in (-1,1):
        boat(-.22,s*.14,z+.1,.8,M); aa(.45,s*.2,z,1,s*.9,M); aa(-.72,s*.2,z,1,s*2.2,M)
        for x in (.12,-.5): turret(x,z,.42,s*math.pi/2,M,2,s*.225)
    # Hubschrauberdeck
    cyl(-1.30,0,z,.205,.005,M['stripe']); cyl(-1.30,0,z+.002,.185,.005,M['deck']); 
    for a,b in ((-.05,0),(.05,0)): box(-1.30+a,b,z+.004,.022,.17,.005,M['stripe'],.001)
    box(-1.30,0,z+.004,.09,.022,.005,M['stripe'],.001); box(-.88,0,z,.24,.32,.14,M['sup'])
def destroyer(M):
    z=hull(2.76,.47,M,.18,bow=.42,stern=.1)
    turret(.72,z,.82,0,M,1); prism(scale(hullpts(.95,.30,.3,.12,.8),1,.0),z,z+.08,M['sup']); box(.26,0,z+.08,.22,.23,.10,M['sup']); box(.29,0,z+.18,.12,.26,.04,M['glass'],.008); radar(.25,0,z+.2,.9,M)
    funnel(-.04,z+.08,.82,M); mast(.10,z+.08,.42,M,.9); funnel(-.33,z+.03,.8,M)
    for s in (-1,1): boat(-.2,s*.12,z+.07,.65,M); aa(.44,s*.15,z,.9,s*.7,M)
    for x in (-.62,): 
        for o in (-.05,0,.05): cyl(x,o,z+.05,.021,.3,M['gun'],None,(0,math.pi/2,.6),12)
        cyl(x,0,z,.08,.03,M['dark'])
    turret(-.92,z,.78,math.pi,M,1)
    for s in (-1,1): 
        for k in range(3): cyl(-1.18+.06*k,s*.10,z,.022,.04,M['dark'],None,None,10)
def frigate(M):
    z=hull(2.76,.48,M,.18,bow=.42,stern=.08,sq=.8)
    turret(.80,z,.7,0,M,1)
    for i in range(4):
        for j in (-1,0,1): box(.46+.075*i-.07,j*.075,z,.055,.055,.012,M['dark'],.003)
    prism(scale(hullpts(.8,.34,.2,.05,.9),1,-.12),z,z+.10,M['sup']); box(.05,0,z+.10,.24,.30,.10,M['sup']); box(.09,0,z+.2,.13,.27,.035,M['glass'],.008); cyl(.0,0,z+.2,.06,.10,M['sup'],.05); 
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.062,location=(0,0,z+.33)); bpy.context.object.data.materials.append(M['stripe'])
    box(-.27,0,z+.10,.16,.2,.09,M['sup']); box(-.27,0,z+.19,.10,.12,.01,M['black'],.002)
    for s in (-1,1): boat(-.38,s*.14,z+.03,.6,M)
    box(-.50,0,z,.18,.32,.13,M['sup']); cyl(-.90,0,z,.17,.005,M['stripe']); cyl(-.90,0,z+.002,.152,.005,M['deck']); 
    for a in (-.04,.04): box(-.90+a,0,z+.004,.018,.13,.005,M['stripe'],.001)
    box(-.90,0,z+.004,.07,.018,.005,M['stripe'],.001)
def sub(M):
    # U-Boot: runder Druckkörper, Turm, Tiefenruder
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=1,location=(0,0,.02)); o=bpy.context.object; o.scale=(.90,.165,.165); o.data.materials.append(M['hull'])
    for p in o.data.polygons: p.use_smooth=True
    for v in o.data.vertices:
        if v.co.x>0: v.co.y*=1+.10*v.co.x; v.co.x=v.co.x**.8
    prism(scale(hullpts(1.5,.15,.25,.3,.4),1,-.02),.165,.192,M['deck'],1,.004)
    prism(scale(hullpts(.42,.135,.35,.4,.35),1,.14),.19,.36,M['sup'],.9,.012); prism(scale(hullpts(.28,.08,.35,.4,.35),1,.14),.36,.366,M['black'],1,.002)
    for x,h in ((.12,.16),(.2,.12),(.06,.1)): cyl(x,0,.36,.011,h,M['dark'],None,None,8)
    for s in (-1,1):
        prism([(-.80,s*.05),(-.68,s*.05),(-.72,s*.20),(-.80,s*.20)][::s],.02,.045,M['gun'],1,.004); prism([(.50,s*.14),(.62,s*.14),(.58,s*.24),(.52,s*.24)][::s],.06,.08,M['gun'],1,.004)
        prism([(.02,s*.06),(.12,s*.06),(.10,s*.16),(.05,s*.16)][::s],.29,.305,M['sup'],1,.003)
    prism([(-.88,-.012),(-.72,-.012),(-.72,.012),(-.88,.012)],.0,.24,M['gun'],1,.003); turret(.52,.19,.38,0,M,1)
KINDS={'5':(battleship,5),'4':(cruiser,4),'3a':(destroyer,3),'2':(sub,2)}
def scene(skin):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=SAMPLES; s.cycles.use_denoising=True
    s.render.threads_mode='FIXED'; s.render.threads=2; s.render.film_transparent=True; s.view_settings.view_transform='AgX'; s.view_settings.look='AgX - Medium High Contrast'; s.view_settings.exposure=-.35
    s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; bg=w.node_tree.nodes['Background']; bg.inputs[0].default_value=(.55,.72,.95,1); bg.inputs[1].default_value=.75
    k=SKINS[skin]; M={}
    M['hull']=mat('hull',k['hull'],k['metal'],k['rough'],.5 if skin=='rost' else .18); M['deck']=planks('deck',k['deck']) if k['wood'] else mat('deck',k['deck'],0,.8,.6 if skin=='rost' else .16)
    M['sup']=mat('sup',k['sup'],k['metal'],k['rough'],.6 if skin=='rost' else .1); M['gun']=mat('gun',k['gun'],max(.4,k['metal']),k['rough']*.8,.3 if skin=='rost' else .1)
    M['dark']=mat('dark',(.05,.055,.065),.4,.5); M['black']=mat('black',(.008,.008,.01),0,.9); M['stripe']=mat('stripe',k['stripe'],k['metal']*.5,.5)
    M['glass']=mat('glass',(.02,.06,.10),.2,.12); M['rail']=mat('rail',tuple(min(1,c*1.3) for c in k['sup']),.3,.5); M['boat']=mat('boat',(.62,.20,.04),0,.6)
    return s,M
def shoot(s,L,path,vert):
    # Sonne immer von links oben (Bild), auch beim senkrechten Schiff
    cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=L; co=bpy.data.objects.new('c',cam); s.collection.objects.link(co); co.location=(0,0,10); s.camera=co
    s.render.resolution_x=PX*L; s.render.resolution_y=PX
    su=bpy.data.lights.new('s','SUN'); su.energy=4.6; su.angle=.06; su.color=(1,.94,.84); so=bpy.data.objects.new('s',su); s.collection.objects.link(so)
    d=Vector((1,-1,-2.1)) if not vert else Vector((1,1,-2.1)) # senkrecht = Bild 90° im Uhrzeigersinn gedreht
    so.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=20,location=(0,0,.0)); p=bpy.context.object; p.is_shadow_catcher=True
    s.render.filepath=path; bpy.ops.render.render(write_still=True)
    for o in (co,so,p): bpy.data.objects.remove(o)
for skin in SKINS:
    if only and skin not in only and not any(o.split(':')[0]==skin for o in only): continue
    for k,(f,L) in KINDS.items():
        if only and any(':' in o for o in only) and f'{skin}:{k}' not in only: continue
        s,M=scene(skin); f(M)
        for v in (False,True): shoot(s,L,f'{OUT}/{skin}-{k}-{"v" if v else "h"}.png',v)
