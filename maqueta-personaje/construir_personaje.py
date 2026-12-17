# Personajes base del Lobby Virtual (hombre y mujer): modelo, esqueleto, props, animaciones
# y peinados.
#
# Se genera todo desde cero, así que se puede volver a correr cuantas veces haga falta:
#   blender -b --factory-startup -P maqueta-personaje/construir_personaje.py              (los dos)
#   blender -b --factory-startup -P maqueta-personaje/construir_personaje.py -- hombre    (uno solo)
#   blender -b --factory-startup -P maqueta-personaje/construir_personaje.py -- mujer
#
# Sale en la misma carpeta, para cada uno (hombre_* y mujer_*):
#   <g>.blend                el archivo de Blender para mirar o retocar
#   <g>.glb                  cuerpo + cara + props + esqueleto + animaciones (sin ropa)
#   <g>_ropa_malla.glb       la malla enteriza, pesada al mismo esqueleto
#   <g>_ropa_zapatillas.glb  las zapatillas, pesadas al mismo esqueleto
#   <g>_completo.glb         todo junto, por comodidad
# y una sola vez:
#   peinados.glb             un objeto Pelo_<Nombre> por peinado (comprimido con Draco). Sirven para los dos porque
#                            la cabeza mide igual: las coordenadas son relativas al hueso
#                            Enganche_Cabeza (la coronilla), así que se cuelgan de ese hueso.
#
# Convenciones (para las ropas y accesorios que vengan después):
#   - Unidades en metros, pies en z=0, el personaje mira hacia -Y en Blender (+Z en three.js).
#   - Un solo esqueleto, "Esqueleto", con los mismos huesos en los dos cuerpos. Los huesos de lado
#     terminan en _L / _R (izquierda / derecha del personaje). Los huesos Enganche_* no deforman:
#     son puntos para colgar accesorios.
#   - Cada prenda es una malla aparte con modificador Armature al Esqueleto y grupos de vértices
#     con los nombres de los huesos. Se exporta sola junto con el esqueleto (ver export()).
#     Como los cuerpos son distintos, cada prenda tiene una versión por cuerpo.
import bpy, bmesh, math, os, sys
from math import radians, degrees, sin, cos, pi, atan2, acos, sqrt, floor
from mathutils import Vector as V, Quaternion as Q, Matrix
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if not ARGV or 'todo' in ARGV:
    import subprocess
    for g in ('hombre', 'mujer'):
        subprocess.run([bpy.app.binary_path, '-b', '--factory-startup', '-P', os.path.abspath(__file__), '--', g], check=True)
    sys.exit(0)
GENERO = 'mujer' if 'mujer' in ARGV else 'hombre'
MUJER = GENERO == 'mujer'
print('Construyendo:', GENERO)
bpy.ops.wm.read_factory_settings(use_empty=True)
import addon_utils
addon_utils.enable('io_scene_gltf2', default_set=True)
scene = bpy.context.scene
scene.render.fps = 24
COL = scene.collection

# ---------------------------------------------------------------- materiales
def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

def material(name, color, rough=0.6, metal=0.0, alpha=1.0, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin(color), 1)
        b.inputs['Emission Strength'].default_value = emit
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        for attr, val in (('blend_method', 'BLEND'), ('surface_render_method', 'BLENDED')):
            try: setattr(m, attr, val)
            except Exception: pass
    m.use_backface_culling = True
    return m

MAT = {k: material(*v) for k, v in {
    'piel': ('Piel', '#efbc9b', 0.55),
    'malla': ('Malla', '#d8c2a3', 0.8),
    'ribete': ('Malla_Ribete', '#cbb393', 0.8),
    'zapa': ('Zapatilla', '#ddccb1', 0.75),
    'suela': ('Zapatilla_Suela', '#c9b391', 0.9),
    'blanco': ('Ojo_Blanco', '#f8f6f1', 0.25),
    'iris': ('Ojo_Iris', '#6a3f22', 0.3),
    'pupila': ('Ojo_Pupila', '#120d0b', 0.2),
    'brillo': ('Ojo_Brillo', '#ffffff', 0.1, 0.0, 1.0, 1.5),
    'ceja': ('Ceja', '#3a2616', 0.9),
    'boca': ('Boca', '#c2626b' if MUJER else '#8c4a3b', 0.5),
    'pestana': ('Pestana', '#1e130c', 0.8),
    'pelo': ('Pelo', '#3b2a1e', 0.48),
    'pelo_corto': ('Pelo_Corto', '#3b2a1e', 0.85, 0.0, 0.999),   # casco: rapado, degradés y bordes (alfa por vértice)
    'pelo_lamina': ('Pelo_Lamina', '#ffffff', 0.6),
    'cara': ('Cara', '#ffffff', 0.55),                # peinados sacados de las láminas: el color va por vértice
    'pelo_lamina_corto': ('Pelo_Lamina_Corto', '#ffffff', 0.6, 0.0, 0.999),   # su capa pegada a la cabeza (alfa por vértice)
    'vidrio': ('Vaso_Vidrio', '#eef4f5', 0.05, 0.0, 0.28),
    'cerveza': ('Vaso_Cerveza', '#e2a12e', 0.25),
    'espuma': ('Vaso_Espuma', '#fbf5e6', 0.7),
    'acero': ('Termo_Acero', '#d3d7db', 0.3, 0.85),
    'tapa': ('Termo_Tapa', '#24262b', 0.5),
    'mate': ('Mate_Calabaza', '#6a3c20', 0.6),
    'alpaca': ('Mate_Alpaca', '#c9cbcd', 0.25, 0.9),
    'yerba': ('Mate_Yerba', '#7f9b3c', 0.9),
    'carta': ('Carta_Frente', '#fbf7ec', 0.6),
    'dorso': ('Carta_Dorso', '#2f5fa8', 0.5),
}.items()}
MAT['pelo'].use_backface_culling = False     # mechones finos: se ven de los dos lados

# ---------------------------------------------------------------- medidas (lado izquierdo, +X)
# Lo que cambia entre los cuerpos. La cabeza y las alturas de los huesos son iguales en los dos,
# así que los peinados y las animaciones sirven para ambos.
BODY = dict(
    hombre=dict(oreja_dz=-0.039, oreja_esc=1.24, sh_x=0.19, palm=0.092, hand=1.0, hip_x=0.095,
                pel=(0.15, 0.11), bel=(0.137, 0.10), che=(0.17, 0.112), upc=(0.16, 0.098), nk=(0.064, 0.058),
                clv=0.07, sh=0.067, bi=0.061, el=0.049, fa=0.048, wr=0.035,
                hp=0.093, th=0.084, kn=0.061, ca=0.063, an=0.041),
    mujer=dict(oreja_dz=-0.05, oreja_esc=1.02, sh_x=0.165, palm=0.084, hand=0.88, hip_x=0.103,
               pel=(0.172, 0.122), bel=(0.115, 0.088), che=(0.148, 0.10), upc=(0.135, 0.088), nk=(0.055, 0.05),
               clv=0.058, sh=0.056, bi=0.05, el=0.041, fa=0.04, wr=0.03,
               hp=0.104, th=0.09, kn=0.056, ca=0.058, an=0.037),
)[GENERO]
A = radians(45)
D_ARM = V((cos(A), 0, -sin(A)))        # brazo en pose A, 45° abajo
N_PALM = V((-sin(A), 0, -cos(A)))      # para dónde mira la palma
FWD = V((0, -1, 0)); UP = V((0, 0, 1)); X = V((1, 0, 0)); Y = V((0, 1, 0))
SH = V((BODY['sh_x'], 0.01, 1.30)); UPPER, FORE, PALM = 0.26, 0.24, BODY['palm']
EL = SH + D_ARM * UPPER; WR = EL + D_ARM * FORE; HEND = WR + D_ARM * PALM
HX = BODY['hip_x']
HIP = V((HX, 0.0, 0.84)); KNEE = V((HX + 0.005, -0.01, 0.47)); ANK = V((HX + 0.01, 0.02, 0.085))
TOE = V((HX + 0.01, -0.085, 0.03)); TIP = V((HX + 0.01, -0.145, 0.03))
HC = V((0, -0.01, 1.60)); HR = V((0.155, 0.162, 0.178))     # centro y radios de la cabeza
HEAD_TOP = HC + V((0, 0, HR.z))                              # donde está Enganche_Cabeza
K = BODY['hand']
GRIP = WR + D_ARM * 0.055 * K + N_PALM * 0.027 * K           # centro del puño, lado palma
FINGERS = [('Indice', 0.029 * K, (0.038 * K, 0.031 * K), 0.0125 * K), ('Medio', 0.01 * K, (0.042 * K, 0.033 * K), 0.013 * K),
           ('Anular', -0.009 * K, (0.038 * K, 0.030 * K), 0.0123 * K), ('Menique', -0.027 * K, (0.031 * K, 0.025 * K), 0.011 * K)]
T0 = WR + (D_ARM * 0.024 + FWD * 0.033 + N_PALM * 0.013) * K
TDIR = (D_ARM * 0.5 + FWD * 0.7 + N_PALM * 0.45).normalized(); TLEN = (0.034 * K, 0.03 * K); TRAD = 0.0148 * K

def finger(off, lens):
    base = WR + D_ARM * (PALM - 0.014) + FWD * off
    d = (D_ARM + FWD * off * 1.5).normalized()
    p1 = base + d * lens[0]
    return base, p1, p1 + d * lens[1]

def mir(v): v = V(v); return V((-v.x, v.y, v.z))
SIDES = {'L': lambda v: V(v), 'R': mir}

# ---------------------------------------------------------------- esqueleto
arm_data = bpy.data.armatures.new('Esqueleto')
ARM = bpy.data.objects.new('Esqueleto', arm_data); COL.objects.link(ARM)
bpy.context.view_layer.objects.active = ARM; ARM.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones

def B(name, head, tail, parent=None, deform=True, z=None, connect=False):
    b = eb.new(name); b.head = V(head); b.tail = V(tail)
    if z is not None: b.align_roll(V(z))
    if parent: b.parent = eb[parent]; b.use_connect = connect
    b.use_deform = deform
    return b

B('Raiz', (0, 0, 0), (0, -0.25, 0), deform=False, z=UP)
B('Cadera', (0, 0, 0.86), (0, 0, 0.98), 'Raiz', z=FWD)
B('Columna', (0, 0, 0.98), (0, 0, 1.13), 'Cadera', z=FWD, connect=True)
B('Pecho', (0, 0, 1.13), (0, 0, 1.34), 'Columna', z=FWD, connect=True)
B('Cuello', (0, 0, 1.34), (0, 0, 1.45), 'Pecho', z=FWD, connect=True)
B('Cabeza', (0, 0, 1.45), (0, 0, 1.78), 'Cuello', z=FWD, connect=True)
B('Enganche_Cabeza', HEAD_TOP, HEAD_TOP + V((0, 0, 0.07)), 'Cabeza', deform=False, z=FWD)
B('Enganche_Espalda', (0, 0.13, 1.12), (0, 0.13, 1.24), 'Pecho', deform=False, z=Y)
for s, f in SIDES.items():
    n = f(N_PALM)
    B(f'Hombro_{s}', f((0.03, 0.01, 1.30)), f(SH), 'Pecho', z=UP)
    B(f'Brazo_{s}', f(SH), f(EL), f'Hombro_{s}', z=n, connect=True)
    B(f'Antebrazo_{s}', f(EL), f(WR), f'Brazo_{s}', z=n, connect=True)
    B(f'Mano_{s}', f(WR), f(HEND), f'Antebrazo_{s}', z=n, connect=True)
    for name, off, lens, _ in FINGERS:
        b0, b1, b2 = finger(off, lens)
        B(f'{name}1_{s}', f(b0), f(b1), f'Mano_{s}', z=n)
        B(f'{name}2_{s}', f(b1), f(b2), f'{name}1_{s}', z=n, connect=True)
    t1 = T0 + TDIR * TLEN[0]
    B(f'Pulgar1_{s}', f(T0), f(t1), f'Mano_{s}', z=n)
    B(f'Pulgar2_{s}', f(t1), f(t1 + TDIR * TLEN[1]), f'Pulgar1_{s}', z=n, connect=True)
    B(f'Enganche_Mano_{s}', f(GRIP), f(GRIP + D_ARM * 0.04), f'Mano_{s}', deform=False, z=n)
    a = SH + D_ARM * 0.12
    B(f'Enganche_Brazo_{s}', f(a), f(a + D_ARM * 0.05), f'Brazo_{s}', deform=False, z=n)
    B(f'Muslo_{s}', f(HIP), f(KNEE), 'Cadera', z=FWD)
    B(f'Pierna_{s}', f(KNEE), f(ANK), f'Muslo_{s}', z=FWD, connect=True)
    B(f'Pie_{s}', f(ANK), f(TOE), f'Pierna_{s}', z=UP, connect=True)
    B(f'Punta_{s}', f(TOE), f(TIP), f'Pie_{s}', z=UP, connect=True)
B('Prop_Carta', mir(GRIP), mir(GRIP + D_ARM * 0.04), 'Mano_R', deform=False, z=mir(N_PALM))
bpy.ops.object.mode_set(mode='OBJECT')
BONES = arm_data.bones
FINGER_BONES = {b.name for b in BONES if any(b.name.startswith(k) for k in ('Indice', 'Medio', 'Anular', 'Menique', 'Pulgar'))}

# ---------------------------------------------------------------- utilidades de malla
class MB:
    """Junta piezas (vértices, caras, material, pesos) y arma un objeto."""
    def __init__(s): s.v, s.f, s.fm, s.w, s.c = [], [], [], [], []
    def add(s, verts, faces, mat=0, weights=None, colors=None):
        o = len(s.v); s.v += [V(p) for p in verts]
        for fc in faces: s.f.append([i + o for i in fc]); s.fm.append(mat)
        for i, p in enumerate(verts):
            s.w.append(weights(V(p)) if callable(weights) else dict(weights or {}))
            s.c.append(colors(V(p)) if callable(colors) else colors[i] if isinstance(colors, list) else colors)
    def build(s, name, mats, recalc=True):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in s.v], [], s.f)
        for m in mats: me.materials.append(MAT[m])
        for i, p in enumerate(me.polygons): p.material_index = s.fm[i]; p.use_smooth = True
        if recalc:
            bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        if any(c is not None for c in s.c):     # color por vértice (lineal, RGBA)
            at = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
            for i, c in enumerate(s.c): at.data[i].color = tuple(c) if c is not None else (1, 1, 1, 1)
        ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
        groups = {}
        for i, w in enumerate(s.w):
            for g, x in w.items():
                if g not in groups: groups[g] = ob.vertex_groups.new(name=g)
                groups[g].add([i], x, 'REPLACE')
        return ob

def lathe(rings, seg=16, closed=False):
    """rings: (centro, eje_a, eje_b) o (centro, None, None) para un polo."""
    verts, faces, rows = [], [], []
    for c, ua, ub in rings:
        if ua is None: rows.append([len(verts)]); verts.append(V(c)); continue
        row = []
        for k in range(seg):
            t = 2 * pi * k / seg; row.append(len(verts)); verts.append(V(c) + ua * cos(t) + ub * sin(t))
        rows.append(row)
    pairs = list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else [])
    for a, b in pairs:
        if len(a) == 1: faces += [[a[0], b[(k + 1) % seg], b[k]] for k in range(seg)]
        elif len(b) == 1: faces += [[a[k], a[(k + 1) % seg], b[0]] for k in range(seg)]
        else: faces += [[a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]] for k in range(seg)]
    return verts, faces

def basis(a, hint=None):
    a = V(a).normalized(); h = V(hint) if hint is not None else (UP if abs(a.z) < 0.9 else X)
    u = (h - a * h.dot(a)).normalized(); return a, u, a.cross(u)

def ellipsoid(c, ax, ay, az, seg=20, nr=12):
    ax, ay, az = V(ax), V(ay), V(az)
    rings = []
    for i in range(nr + 1):
        t = -pi / 2 + pi * i / nr
        cc = V(c) + az * sin(t)
        rings.append((cc, None, None) if i in (0, nr) else (cc, ax * cos(t), ay * cos(t)))
    return lathe(rings, seg)

def sphere(c, r, seg=16, nr=10): return ellipsoid(c, X * r, Y * r, UP * r, seg, nr)

def capsule(p0, p1, r0, r1, seg=12, cap=4):
    a, u, w = basis(V(p1) - V(p0)); rings = []
    for i in range(cap + 1):
        t = -pi / 2 + (pi / 2) * i / cap; c = V(p0) + a * (r0 * sin(t))
        rings.append((c, None, None) if i == 0 else (c, u * r0 * cos(t), w * r0 * cos(t)))
    for i in range(cap + 1):
        t = (pi / 2) * i / cap; c = V(p1) + a * (r1 * sin(t))
        rings.append((c, None, None) if i == cap else (c, u * r1 * cos(t), w * r1 * cos(t)))
    return lathe(rings, seg)

def cylinder(p0, p1, r0, r1, seg=20, hint=None):
    a, u, w = basis(V(p1) - V(p0), hint)
    return lathe([(p0, None, None), (p0, u * r0, w * r0), (p1, u * r1, w * r1), (p1, None, None)], seg)

def profile(base, axis, pts, seg=24, hint=None):
    """Sólido de revolución: pts = [(altura, radio)], radio 0 en las puntas."""
    a, u, w = basis(axis, hint)
    return lathe([(V(base) + a * h, None, None) if r == 0 else (V(base) + a * h, u * r, w * r) for h, r in pts], seg)

def tube(points, normals, ra, rb, seg=8, closed=False):
    """Tubo a lo largo de un camino: ra en la dirección de la normal, rb de costado."""
    n = len(points); rings = []
    ra = ra if isinstance(ra, list) else [ra] * n; rb = rb if isinstance(rb, list) else [rb] * n
    for i, p in enumerate(points):
        if closed: t = points[(i + 1) % n] - points[i - 1]
        else: t = points[min(i + 1, n - 1)] - points[max(i - 1, 0)]
        t.normalize(); nn = V(normals[i]); nn = (nn - t * nn.dot(t)).normalized(); bb = t.cross(nn)
        rings.append((p, nn * ra[i], bb * rb[i]))
    if not closed:
        t0 = (points[1] - points[0]).normalized(); t1 = (points[-1] - points[-2]).normalized()
        rings = [(points[0] - t0 * min(ra[0], rb[0]) * 0.8, None, None)] + rings + [(points[-1] + t1 * min(ra[-1], rb[-1]) * 0.8, None, None)]
    return lathe(rings, seg, closed)

def box(c, ax, ay, az):
    c, ax, ay, az = V(c), V(ax), V(ay), V(az)
    vs = [c + ax * i + ay * j + az * k for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    # caras: +Z primero (el frente de la carta)
    return vs, [[1, 3, 7, 5], [0, 4, 6, 2], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]

def transform(verts, m): return [m @ V(p) for p in verts]

# ---------------------------------------------------------------- cuerpo (modificador Skin)
def skin_body():
    P, E, R = [], [], []
    def p(co, r): P.append(V(co)); R.append(r if isinstance(r, tuple) else (r, r)); return len(P) - 1
    Bd = BODY; back = 0.022 if MUJER else 0.012     # la mujer tiene más cola
    pel = p((0, back, 0.845), Bd['pel']); bel = p((0, 0.0, 0.99 if MUJER else 0.98), Bd['bel'])
    che = p((0, -0.005, 1.15), Bd['che']); upc = p((0, 0.008, 1.27), Bd['upc'])
    nk0 = p((0, 0.012, 1.35), Bd['nk'][0]); nk1 = p((0, 0.01, 1.50), Bd['nk'][1])
    E += [(pel, bel), (bel, che), (che, upc), (upc, nk0), (nk0, nk1)]
    for s, f in SIDES.items():
        clv = p(f((SH.x - 0.09, 0.01, 1.29)), Bd['clv']); sh = p(f(SH), Bd['sh']); bi = p(f(SH + D_ARM * 0.13), Bd['bi'])
        el = p(f(EL), Bd['el']); fa = p(f(EL + D_ARM * 0.10), Bd['fa']); wr = p(f(WR), Bd['wr'])
        E += [(upc, clv), (clv, sh), (sh, bi), (bi, el), (el, fa), (fa, wr)]
        hp = p(f((HX - 0.005, back - 0.004, 0.80)), Bd['hp']); th = p(f((HX + 0.002, 0, 0.64)), Bd['th']); kn = p(f(KNEE), Bd['kn'])
        ca = p(f((HX + 0.008, 0.016, 0.30)), Bd['ca']); an = p(f(ANK), Bd['an'])
        hl = p(f((HX + 0.01, 0.05, 0.05)), 0.034); to = p(f((HX + 0.01, -0.10, 0.045)), 0.032)
        E += [(pel, hp), (hp, th), (th, kn), (kn, ca), (ca, an), (an, to), (an, hl)]
    me = bpy.data.meshes.new('CuerpoSkin'); me.from_pydata([tuple(x) for x in P], E, [])
    ob = bpy.data.objects.new('CuerpoSkin', me); COL.objects.link(ob)
    sk = ob.modifiers.new('Skin', 'SKIN'); sk.branch_smoothing = 0.4
    if not me.skin_vertices:
        bpy.context.view_layer.objects.active = ob
        with bpy.context.temp_override(object=ob, active_object=ob): bpy.ops.mesh.customdata_skin_add()
    for i, r in enumerate(R):
        sv = me.skin_vertices[0].data[i]; sv.radius = r; sv.use_root = (i == pel)
    ss = ob.modifiers.new('Sub', 'SUBSURF'); ss.levels = 2; ss.render_levels = 2
    dg = bpy.context.evaluated_depsgraph_get()
    me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return me2

def curvas(me):
    """Curvas de la mujer: se empuja la superficie del cuerpo con campanas suaves, así se funde sola."""
    def bell(p, c, s): return math.exp(-sum(((p[i] - c[i]) / s[i]) ** 2 for i in range(3)))
    def ramp(a, b, x): t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
    for v in me.vertices:
        p = v.co.copy(); d = V()
        for sx in (1, -1):
            # busto (solo adelante)
            d += V((0.006 * sx, -0.05, 0.004)) * bell(p, (0.065 * sx, -0.09, 1.17), (0.055, 0.08, 0.05)) * ramp(0.02, -0.05, p.y)
            # cadera (hacia los costados)
            d += V((0.024 * sx, 0, 0)) * bell(p, (0.15 * sx, 0.0, 0.82), (0.08, 0.2, 0.09)) * ramp(0.0, 0.08, p.x * sx)
            # cola (atrás)
            d += V((0, 0.03, -0.005)) * bell(p, (0.07 * sx, 0.12, 0.8), (0.06, 0.08, 0.07)) * ramp(-0.02, 0.05, p.y)
        v.co = p + d
    me.update()

body_me = skin_body()
if MUJER: curvas(body_me)
body_tmp = bpy.data.objects.new('CuerpoTmp', body_me); COL.objects.link(body_tmp)
for o in list(scene.objects): o.select_set(False)
body_tmp.select_set(True); ARM.select_set(True); bpy.context.view_layer.objects.active = ARM
auto_ok = True
try: bpy.ops.object.parent_set(type='ARMATURE_AUTO')
except Exception as e: auto_ok = False; print('Pesos automáticos fallaron:', e)

def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); return (p - (a + ab * t)).length

DEFORM = [b for b in BONES if b.use_deform and b.name not in FINGER_BONES]
def fallback_weights(p):
    cands = []
    for b in DEFORM:
        if b.name.endswith('_L') and p.x < -0.02: continue
        if b.name.endswith('_R') and p.x > 0.02: continue
        cands.append((seg_dist(p, b.head_local, b.tail_local), b.name))
    cands.sort(); top = cands[:3]
    ws = {n: 1 / (d ** 4 + 1e-9) for d, n in top}; t = sum(ws.values())
    return {n: w / t for n, w in ws.items()}

names = {g.index: g.name for g in body_tmp.vertex_groups}
BV = [v.co.copy() for v in body_me.vertices]; BN = [v.normal.copy() for v in body_me.vertices]
BF = [list(p.vertices) for p in body_me.polygons]
BW, fixed = [], 0
for i, v in enumerate(body_me.vertices):
    w = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-3 and names[g.group] not in FINGER_BONES}
    t = sum(w.values())
    if t < 1e-3: w = fallback_weights(v.co); fixed += 1
    else: w = {k: x / t for k, x in w.items()}
    BW.append(w)
print(f'Cuerpo: {len(BV)} vértices, pesos automáticos={auto_ok}, vértices arreglados a mano={fixed}')
bpy.data.objects.remove(body_tmp)

kd = KDTree(len(BV))
for i, p in enumerate(BV): kd.insert(p, i)
kd.balance()
def near_weights(p, k=4):
    acc, tot = {}, 0.0
    for co, i, d in kd.find_n(p, k):
        f = 1 / (d + 1e-4); tot += f
        for g, x in BW[i].items(): acc[g] = acc.get(g, 0) + x * f
    return {g: x / tot for g, x in acc.items() if x / tot > 1e-3}

# Cuerpo final: el cuerpo de Skin más las manos (piezas con pesos exactos por dedo)
cuerpo = MB(); cuerpo.add(BV, BF, 0, None); cuerpo.w = [dict(w) for w in BW]
for s, f in SIDES.items():
    pc = WR + D_ARM * 0.045 * K
    v_, f_ = ellipsoid(f(pc), f(D_ARM) * 0.058 * K, f(FWD) * 0.046 * K, f(N_PALM) * 0.025 * K, 16, 10)
    cuerpo.add(v_, f_, 0, {f'Mano_{s}': 1.0})
    for name, off, lens, r in FINGERS:
        b0, b1, b2 = finger(off, lens)
        v_, f_ = capsule(f(b0), f(b1), r, r * 0.97, 10, 3); cuerpo.add(v_, f_, 0, {f'{name}1_{s}': 1.0})
        v_, f_ = capsule(f(b1), f(b2), r * 0.97, r * 0.9, 10, 3); cuerpo.add(v_, f_, 0, {f'{name}2_{s}': 1.0})
    t1 = T0 + TDIR * TLEN[0]; t2 = t1 + TDIR * TLEN[1]
    v_, f_ = capsule(f(T0 - TDIR * 0.01), f(t1), TRAD * 1.1, TRAD, 10, 3); cuerpo.add(v_, f_, 0, {f'Pulgar1_{s}': 1.0})
    v_, f_ = capsule(f(t1), f(t2), TRAD, TRAD * 0.9, 10, 3); cuerpo.add(v_, f_, 0, {f'Pulgar2_{s}': 1.0})

# Busto (solo mujer): dos elipsoides pegados al pecho. La malla lleva los mismos, un poco más grandes.
BUST = []   # el busto ahora sale de curvas() sobre el mismo cuerpo
for c, r in BUST:
    v_, f_ = ellipsoid(c, X * r.x, Y * r.y, UP * r.z, 24, 14); cuerpo.add(v_, f_, 0, near_weights)
CUERPO = cuerpo.build('Cuerpo', ['piel'])

# ---------------------------------------------------------------- cabeza y cara
def head_rx(z):
    k = max(0.0, (HC.z - z) / HR.z); return HR.x * (1 - 0.14 * k ** 1.5)
def surf(x, z):
    """Punto y normal de la cara (frente de la cabeza) en x, z."""
    rx = head_rx(z); q = 1 - (x / rx) ** 2 - ((z - HC.z) / HR.z) ** 2
    y = HC.y - HR.y * sqrt(max(q, 0.0)); p = V((x, y, z))
    n = V((x / rx ** 2, (y - HC.y) / HR.y ** 2, (z - HC.z) / HR.z ** 2)).normalized()
    return p, n

HEADW = {'Cabeza': 1.0}
cab = MB()
v_, f_ = ellipsoid(HC, X * HR.x, Y * HR.y, UP * HR.z, 36, 22)
v_ = [V((p.x * head_rx(p.z) / HR.x, p.y, p.z)) for p in v_]
cab.add(v_, f_, 0, HEADW)
pn, nn = surf(0, HC.z - 0.04)
NZ = 0.82 if MUJER else 1.0
v_, f_ = ellipsoid(pn + nn * 0.004 * NZ, X * 0.019 * NZ, nn * 0.016 * NZ, UP * 0.017 * NZ, 16, 10); cab.add(v_, f_, 0, HEADW)
for s, f in SIDES.items():
    # orejas como las de las láminas: más bajas y grandes, abiertas hacia atrás (de frente sobresalen)
    oe = BODY['oreja_esc']; ao = radians(35)
    v_, f_ = ellipsoid(f((HR.x * 0.93, HC.y + 0.012, HC.z + BODY['oreja_dz'])), f(V((cos(ao), -sin(ao), 0))) * 0.009 * oe,
                       f(V((sin(ao), cos(ao), 0))) * 0.028 * oe, UP * 0.04 * oe, 18, 12)
    cab.add(v_, f_, 0, HEADW)
CABEZA = cab.build('Cabeza', ['piel'])

EYE_R = 0.037
OJOS = {}
for s, f in SIDES.items():
    sx = 1 if s == 'L' else -1
    p, n = surf(0.062 * sx, HC.z + 0.003); c = p - n * 0.021; g = FWD
    o = MB()
    v_, f_ = sphere(c, EYE_R, 24, 16); o.add(v_, f_, 0, HEADW)
    v_, f_ = ellipsoid(c + g * (EYE_R - 0.0015), X * 0.0205, UP * 0.0205, g * 0.006, 24, 8); o.add(v_, f_, 1, HEADW)
    v_, f_ = ellipsoid(c + g * (EYE_R + 0.0012), X * 0.0105, UP * 0.0105, g * 0.005, 16, 8); o.add(v_, f_, 2, HEADW)
    hl = c + (g + UP * 0.45 + X * 0.3 * sx).normalized() * (EYE_R + 0.003)
    v_, f_ = sphere(hl, 0.0055, 10, 6); o.add(v_, f_, 3, HEADW)
    if MUJER:
        # línea de pestañas sobre el párpado de arriba, con una colita hacia afuera
        side = X * sx; pts, nrm = [], []
        for k in range(12):
            t = k / 11; phi = radians(160 - 150 * t) if sx > 0 else radians(20 + 150 * t)
            a = 0.66 + 0.1 * t * t
            d = (g * cos(a) + (X * cos(phi) + UP * sin(phi)) * sin(a)).normalized()
            pts.append(c + d * (EYE_R + 0.0018)); nrm.append(d)
        # el arco va de la nariz hacia afuera, así que la colita sale del último punto
        pts.append(pts[-1] + (side * 0.9 + UP * 0.6).normalized() * 0.011 + FWD * 0.002); nrm.append(nrm[-1])
        rr = [0.0016 + 0.0016 * sin(pi * min(1, i / (len(pts) - 1) * 1.1)) for i in range(len(pts))]
        v_, f_ = tube(pts, nrm, rr, [r * 1.4 for r in rr], 8); o.add(v_, f_, 4, HEADW)
    OJOS[s] = o.build(f'Ojo_{s}', ['blanco', 'iris', 'pupila', 'brillo', 'pestana'])

cejas = MB()
for s in 'LR':
    sx = 1 if s == 'L' else -1; pts, nrm, rb = [], [], []
    for k in range(9):
        t = k / 8
        if MUJER:   # más finas y más arqueadas
            x = (0.03 + 0.074 * t) * sx; z = HC.z + 0.062 + 0.018 * sin(pi * t * 0.85) - 0.008 * t
            w = 0.0075 * (1 - 0.55 * t) + 0.0015
        else:
            x = (0.025 + 0.078 * t) * sx; z = HC.z + 0.058 + 0.013 * sin(pi * t * 0.9) - 0.005 * t
            w = 0.0115 * (1 - 0.45 * t) + 0.002
        p, n = surf(x, z); pts.append(p + n * 0.005); nrm.append(n); rb.append(w)
    v_, f_ = tube(pts, nrm, 0.003 if MUJER else 0.0042, rb, 8); cejas.add(v_, f_, 0, HEADW)
CEJAS = cejas.build('Cejas', ['ceja'])

boca = MB(); pts, nrm, rb = [], [], []
MW = 0.033 if MUJER else 0.037
for k in range(11):
    u = -1 + 2 * k / 10; x = MW * u; z = HC.z - 0.088 + 0.011 * u * u
    p, n = surf(x, z); pts.append(p + n * 0.002); nrm.append(n)
    rb.append((0.0052 if MUJER else 0.0034) * (1 - 0.6 * u * u) + 0.0012)
v_, f_ = tube(pts, nrm, 0.0032 if MUJER else 0.0026, rb, 8); boca.add(v_, f_, 0, HEADW)
BOCA = boca.build('Boca', ['boca'])
# ---------------------------------------------------------------- peinados
# Los 10 peinados de las láminas de referencia (frente y espalda), en el mismo orden.
# Cada peinado es una malla rígida colgada del hueso Enganche_Cabeza, hecha de:
#   - un casco pegado al cuero cabelludo (material Pelo_Corto, con transparencia por vértice):
#     da el rapado, los degradés y los bordes suaves del nacimiento del pelo;
#   - mechones (material Pelo): tubos aplanados que siguen la cabeza ("trazar"), rulos, puntas, rastas.
# El color de vértice oscurece el fondo y los costados de cada mechón, así se ven los surcos entre
# mechones con cualquier color de pelo (el color en sí lo pone el material).
import random
exp_ = math.exp
def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def wrap(lon): return (lon + pi) % (2 * pi) - pi

def head_point(lon, lat):
    """lon 0 = frente (-Y), positivo hacia la izquierda del personaje (+X); lat 0 = altura de los ojos."""
    dz = sin(lat); z = HC.z + HR.z * dz; rx = head_rx(z)
    p = V((rx * sin(lon) * cos(lat), HC.y - HR.y * cos(lon) * cos(lat), z))
    n = V(((p.x - HC.x) / rx ** 2, (p.y - HC.y) / HR.y ** 2, (p.z - HC.z) / HR.z ** 2)).normalized()
    return p, n

def S(lon, lat, h=0.0):
    p, n = head_point(lon, lat); return p + n * h

def colgar(lon, lat, h=0.0):
    """Para el pelo largo: debajo del ecuador de la cabeza (lat < 0) cae derecho."""
    if lat >= 0: return S(lon, lat, h)
    p = S(lon, 0, h); return V((p.x, p.y, HC.z + lat * HR.z))

def normal_at(lon, lat, hang):
    if hang and lat < 0:
        p = S(lon, 0); return V((p.x, p.y - HC.y, 0)).normalized()
    return head_point(lon, lat)[1]

def interp(knots, a):
    for (a0, v0), (a1, v1) in zip(knots, knots[1:]):
        if a <= a1: return v0 + (v1 - v0) * smoothstep(a0, a1, a)
    return knots[-1][1]

def linea(knots):
    """Una latitud según el ángulo desde el frente (grados, igual de los dos lados)."""
    ks = [(radians(a), v) for a, v in knots]
    return lambda lon: interp(ks, abs(wrap(lon)))

def oreja(lon, lat):
    return exp_(-(((abs(wrap(lon)) - 1.65) / 0.26) ** 2 + ((lat + 0.07) / 0.3) ** 2) ** 2)

def g2c(g, a=1.0):
    g = max(0.0, min(1.0, g)) ** 2.2; return (g, g, g, a)

# Nacimiento del pelo corto: frente, entradas, patilla, arriba de la oreja, detrás y nuca.
NACIMIENTO = linea([(0, .70), (30, .66), (50, .52), (68, .38), (77, .08), (84, .12), (90, .30), (104, .30),
                    (116, .12), (126, -.35), (145, -.8), (180, -1.0)])

def casco(mb, alpha, thick=None, lum=None, nlon=96, nlat=64):
    """Capa pegada a la cabeza. alpha/thick/lum son funciones de (lon, lat)."""
    rows, verts, cols = [], [], []
    for j in range(nlat):
        lat = -1.3 + (pi / 2 * 0.985 + 1.3) * j / (nlat - 1)
        row = []
        for i in range(nlon):
            lon = 2 * pi * i / nlon - pi
            a = max(0.0, min(1.0, alpha(lon, lat) * (1 - oreja(lon, lat))))
            row.append(len(verts)); verts.append(S(lon, lat, 0.0012 + (thick(lon, lat) if thick else 0.0)))
            cols.append(g2c(lum(lon, lat) if lum else 0.8, a))
        rows.append(row)
    top = len(verts); verts.append(S(0, pi / 2, 0.0012 + (thick(0, pi / 2) if thick else 0.0)))
    cols.append(g2c(lum(0, pi / 2) if lum else 0.8, alpha(0, pi / 2)))
    faces = []
    for a, b in zip(rows, rows[1:]):
        for i in range(nlon):
            q = [a[i], a[(i + 1) % nlon], b[(i + 1) % nlon], b[i]]
            if max(cols[k][3] for k in q) > 0.004: faces.append(q)
    faces += [[rows[-1][i], rows[-1][(i + 1) % nlon], top] for i in range(nlon)]
    # lo lleno va opaco con los mechones (material Pelo); los bordes y degradés, transparentes (Pelo_Corto)
    for opaco in (True, False):
        fs = [f for f in faces if (min(cols[k][3] for k in f) >= 0.995) == opaco]
        used = sorted({k for f in fs for k in f}); idx = {k: n for n, k in enumerate(used)}
        if fs: mb.add([verts[k] for k in used], [[idx[k] for k in f] for f in fs], 1 if opaco else 0, None, [cols[k] for k in used])

def mecha(mb, P, N, w, t, tip=1.6, seg=6, lum=(0.42, 1.0), forma=None, rayas=None, tmin=None, mat=1, hebras=0.0, tfix=None):
    """Mechón: tubo aplanado por los puntos P (N: hacia afuera de la cabeza), ancho w y espesor t.
    Se afina hacia la punta; el color de vértice oscurece la cara de abajo y los costados."""
    n = len(P)
    if n < 2: return
    arcs = [0.0]
    for i in range(1, n): arcs.append(arcs[-1] + (P[i] - P[i - 1]).length)
    Ltot = max(arcs[-1], 1e-6)
    rings, cols = [], []
    for i in range(n):
        s = arcs[i] / Ltot
        tg = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized()
        o = V(N[i]); o = o - tg * o.dot(tg)
        o = o.normalized() if o.length > 1e-6 else basis(tg)[1]
        sd = tg.cross(o)
        k = forma(s) if forma else (1 - s ** tip) ** 0.6 * (0.6 + 0.4 * smoothstep(0, 0.2, s)) + 0.04
        tt = (tfix[i] if tfix else max(t, tmin[i] if tmin else 0.0)) * k
        rings.append((P[i], o * tt, sd * w * k))
        for j in range(seg):
            a = 2 * pi * j / seg
            g = lum[0] + (lum[1] - lum[0]) * (0.5 + 0.5 * cos(a)) ** 1.3
            if rayas: g *= 0.7 + 0.3 * (0.5 + 0.5 * sin(rayas[0] * a + rayas[1] * arcs[i]))
            if hebras: g *= 1 - hebras * (j % 2)          # hebras finas a lo largo del mechón
            cols.append(g2c(g))
    t0 = (P[1] - P[0]).normalized(); t1 = (P[-1] - P[-2]).normalized()
    r0 = min(rings[0][1].length, rings[0][2].length); r1 = min(rings[-1][1].length, rings[-1][2].length)
    rings = [(P[0] - t0 * r0 * 0.7, None, None)] + rings + [(P[-1] + t1 * (r1 * 0.7 + 0.0004), None, None)]
    cols = [g2c(lum[0])] + cols + [g2c(lum[1] * 0.85)]
    v_, f_ = lathe(rings, seg); mb.add(v_, f_, mat, None, cols)

def remuestrear(pts, step):
    """Puntos (lon, lat) del trazo, cada `step` metros aprox. (en el espacio de la cabeza)."""
    if len(pts) < 3: return pts
    keep = max(2, int(round(len(pts) * 0.005 / step)))
    idx = [round(i * (len(pts) - 1) / (keep - 1)) for i in range(keep)]
    return [pts[i] for i in idx]

def trazar(lon, lat, flow, L, hang=False, step=0.005, stop=None):
    """Sigue la cabeza desde (lon, lat) en la dirección flow(p, lon, lat) durante L metros.
    Se corta si el flujo da la vuelta (una raya) o apunta derecho contra la cabeza (un remolino)."""
    F = colgar if hang else S
    pts = [(lon, lat)]; s = 0.0; e = 1e-3; prev = None
    while s < L - 1e-9:
        p = F(lon, lat)
        dl = (F(lon + e, lat) - F(lon - e, lat)) / (2 * e)
        dt = (F(lon, lat + e) - F(lon, lat - e)) / (2 * e)
        d = flow(p, lon, lat)
        a11, a12, a22 = dl.dot(dl), dl.dot(dt), dt.dot(dt)
        b1, b2 = d.dot(dl), d.dot(dt); det = a11 * a22 - a12 * a12
        if det < 1e-12: break
        x = (b1 * a22 - b2 * a12) / det; y = (a11 * b2 - a12 * b1) / det
        v = dl * x + dt * y; ln = v.length
        if ln < 0.15 * d.length: break
        v /= ln
        if prev is not None and v.dot(prev) < -0.2: break
        prev = v
        ds = min(step, L - s); lon += x / ln * ds; lat = min(lat + y / ln * ds, pi / 2 * 0.99); s += ds
        pts.append((lon, lat))
        if stop and stop(lon, lat): break
    return pts

def semillas_flujo(region, flow, banda=0.05, ancho=0.012, s0=0.0105, seed=1, maxphi=0.6):
    """Raíces en filas a lo largo del peinado: phi = distancia hacia atrás por el flujo hasta la raya, el
    remolino o el borde; se queda con las semillas cerca de phi = 0, banda, 2*banda... (como tejas)."""
    out = []
    for lon, lat in semillas(region, s0, seed):
        back = trazar(lon, lat, lambda p, lo, la: -flow(p, lo, la), maxphi, step=0.003,
                      stop=lambda lo, la: not region(lo, la))
        phi = (len(back) - 1) * 0.003 + 1e-6
        if phi % banda < s0 * s0 / ancho: out.append((lon, lat, phi))
    return out

def semillas(region, spacing, seed=1, jit=0.4):
    """Puntos repartidos parejo sobre la cabeza (espiral de Fibonacci) que cumplen region(lon, lat)."""
    R = 0.165; n = int(4 * pi * R * R / spacing ** 2); rnd = random.Random(seed); out = []
    ga = pi * (3 - sqrt(5))
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n; r = sqrt(max(0.0, 1 - z * z)); th = ga * i
        lat = math.asin(z) + rnd.uniform(-jit, jit) * spacing / R
        lon = atan2(r * cos(th), -r * sin(th)) + rnd.uniform(-jit, jit) * spacing / R / max(cos(lat), 0.25)
        if region(lon, lat): out.append((lon, lat))
    return out

def capa(mb, seeds, flow, L, h, w, t, hang=False, stop=None, onda=None, tip=1.6, seg=6, lum=(0.42, 1.0),
         relleno=0.0, rnd=None, rstep=0.016, rayas=None, extra=None, hebras=0.0, tlim=None, raiz=0.0):
    """Un mechón por semilla, trazado sobre la cabeza. h(u, lon, lat): altura sobre el cuero cabelludo
    (u = 0 raíz .. 1 punta). onda = (amplitud, largo de onda): ondulado de costado."""
    rnd = rnd or random.Random(7); F = colgar if hang else S
    for sd_ in seeds:
        lon0, lat0 = sd_[0], sd_[1]; phi = sd_[2] if len(sd_) > 2 else None
        path = trazar(lon0, lat0, flow, L(lon0, lat0) if callable(L) else L, hang, stop=stop)
        path = remuestrear(path, rstep)
        if len(path) < 3: continue
        n = len(path); P, N, T = [], [], []
        for i, (lo, la) in enumerate(path):
            u = i / (n - 1); hh = h(u, lo, la) + (extra(lon0, lat0, u) if extra else 0.0)
            if phi is not None: hh += 0.0035 * (1 - smoothstep(0.0, 0.3, phi))   # las de arriba tapan las raíces de abajo
            if raiz: hh -= raiz * (1 - smoothstep(0.0, 0.15, u))   # la raíz nace del cuero cabelludo, sin dientes en el borde
            P.append(F(lo, la, hh)); N.append(normal_at(lo, la, hang))
            T.append(hh * relleno)
        if onda:
            amp, lam = onda[0], onda[1]; arc = 0.0; Q_ = []
            if len(onda) > 2 and not onda[2]: phi = None      # cada mechón con su propia onda
            ph = (2 * pi * phi / lam + rnd.uniform(-0.7, 0.7)) if phi is not None else rnd.uniform(0, 2 * pi)   # casi en fase con las vecinas
            if len(onda) > 3: ph = onda[3](lon0, lat0, sd_[2] if len(sd_) > 2 else 0.0) + rnd.uniform(-0.1, 0.1)   # en fase por grupos: mechones gruesos
            for i in range(n):
                if i: arc += (P[i] - P[i - 1]).length
                tg = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized(); sd = tg.cross(N[i]).normalized()
                env = smoothstep(0.0, 0.06, arc + (phi or 0.0))
                Q_.append(P[i] + (sd * 0.92 + N[i] * 0.25) * amp * env * sin(2 * pi * arc / lam + ph))
            P = Q_
        ww = w * rnd.uniform(0.9, 1.1); tt = t * rnd.uniform(0.9, 1.1)
        TF = [min(tt, tlim(lo, la)) for lo, la in path] if tlim else None   # más finos donde el pelo es corto
        mecha(mb, P, N, ww, tt, tip, seg, lum, tmin=T if relleno else None, rayas=rayas, hebras=hebras, tfix=TF)

def bolita(mb, lon, lat, h, r, rz=0.8, lum=(0.3, 1.0)):
    p, n = head_point(lon, lat); c = p + n * h; a, u, w_ = basis(n)
    v_, f_ = ellipsoid(c, u * r, w_ * r, n * r * rz, 8, 5)
    mb.add(v_, f_, 1, None, [g2c(lum[0] + (lum[1] - lum[0]) * smoothstep(-0.9, 0.9, (V(q) - c).dot(n) / (r * rz))) for q in v_])

def rulo(mb, c, ax, R=0.0065, turns=1.4, length=0.016, r=0.0042, ph=0.0, lum=(0.3, 1.0)):
    """Rulo en espiral (un resorte corto) alrededor del eje ax."""
    a, u, w_ = basis(ax); P, N = [], []
    m = 12
    for i in range(m):
        s = i / (m - 1); th = ph + 2 * pi * turns * s; rad = u * cos(th) + w_ * sin(th)
        P.append(c + rad * R + a * (length * (s - 0.5))); N.append(rad + a * 0.3)
    mecha(mb, P, N, r, r * 0.85, seg=6, lum=lum, forma=lambda s: 0.6 + 0.4 * sin(pi * min(1.0, 0.15 + s * 0.85)))

def degrade(mb, top, lo, thick=0.006, base=0.3):
    """Casco con degradé: lleno arriba de top(lon), se va desvaneciendo hasta lo(lon)."""
    casco(mb, lambda lon, lat: smoothstep(lo(lon), top(lon) + 0.02, lat) ** 1.5,
          thick=lambda lon, lat: thick * smoothstep(top(lon) - 0.03, top(lon) + 0.03, lat),
          lum=lambda lon, lat: 0.85 - (0.85 - base) * smoothstep(top(lon) - 0.05, top(lon) + 0.04, lat))

def pos(lon, lat): return head_point(lon, lat)[0]

PEINADOS = {}
def peinado(name):
    def deco(fn):
        mb = MB(); fn(mb); PEINADOS[name] = mb; return fn
    return deco

# 1 ------------------------------------------------------------- rapado
@peinado('Rapado')
def _(mb):
    casco(mb, lambda lon, lat: 0.97 * smoothstep(NACIMIENTO(lon) - 0.03, NACIMIENTO(lon) + 0.045, lat),
          thick=lambda lon, lat: 0.0035, lum=lambda lon, lat: 0.82)

# 2 ------------------------------------------------------------- rulitos apretados con degradé
TOP2 = linea([(0, .68), (40, .62), (70, .50), (110, .46), (150, .40), (180, .38)])
LO2 = linea([(0, .66), (40, .58), (68, .30), (77, .04), (84, .10), (92, .30), (104, .30), (118, .04), (145, -.75), (180, -1.0)])
@peinado('Rulitos con degradé')
def _(mb):
    degrade(mb, TOP2, LO2, 0.006)
    rnd = random.Random(2)
    for lon, lat in semillas(lambda lo, la: la > TOP2(lo) - 0.01, 0.0125, seed=2):
        r = 0.0088 * rnd.uniform(0.85, 1.15); bolita(mb, lon, lat, 0.006 + r * 0.45, r, 0.85)

# 3 ------------------------------------------------------------- clásico con raya al costado
# Los peinados lisos (3, 4, 6, 8, 9) tienen un volumen vol(lon, lat): el casco llega hasta ahí y los
# mechones, anchos y finitos, van apoyados encima. Así la forma queda lisa y se ven las mechas.
def costados_cortos(mb, vol, lum_top=0.72, rebaje=0.25):
    """Casco de los cortos: costados al ras y nuca rebajada (se aclara hacia abajo)."""
    back = lambda lon: smoothstep(radians(100), radians(165), abs(wrap(lon)))
    casco(mb, lambda lon, lat: smoothstep(NACIMIENTO_CORTE(lon) - 0.03, NACIMIENTO_CORTE(lon) + 0.03 + rebaje * back(lon), lat),
          thick=lambda lon, lat: max(0.0, vol(lon, lat) - 0.0045),
          lum=lambda lon, lat: lum_top + (0.8 - lum_top) * (1 - smoothstep(0.25, 0.7, lat)))

def subida(lon, lat, ancho=0.12):
    """0 en el nacimiento del pelo, 1 un poco más arriba: el volumen arranca de a poco desde la frente."""
    return smoothstep(NACIMIENTO(lon) - 0.02, NACIMIENTO(lon) + ancho, lat)

# Nuca rebajada (láminas 3 y 4): libre detrás de las orejas y angosta hacia el cuello.
NACIMIENTO_CORTE = linea([(0, .70), (30, .66), (50, .52), (68, .38), (77, .02), (84, .02), (90, .25), (100, .15),
                          (110, -.18), (125, -.45), (150, -.75), (180, -.92)])
STOP_CORTO = lambda lon, lat: lat < NACIMIENTO_CORTE(lon) + 0.04
REGION_CORTO = lambda lon, lat: lat > NACIMIENTO(lon) + 0.02 and (lat > 0.45 or pos(lon, lat).y > 0.0)
REGION_TODO = lambda lon, lat: lat > NACIMIENTO_CORTE(lon) + 0.02
PX3 = -0.05                        # la raya: del lado derecho del personaje (-X)
def vol3(lon, lat):
    """Lámina 3: copete alto adelante que sube y se va para atrás, más alto del lado izquierdo;
    arriba ~2 cm, atrás baja de a poco hasta la nuca, costados al ras."""
    p = pos(lon, lat); dx = p.x - PX3
    top = smoothstep(0.3, 0.85, lat)
    izq = smoothstep(-0.02, 0.05, dx)
    copete = 0.05 * exp_(-((p.y + 0.08) / 0.09) ** 2) * (0.55 + 0.45 * izq) * smoothstep(0.45, 0.72, lat)
    atras = 0.014 * smoothstep(0.0, 0.1, p.y) * smoothstep(-0.75, 0.3, lat)
    raya = 0.008 * exp_(-(dx / 0.009) ** 2) * smoothstep(0.05, -0.02, p.y) * top
    return 0.005 + (0.024 * top + copete) * subida(lon, lat, 0.04) + atras - raya

@peinado('Clásico al costado')
def _(mb):
    costados_cortos(mb, vol3, rebaje=0.1)
    def flow(p, lon, lat):
        if p.y > 0.04: return (-UP + Y * 0.25 + X * 0.15).normalized()            # atrás: para abajo
        if p.y < -0.06: return (UP + Y * 0.8 + X * (0.55 if p.x > PX3 else -0.15)).normalized()   # adelante todo sube
        if p.x > PX3:
            return (X * 0.6 + Y - UP * 0.5).normalized()                           # arriba: atrás y a la izquierda
        return (-X * 0.4 + Y - UP * 0.6).normalized()                              # lado de la raya: atrás y abajo
    capa(mb, semillas_flujo(REGION_TODO, flow, 0.06, 0.009, seed=3), flow, 0.17,
         lambda u, lon, lat: vol3(lon, lat) - 0.0005 - 0.004 * (1 - smoothstep(0, 0.25, u)) - 0.003 * smoothstep(0.75, 1, u),
         0.009, 0.0022, stop=STOP_CORTO, tip=2.5, seg=6,
         lum=(0.8, 1.0), rnd=random.Random(3), rstep=0.008, hebras=0.1, tlim=lambda lon, lat: 0.0015 + 0.5 * vol3(lon, lat))

# 4 ------------------------------------------------------------- jopo con textura
def vol4(lon, lat):
    p = pos(lon, lat); top = smoothstep(0.35, 0.85, lat)
    q = 0.08 * exp_(-((p.y + 0.07) / 0.08) ** 2) * exp_(-((p.x - 0.02) / 0.12) ** 2)
    return 0.004 + (0.022 * top + q) * subida(lon, lat, 0.06)

@peinado('Jopo')
def _(mb):
    costados_cortos(mb, vol4)
    def flow(p, lon, lat):
        if p.y > 0.035: return (-UP + X * 0.55 + Y * 0.1).normalized()      # atrás: remolino hacia la izquierda
        if p.y < -0.02: return (UP + X * 0.8 + Y * 0.45).normalized()       # adelante: sube y se vuelca
        return (X + Y * 0.8 - UP * 0.6).normalized()
    capa(mb, semillas_flujo(REGION_CORTO, flow, 0.05, 0.009, seed=4), flow, 0.13,
         lambda u, lon, lat: vol4(lon, lat) + 0.0015 + 0.004 * sin(pi * u),
         0.009, 0.0026, stop=STOP_CORTO, tip=2.2, lum=(0.78, 1.0), onda=(0.004, 0.06), rnd=random.Random(4), rstep=0.008, hebras=0.1, raiz=0.006)

# 5 ------------------------------------------------------------- rulos sueltos con degradé
TOP5 = linea([(0, .60), (40, .58), (70, .56), (110, .50), (150, .42), (180, .40)])
LO5 = linea([(0, .58), (40, .52), (68, .36), (77, .10), (84, .14), (92, .32), (104, .32), (118, .10), (145, -.7), (180, -.95)])
@peinado('Rulos con degradé')
def _(mb):
    degrade(mb, TOP5, LO5, 0.008, 0.22)
    rnd = random.Random(5)
    for lon, lat in semillas(lambda lo, la: la > TOP5(lo), 0.016, seed=51):
        r = 0.011 * rnd.uniform(0.85, 1.15); bolita(mb, lon, lat, 0.008 + r * 0.5, r, 0.8, (0.2, 0.8))
    for lon, lat in semillas(lambda lo, la: la > TOP5(lo) - 0.02, 0.018, seed=52):
        p, n = head_point(lon, lat)
        front = abs(wrap(lon)) < 0.75 and lat < TOP5(lon) + 0.18
        if front:   # los de adelante caen sobre la frente
            ax = (-UP + FWD * 0.6 + n * 0.2).normalized(); c = p + n * 0.02 + ax * 0.008
        else:
            ax = (n + V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.5).normalized()
            c = p + n * (0.022 + rnd.uniform(0, 0.007))
        rulo(mb, c, ax, R=0.0062 * rnd.uniform(0.9, 1.2), turns=rnd.uniform(1.2, 1.7), length=0.015 * rnd.uniform(0.9, 1.3),
             r=0.0043, ph=rnd.uniform(0, 2 * pi))

# 6 ------------------------------------------------------------- ondulado mediano
LINE6 = linea([(0, .64), (35, .60), (55, .50), (72, .36), (90, .28), (110, .15), (140, -.6), (180, -1.0)])
STOP6 = linea([(0, .50), (30, .48), (55, .34), (75, .12), (100, .06), (130, -.6), (180, -1.05)])
def vol6(lon, lat): return 0.018 + 0.02 * smoothstep(0.2, 1.0, lat)
@peinado('Ondulado')
def _(mb):
    casco(mb, lambda lon, lat: smoothstep(LINE6(lon) - 0.03, LINE6(lon) + 0.05, lat),
          thick=lambda lon, lat: vol6(lon, lat) - 0.0045, lum=lambda lon, lat: 0.7)
    CX, CY = 0.015, 0.02          # remolino de la coronilla: de ahí sale todo
    def flow(p, lon, lat):
        d = V((p.x - CX, p.y - CY, 0))
        if p.y < -0.04: d += X * (0.08 if p.x > CX else -0.08)   # el flequillo se abre a los costados
        return (d.normalized() - UP * 0.6).normalized()
    capa(mb, semillas_flujo(lambda lon, lat: lat > LINE6(lon) + 0.03, flow, 0.05, 0.009, seed=6), flow, 0.13,
         lambda u, lon, lat: vol6(lon, lat) + 0.002 + 0.012 * smoothstep(0.75, 1.0, u),
         0.010, 0.003, stop=lambda lon, lat: lat < STOP6(lon), tip=2.4, lum=(0.76, 1.0), rstep=0.008, hebras=0.1,
         onda=(0.01, 0.08, True, lambda lon0, lat0, phi: 2 * pi * phi / 0.08 + 0.9 * floor(lon0 / 0.3)), rnd=random.Random(6), raiz=0.006)

# 7 ------------------------------------------------------------- puntas desordenadas
@peinado('Puntas')
def _(mb):
    line = linea([(0, .66), (30, .62), (50, .50), (68, .38), (77, .10), (84, .14), (90, .30), (104, .30),
                  (116, .08), (128, -.35), (152, -.8), (180, -1.0)])
    casco(mb, lambda lon, lat: smoothstep(line(lon) - 0.025, line(lon) + 0.04, lat),
          thick=lambda lon, lat: 0.008 * smoothstep(0.2, 0.7, lat), lum=lambda lon, lat: 0.5)
    rnd = random.Random(7)
    for lon, lat in semillas(lambda lo, la: la > line(lo) + 0.02, 0.0165, seed=7):
        p, n = head_point(lon, lat)
        front = abs(wrap(lon)) < 0.8 and lat < 0.95
        g = (Y * 0.5 - UP * 0.6); g = (g - n * g.dot(n))
        if front: g = (FWD * 0.2 - UP * 0.8 + X * rnd.uniform(-0.5, 0.5)); g = g - n * g.dot(n)
        lift = (0.55 if front else 0.35 + 0.75 * smoothstep(0.2, 1.25, lat))
        b = smoothstep(0.0, 0.08, p.y) * (1 - smoothstep(0.85, 1.25, lat))      # atrás: puntas acostadas hacia abajo
        if b > 0: gd = -UP - n * (-UP).dot(n); g = g.normalized().lerp(gd.normalized(), b); lift = lift * (1 - b) + 0.16 * b
        rv = V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * (0.45 - 0.2 * b)
        d = (n * lift + g.normalized() * 0.8 + rv).normalized()
        ln = rnd.uniform(0.032, 0.058) * (0.8 if front else 1.0)
        base = p + n * 0.004; P, N = [], []
        for i in range(8):
            s = i / 7; P.append(base + d * ln * s + g.normalized() * 0.012 * s * s); N.append(n)
        mecha(mb, P, N, 0.019 * rnd.uniform(0.85, 1.15), 0.009, seg=6, lum=(0.38, 1.0),
              forma=lambda s: (1 - s) ** 1.05 * (0.75 + 0.25 * smoothstep(0, 0.2, s)) + 0.02)

# 8 ------------------------------------------------------------- para atrás, hasta la nuca
LINE8 = linea([(0, .66), (30, .62), (50, .50), (68, .38), (77, .10), (84, .14), (90, .30), (104, .30),
               (116, .0), (140, -.8), (180, -1.05)])
def vol8(lon, lat):
    p = pos(lon, lat)
    sube = smoothstep(LINE8(lon) - 0.02, LINE8(lon) + 0.12, lat)
    return 0.007 + (0.036 * smoothstep(0.35, 0.95, lat) * smoothstep(0.14, -0.06, p.y) + 0.013 * smoothstep(0.2, 1.0, lat)) * sube
@peinado('Para atrás')
def _(mb):
    casco(mb, lambda lon, lat: smoothstep(LINE8(lon) - 0.03, LINE8(lon) + 0.04, lat),
          thick=lambda lon, lat: vol8(lon, lat) - 0.0045, lum=lambda lon, lat: 0.7)
    def flow(p, lon, lat):
        return (Y - UP * (0.04 + 1.6 * smoothstep(0.0, 0.07, p.y))).normalized()
    def h(u, lon, lat):
        back = smoothstep(0.06, 0.12, pos(lon, lat).y)
        return vol8(lon, lat) + 0.0015 + 0.012 * smoothstep(0.8, 1.0, u) * back   # las puntas se abren en la nuca
    region = lambda lon, lat: lat > LINE8(lon) + 0.02 and not (0.9 < abs(wrap(lon)) < 2.0 and lat < 0.36)
    capa(mb, semillas_flujo(region, flow, 0.06, 0.009, seed=8), flow, 0.15, h, 0.009, 0.0022, rstep=0.008, hebras=0.1,
         stop=lambda lon, lat: lat < -1.08 or (lat < LINE8(lon) - 0.02), tip=3.0, lum=(0.78, 1.0),
         onda=(0.002, 0.06), rnd=random.Random(8), raiz=0.006)

# 9 ------------------------------------------------------------- largo ondulado con raya al medio
LINE9 = linea([(0, .64), (35, .60), (55, .48), (72, .30), (95, .15), (130, -.5), (180, -.95)])
END9 = linea([(0, -1.05), (70, -1.08), (100, -1.15), (180, -1.4)])
def vol9(lon, lat): return 0.016 + 0.018 * smoothstep(0.7, 0.0, lat) + 0.04 * smoothstep(0.0, -1.1, lat)
@peinado('Largo ondulado')
def _(mb):
    casco(mb, lambda lon, lat: smoothstep(LINE9(lon) - 0.03, LINE9(lon) + 0.05, lat),
          thick=lambda lon, lat: vol9(lon, lat) - 0.0045, lum=lambda lon, lat: 0.66)
    def flow(p, lon, lat):
        if p.y < 0.03: d = V((1.0 if p.x >= 0 else -1.0, 0.12, 0))
        else: d = V((p.x * 3, 1.0, 0))
        a = abs(wrap(lon))
        d = d.normalized() - UP * (0.1 + 0.8 * smoothstep(0.75, 1.1, a))      # adelante va de costado, no baja por la frente
        d += FWD * 0.3 * smoothstep(1.0, 1.7, a) * smoothstep(0.1, -0.2, lat)   # lo de los costados cae un poco hacia adelante
        return d.normalized()
    capa(mb, semillas_flujo(lambda lon, lat: lat > LINE9(lon) + 0.03, flow, 0.09, 0.009, seed=9), flow, 0.5,
         lambda u, lon, lat: vol9(lon, lat) + 0.002, 0.012, 0.0035, hang=True, hebras=0.1,
         stop=lambda lon, lat: lat < END9(lon), tip=2.2, lum=(0.72, 1.0),
         onda=(0.017, 0.13, True, lambda lon0, lat0, phi: 2 * pi * phi / 0.13 + 0.9 * floor(lon0 / 0.35)),
         raiz=0.006, rnd=random.Random(9), rstep=0.01, extra=lambda lon0, lat0, u: 0.008 * smoothstep(0.3, 1.3, lat0))

# 10 ------------------------------------------------------------ rastas con rodete
TOP10 = linea([(0, .70), (40, .64), (70, .55), (110, .52), (150, .46), (180, .44)])
LO10 = linea([(0, .68), (40, .60), (68, .32), (77, .06), (84, .12), (92, .30), (104, .30), (118, .05), (145, -.75), (180, -1.0)])
@peinado('Rastas con rodete')
def _(mb):
    degrade(mb, TOP10, LO10, 0.004, 0.25)
    rnd = random.Random(10)
    BB = S(pi, 1.28)                           # donde nace el rodete (arriba, apenas atrás)
    BC = BB + V((0, -0.004, 0.012))            # base del rodete
    RAYAS = (3, 230)                           # el retorcido de las rastas
    def flow(p, lon, lat): return (BB - p).normalized()
    stop = lambda lon, lat: (pos(lon, lat) - BB).length < 0.045
    for lon, lat in semillas(lambda lo, la: la > TOP10(lo) + 0.01, 0.019, seed=10):
        path = remuestrear(trazar(lon, lat, flow, 0.4, stop=stop), 0.01)
        P = [S(lo, la, 0.0055 + 0.006 * i / max(1, len(path) - 1)) for i, (lo, la) in enumerate(path)]
        N = [head_point(lo, la)[1] for lo, la in path]
        last = P[-1]; hv = V((last.x - BC.x, last.y - BC.y, 0))
        hv = hv.normalized() if hv.length > 1e-4 else FWD
        e1 = BC + hv * 0.04 + UP * 0.004; e2 = BC + hv * 0.025 + UP * 0.02
        P += [e1, e2]; N += [hv, hv]
        mecha(mb, P, N, 0.0058, 0.0058, seg=6, lum=(0.35, 1.0), rayas=RAYAS,
              forma=lambda s: 0.75 + 0.25 * sin(pi * min(1.0, 0.1 + s * 0.9)))
    # el rodete: tres rastas gruesas enroscadas en espiral, ancho abajo y angosto arriba
    for k in range(3):
        ph = 2 * pi * k / 3; P, N = [], []
        for i in range(60):
            s = i / 59; th = ph + 2 * pi * 2.6 * s; rad = V((cos(th), sin(th), 0))
            P.append(BC + rad * (0.046 - 0.026 * s) + UP * (0.058 * s)); N.append((rad + UP * 0.5).normalized())
        mecha(mb, P, N, 0.0085, 0.0085, seg=6, lum=(0.3, 1.0), rayas=RAYAS, forma=lambda s: 0.85 + 0.15 * sin(pi * s))
    # puntas sueltas que caen desde arriba del rodete
    top = BC + UP * 0.058
    for ang in (-2.4, -1.5, -0.7, 0.1, 0.9, 1.9, 2.8):
        d = V((sin(ang), -cos(ang), 0)); start = top + d * 0.008; P, N = [], []
        ln = rnd.uniform(0.07, 0.095)
        for i in range(12):
            s = i / 11; P.append(start + d * ln * 0.75 * s + UP * ln * (0.25 * s - 0.95 * s * s)); N.append((UP + d).normalized())
        mecha(mb, P, N, 0.0062, 0.0062, seg=6, lum=(0.3, 1.0), rayas=RAYAS,
              forma=lambda s: 0.85 - 0.25 * smoothstep(0.7, 1.0, s))

PELOS = {}
for name, mb in PEINADOS.items():
    PELOS[name] = mb.build('Pelo_' + name.replace(' ', '_'), ['pelo_corto', 'pelo'])
    print('Peinado', name, len(mb.v), 'vértices', 'z min %.3f' % min(p.z for p in mb.v), 'y max %.3f' % max(p.y for p in mb.v))

# Peinados armados desde las láminas (ver peinados_lamina.py): reemplazan a los hechos a mano.
sys.path.insert(0, HERE)
import importlib, peinados_lamina; importlib.reload(peinados_lamina)
_oz = HC.z + BODY['oreja_dz']; _ox = HR.x * 0.93 + 0.028 * BODY['oreja_esc'] * sin(radians(35)) * 0.5
peinados_lamina.OREJAS = __import__('numpy').array([[-_ox, HC.y + 0.012, _oz], [_ox, HC.y + 0.012, _oz]])
peinados_lamina.Z_OREJA = _oz - 0.01
LAMINA = [int(x) for x in os.environ.get('PELO_LAMINA', '1,2,3,4,5,6,7,8,9,10').split(',') if x]
for _k in LAMINA:
    _name = list(PEINADOS)[_k - 1]; _real = 'Pelo_' + _name.replace(' ', '_')
    _viejo = PELOS[_name]; _viejo.name = _real + '_viejo'; bpy.data.objects.remove(_viejo)
    PELOS[_name] = peinados_lamina.construir(_k, _real, CABEZA, CUERPO, MAT['pelo_lamina'], MAT['pelo_lamina_corto'], COL)

# ---------------------------------------------------------------- ropa: malla enteriza
OFFSET = 0.008
def suit_cut(p):
    if p.z > 1.30 and sqrt(p.x ** 2 + (p.y - 0.01) ** 2) < 0.078: return True   # cuello
    if p.z < 0.095: return True                                                # tobillos
    for f in SIDES.values():
        d = f(D_ARM); w = f(WR)
        if (p - w).dot(d) > -0.012 and seg_dist(p, f(SH), w + d) < 0.1: return True  # muñecas
    return False

keep = [not suit_cut(p) for p in BV]
remap, sv, sw = {}, [], []
for i, p in enumerate(BV):
    if keep[i]: remap[i] = len(sv); sv.append(p + BN[i] * OFFSET); sw.append(BW[i])
sf = [[remap[i] for i in fc] for fc in BF if all(keep[i] for i in fc)]
malla = MB(); malla.add(sv, sf, 0, None); malla.w = [dict(w) for w in sw]

def boundary_loops(nverts, faces):
    cnt = {}
    for fc in faces:
        for a, b in zip(fc, fc[1:] + fc[:1]):
            k = (min(a, b), max(a, b)); cnt[k] = cnt.get(k, 0) + 1
    adj = {}
    for (a, b), c in cnt.items():
        if c == 1: adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    loops, seen = [], set()
    for start in adj:
        if start in seen: continue
        loop, prev, cur = [start], None, start; seen.add(start)
        while True:
            nxt = [x for x in adj[cur] if x != prev and x not in seen]
            if not nxt: break
            prev, cur = cur, nxt[0]; seen.add(cur); loop.append(cur)
        loops.append(loop)
    return loops

for loop in boundary_loops(len(sv), sf):
    if len(loop) < 8: continue
    pts = [sv[i].copy() for i in loop]
    for _ in range(4):
        pts = [(pts[i - 1] + pts[i] * 2 + pts[(i + 1) % len(pts)]) / 4 for i in range(len(pts))]
    step = max(1, len(pts) // 40); pts = pts[::step]
    cen = sum(pts, V()) / len(pts)
    nrm = [(p - cen) for p in pts]
    v_, f_ = tube(pts, nrm, 0.0065, 0.0065, 8, closed=True)
    malla.add(v_, f_, 1, near_weights)
for c, r in BUST:
    v_, f_ = ellipsoid(c, X * (r.x + OFFSET), Y * (r.y + OFFSET), UP * (r.z + OFFSET), 24, 14); malla.add(v_, f_, 0, near_weights)
MALLA = malla.build('Ropa_Malla', ['malla', 'ribete'])

# ---------------------------------------------------------------- ropa: zapatillas
# mocasines bajos como los de las láminas: planta casi rectangular de puntas redondas, la punta más baja que
# el talón, y una suela fina apenas más ancha que el capellada
def cuadrar(v_, c, r, n=3.2):
    out = []
    for p in v_:
        u = [(p[i] - c[i]) / r[i] for i in range(3)]
        q = [math.copysign(abs(u[0]) ** (2 / n), u[0]), math.copysign(abs(u[1]) ** (2 / n), u[1]), u[2]]
        out.append(V((c[0] + q[0] * r[0], c[1] + q[1] * r[1], c[2] + q[2] * r[2])))
    return out
zap = MB()
for s, f in SIDES.items():
    c = f((HX + 0.01, -0.035, 0.047)); r = (0.056, 0.12, 0.052)
    v_, f_ = ellipsoid(c, X * r[0], Y * r[1], UP * r[2], 28, 16)
    v_ = cuadrar(v_, c, r)
    def alto(p):
        t = min(1, max(0, (p.y - c.y + r[1]) / (2 * r[1])))          # 0 punta, 1 talón
        z = p.z if p.z > 0.014 else 0.014 + (p.z - 0.014) * 0.1
        return V((p.x, p.y, z if z <= 0.047 else 0.047 + (z - 0.047) * (0.72 + 0.28 * t)))
    v_ = [alto(p) for p in v_]
    zap.add(v_, f_, 0, near_weights)
    c2 = f((HX + 0.01, -0.035, 0.011)); r2 = (0.0585, 0.1225, 0.011)
    v_, f_ = ellipsoid(c2, X * r2[0], Y * r2[1], UP * r2[2], 28, 8)
    zap.add(cuadrar(v_, c2, r2), f_, 1, near_weights)
ZAPATILLAS = zap.build('Ropa_Zapatillas', ['zapa', 'suela'])

SKINNED = [CUERPO, CABEZA, OJOS['L'], OJOS['R'], CEJAS, BOCA, MALLA, ZAPATILLAS]
for ob in SKINNED:
    ob.parent = ARM
    m = ob.modifiers.new('Esqueleto', 'ARMATURE'); m.object = ARM

# ---------------------------------------------------------------- props enganchados a huesos
def socket(bone):
    b = BONES[bone]; return b.matrix_local.copy()

def attach(ob, bone):
    b = BONES[bone]
    tail = b.matrix_local.copy(); tail.translation = b.tail_local
    ob.parent = ARM; ob.parent_type = 'BONE'; ob.parent_bone = bone
    ob.matrix_parent_inverse = (ARM.matrix_world @ tail).inverted()
    ob.matrix_basis = ARM.matrix_world @ socket(bone)

def prop(name, bone, parts, mats):
    mb = MB()
    for v_, f_, mi in parts: mb.add(v_, f_, mi)
    ob = mb.build(name, mats); attach(ob, bone); return ob

# Marco de cada enganche de mano: Y = hacia los dedos, Z = sale de la palma, X = Y×Z.
# El pulgar queda en -X en la mano izquierda y en +X en la derecha.
TH = {'L': -1, 'R': 1}

def vaso(s):
    up = X * TH[s]; c = UP * 0.037
    base = c - up * 0.05
    parts = [(*profile(base, up, [(0, 0), (0, 0.031), (0.13, 0.038), (0.13, 0)], 28, hint=UP), 0),
             (*profile(base, up, [(0.006, 0), (0.006, 0.028), (0.098, 0.0335), (0.098, 0)], 24, hint=UP), 1),
             (*profile(base, up, [(0.097, 0), (0.097, 0.0336), (0.112, 0.035), (0.114, 0)], 24, hint=UP), 2)]
    return prop('Vaso', f'Enganche_Mano_{s}', parts, ['vidrio', 'cerveza', 'espuma'])

def mate(s):
    up = X * TH[s]; c = UP * 0.044; base = c - up * 0.04
    gourd = [(0, 0), (0.004, 0.022), (0.02, 0.038), (0.045, 0.043), (0.07, 0.035), (0.088, 0.028), (0.09, 0)]
    rim_pts = [base + up * 0.089 + (UP * cos(2 * pi * k / 24) + Y * sin(2 * pi * k / 24)) * 0.029 for k in range(24)]
    p0 = base + up * 0.07 + Y * 0.008; p1 = base + up * 0.165 + Y * 0.03 - UP * 0.01
    parts = [(*profile(base, up, gourd, 28, hint=UP), 0),
             (*tube(rim_pts, [p - (base + up * 0.089) for p in rim_pts], 0.0042, 0.0042, 8, closed=True), 1),
             (*profile(base, up, [(0.085, 0), (0.085, 0.026), (0.091, 0.0262), (0.092, 0)], 20, hint=UP), 2),
             (*cylinder(p0, p1, 0.0035, 0.0035, 10), 1),
             (*ellipsoid(p1, (p1 - p0).normalized() * 0.008, X * 0.0045, (p1 - p0).normalized().cross(X) * 0.0025, 10, 6), 1)]
    return prop('Mate', f'Enganche_Mano_{s}', parts, ['mate', 'alpaca', 'yerba'])

def termo(s):
    # enganche del brazo: Y baja por el brazo, Z mira al cuerpo, X va hacia adelante (TH).
    # El termo va casi parado, apretado entre el brazo y las costillas, con la tapa arriba
    # cerca de la axila y apenas inclinado hacia adelante.
    top = (-Y * cos(radians(22)) - UP * sin(radians(22)) + X * TH[s] * 0.2).normalized()
    c = UP * 0.085 + Y * 0.08 + X * TH[s] * 0.03
    back = c - top * 0.16
    parts = [(*profile(back, top, [(0, 0), (0, 0.04), (0.012, 0.043), (0.24, 0.043), (0.245, 0)], 28, hint=X), 0),
             (*profile(back, top, [(0.24, 0), (0.24, 0.038), (0.30, 0.034), (0.305, 0)], 24, hint=X), 1),
             (*cylinder(back + top * 0.27 + X * TH[s] * 0.03, back + top * 0.285 + X * TH[s] * 0.05, 0.008, 0.006, 10), 1)]
    return prop('Termo', f'Enganche_Brazo_{s}', parts, ['acero', 'tapa'])

def carta(c, u, v, n):
    vs, fs = box(c, u * 0.045, v * 0.029, n * 0.0009)
    return [(vs, [fs[0]], 0), (vs, fs[1:], 1)]

def cartas(s):
    # el abanico sale por encima de los dedos, un poco inclinado hacia el pulgar
    up = (Y + X * TH[s] * 0.5).normalized(); pivot = UP * 0.032 - Y * 0.01; parts = []
    for k, ang in enumerate((-18, 0, 18)):
        q = Q(UP, radians(ang) * TH[s]); u = q @ up; v = UP.cross(u)
        for vs, fs, mi in carta(pivot + u * 0.075 + UP * 0.0022 * k, u, v, UP):
            parts.append((vs, fs, mi))
    return prop('Cartas', f'Enganche_Mano_{s}', parts, ['carta', 'dorso'])

def carta_suelta():
    parts = []
    for vs, fs, mi in carta(Y * 0.04 + UP * 0.006, Y, X, UP): parts.append((vs, fs, mi))
    return prop('Carta', 'Prop_Carta', parts, ['carta', 'dorso'])

PROPS = [vaso('R'), mate('L'), termo('L'), cartas('L'), carta_suelta()]

# ---------------------------------------------------------------- forma y colores de la lámina de giro
# El personaje de arriba se deforma (con el esqueleto y los peinados) hasta que su silueta sea la de
# referencias/cuerpo-<genero>.webp, con los colores de la lámina (ver ajuste_lamina.py). La cara lleva pintado
# el dibujo de la lámina (ojos, cejas, boca); piel, malla y zapatillas son lisas. CUERPO_LAMINA=0 arma el viejo.
CARA_LAMINA = os.environ.get('CUERPO_LAMINA', '1') == '1'
if CARA_LAMINA:
    import ajuste_lamina; importlib.reload(ajuste_lamina)
    _info = ajuste_lamina.ajustar(GENERO, ARM, [CUERPO, CABEZA, OJOS['L'], OJOS['R'], CEJAS, BOCA, MALLA, ZAPATILLAS]
                                  + list(PELOS.values()), SH, WR, D_ARM)
    ajuste_lamina.colores(_info, CABEZA, MAT)
    ajuste_lamina.pegar_capas(CABEZA, [PELOS[list(PEINADOS)[_k - 1]] for _k in LAMINA])
    for _o in (OJOS['L'], OJOS['R'], CEJAS, BOCA): bpy.data.objects.remove(_o)
    BONES = arm_data.bones
    HIP = BONES['Muslo_L'].head_local.copy(); KNEE = BONES['Pierna_L'].head_local.copy(); ANK = BONES['Pie_L'].head_local.copy()
    HEAD_TOP = BONES['Enganche_Cabeza'].head_local.copy()

# ---------------------------------------------------------------- poses
REST_Q = {b.name: b.matrix_local.to_quaternion() for b in BONES}
def rdir(name): b = BONES[name]; return (b.tail_local - b.head_local).normalized()
def AX(axis, deg): return Q(V(axis).normalized(), radians(deg))
def RX(a): return AX(X, a)
def RY(a): return AX(Y, a)
def RZ(a): return AX(UP, a)
def hinge(name, toward): return rdir(name).cross(V(toward)).normalized()
def mq(q): return Q((q.w, q.x, -q.y, -q.z))   # espejo izquierda -> derecha

def ang(v): return degrees(atan2(-v.y, -v.z))
T_0 = KNEE - HIP; S_0 = ANK - KNEE
L1 = V((0, T_0.y, T_0.z)).length; L2 = V((0, S_0.y, S_0.z)).length
def leg_ik(hip_off, ty, tz):
    H = V((0, HIP.y + hip_off.y, HIP.z + hip_off.z)); v = V((0, ty, tz)) - H
    D = max(min(v.length, L1 + L2 - 1e-4), abs(L1 - L2) + 1e-3)
    cl = lambda x: max(-1.0, min(1.0, x))
    a1 = degrees(acos(cl((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D))))
    a2 = degrees(acos(cl((L2 * L2 + D * D - L1 * L1) / (2 * L2 * D))))
    th1 = ang(v) + a1; th2 = ang(v) - a2
    return th1 - ang(T_0), (th1 - th2) - (ang(T_0) - ang(S_0)), th2 - ang(S_0)

SIDE_DEF = dict(clav=0, clavf=0, down=38, fwd=0, inw=0, twist=0, elbow=12, fside=0, ftwist=0,
                wflex=0, wside=0, curl=0.25, thumb=0.2, thigh=0, tout=0, knee=0, foot=0, toe=0)
PLANT = (ANK.y, ANK.z, 0, 0)

def compose(sp):
    rot, loc, scl = {}, {}, {}
    def pyr(t): p, y, r = t; return RZ(y) @ RY(r) @ RX(p)
    hip = V(sp.get('hip', (0, 0, 0))); loc['Cadera'] = hip; loc['Raiz'] = V(sp.get('root', (0, 0, 0)))
    hrot = sp.get('hrot', (0, 0, 0))
    for b, k in (('Cadera', 'hrot'), ('Columna', 'spine'), ('Pecho', 'chest'), ('Cuello', 'neck'), ('Cabeza', 'head')):
        rot[b] = pyr(sp.get(k, (0, 0, 0)))
    scl['Prop_Carta'] = max(sp.get('card', 0.0), 0.001)
    for s in 'LR':
        a = dict(SIDE_DEF); a.update(sp.get('both', {})); a.update(sp.get(s, {}))
        ik = sp.get('ik', {}).get(s) if isinstance(sp.get('ik'), dict) else sp.get('ik')
        if ik is not None:
            ty, tz, pitch, toe = ik
            th, kn, shin = leg_ik(hip, ty, tz)
            a['thigh'], a['knee'], a['foot'], a['toe'] = th - hrot[0], kn, shin + pitch, toe
        qs = {}
        qs['Hombro'] = RZ(-a['clavf']) @ RY(-a['clav'])
        qs['Brazo'] = RZ(-a['inw']) @ RX(-a['fwd']) @ RY(a['down']) @ AX(rdir('Brazo_L'), a['twist'])
        qs['Antebrazo'] = RY(a['fside']) @ AX(hinge('Antebrazo_L', FWD), a['elbow']) @ AX(rdir('Antebrazo_L'), a['ftwist'])
        qs['Mano'] = AX(hinge('Mano_L', N_PALM), a['wflex']) @ AX(hinge('Mano_L', FWD), a['wside'])
        for fn, *_ in FINGERS:
            qs[fn + '1'] = AX(hinge(fn + '1_L', N_PALM), a['curl'] * 70)
            qs[fn + '2'] = AX(hinge(fn + '2_L', N_PALM), a['curl'] * 85)
        qs['Pulgar1'] = AX(hinge('Pulgar1_L', N_PALM - FWD * 0.6), a['thumb'] * 30)
        qs['Pulgar2'] = AX(hinge('Pulgar2_L', N_PALM), a['thumb'] * 50)
        qs['Muslo'] = RX(-a['thigh']) @ RY(-a['tout'])
        qs['Pierna'] = RX(a['knee']); qs['Pie'] = RX(a['foot']); qs['Punta'] = RX(-a['toe'])
        for k, q in qs.items(): rot[f'{k}_{s}'] = q if s == 'L' else mq(q)
    return rot, loc, scl

def merge(base, over):
    out = dict(base)
    for k, v in over.items():
        if k in ('L', 'R', 'both') and k in out: d = dict(out[k]); d.update(v); out[k] = d
        else: out[k] = v
    return out

# ---- poses base
def stand(t=0.0, **over):
    b = sin(2 * pi * t)
    sp = dict(hip=(0, 0, -0.006 + 0.003 * b), spine=(2, 0, 0), chest=(-1.0 * b, 0, 0), head=(-2 + 0.6 * b, 0, 0),
              both=dict(down=38, elbow=12, fwd=-2 + 0.8 * b), ik=PLANT)
    return merge(sp, over)

SEAT_HIP = (0, 0.36, -0.26)
def seated(t=0.0, **over):
    b = sin(2 * pi * t)
    sp = dict(hip=SEAT_HIP, spine=(1, 0, 0), chest=(-1.0 * b, 0, 0), head=(3 + 0.6 * b, 2 * sin(pi * t), 0),
              both=dict(down=34, fwd=32, elbow=52, wflex=-8, curl=0.35), ik=PLANT)
    return merge(sp, over)

STRIDE = 0.24   # medio paso: un ciclo de 32 cuadros avanza 4*STRIDE*0.6/0.6 ≈ 0,8 m
def foot_track(p):
    if p < 0.6:
        q = p / 0.6; y = -STRIDE + 2 * STRIDE * q; pitch = 0.0
        if q < 0.12: pitch = -12 * (1 - q / 0.12)
        if q > 0.72: pitch = 26 * (q - 0.72) / 0.28
        z = ANK.z + max(0.0, 0.11 * sin(radians(pitch)))
        return (y, z, pitch, max(pitch, 0))
    q = (p - 0.6) / 0.4; sm = q * q * (3 - 2 * q)
    y = STRIDE - 2 * STRIDE * sm; pitch = 26 + (-12 - 26) * sm
    z = ANK.z + max(0.0, 0.11 * sin(radians(pitch))) * (1 - sm) + 0.055 * sin(pi * q)
    return (y, z, pitch, max(pitch, 0) * (1 - q))

def walk(f, L=None, R=None):
    s = f / 32; c = cos(2 * pi * s)
    bob = -0.052 + 0.018 * (0.5 + 0.5 * cos(4 * pi * (s - 0.3)))
    armL = dict(fwd=-16 * c, elbow=16 + 10 * max(0, -c), down=38); armR = dict(fwd=16 * c, elbow=16 + 10 * max(0, c), down=38)
    if L: armL.update(L)
    if R: armR.update(R)
    return dict(hip=(0, 0, bob), spine=(5, 0, 0), chest=(0, 4 * c, 0), head=(-4, -3 * c, 0),
                L=armL, R=armR, ik={'L': foot_track(s % 1), 'R': foot_track((s + 0.5) % 1)})

# ---------------------------------------------------------------- acciones
ARM.animation_data_create()
ACTIONS = []
def action(name, frames):
    act = bpy.data.actions.new(name); act.use_fake_user = True; ARM.animation_data.action = act
    prev = {}
    for fr, sp in frames:
        rot, loc, scl = compose(sp)
        for pb in ARM.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            R = REST_Q[pb.name]; q = R.inverted() @ rot.get(pb.name, Q()) @ R
            if pb.name in prev and prev[pb.name].dot(q) < 0: q.negate()
            prev[pb.name] = q.copy()
            pb.rotation_quaternion = q; pb.location = R.inverted() @ loc.get(pb.name, V())
            sc = scl.get(pb.name, 1.0); pb.scale = (sc, sc, sc)
            for path in ('rotation_quaternion', 'location', 'scale'):
                pb.keyframe_insert(path, frame=fr, group=pb.name)
    for fc in act.fcurves:
        if 'Prop_Carta' in fc.data_path and fc.data_path.endswith('scale'):
            for k in fc.keyframe_points: k.interpolation = 'CONSTANT'
    ARM.animation_data.action = None
    tr = ARM.animation_data.nla_tracks.new(); tr.name = name
    tr.strips.new(name, int(frames[0][0]), act); tr.mute = True
    ACTIONS.append(act)

def loop(n, fn, step=4): return [(f, fn(f / n)) for f in range(0, n + 1, step)]

action('Parado', loop(48, lambda t: stand(t), 6))
action('Caminar', [(f, walk(f)) for f in range(0, 33, 2)])

lean = dict(hip=(0, 0.10, -0.08), spine=(22, 0, 0), chest=(8, 0, 0), head=(-12, 0, 0), both=dict(fwd=24, elbow=28, down=36), ik=PLANT)
mid = dict(hip=(0, 0.27, -0.2), spine=(15, 0, 0), chest=(4, 0, 0), head=(-6, 0, 0), both=dict(fwd=30, elbow=40, down=35), ik=PLANT)
action('Sentarse', [(0, stand(0)), (10, lean), (20, mid), (30, seated(0))])
action('Sentado', loop(48, lambda t: seated(t), 6))

def barra(t):
    b = sin(2 * pi * t)
    return dict(hip=(0.015, 0.06, -0.012), hrot=(0, 0, -2), spine=(10, 0, 2), chest=(9 - 0.8 * b, 0, 0), neck=(-6, 0, 0), head=(-6, 6 * sin(pi * t), 0),
                both=dict(down=30, fwd=42, inw=22, elbow=68, curl=0.35, wflex=-5),
                ik={'L': PLANT, 'R': (ANK.y + 0.06, ANK.z + 0.04, 32, 20)})
action('ApoyarseBarra', loop(60, barra, 6))

def cards_pose(t=0.0, **over):
    b = sin(2 * pi * t)
    sp = seated(t, chest=(6 - b, 0, 0), head=(16 + b, 0, 0),
                L=dict(down=32, fwd=50, inw=30, elbow=52, ftwist=-80, wflex=50, curl=0.55, thumb=0.35),
                R=dict(down=32, fwd=50, inw=32, elbow=52, ftwist=-80, wflex=50, curl=0.6, thumb=0.4))
    return merge(sp, over)
action('SentadoCartas', loop(48, cards_pose, 6))
action('TirarCarta', [
    (0, cards_pose(0)),
    (8, cards_pose(0.1, card=1.0, R=dict(down=26, fwd=50, inw=40, elbow=98, curl=0.5, thumb=0.5, wflex=0))),
    (14, cards_pose(0.2, card=1.0, R=dict(down=30, fwd=40, inw=14, elbow=110, curl=0.5, thumb=0.5, wflex=-25))),
    (20, cards_pose(0.3, card=1.0, chest=(10, 0, 0), R=dict(down=26, fwd=72, inw=6, elbow=22, curl=0.45, thumb=0.5, wflex=20))),
    (22, cards_pose(0.35, card=0.0, chest=(10, 0, 0), R=dict(down=26, fwd=74, inw=6, elbow=18, curl=0.1, thumb=0.1, wflex=22))),
    (28, cards_pose(0.5, R=dict(down=28, fwd=55, inw=10, elbow=50, curl=0.25, wflex=0))),
    (36, cards_pose(0.75))])

# saludar: levanta el brazo derecho, saluda de un lado a otro y lo baja
frames = [(0, stand(0))]
for i, f in enumerate(range(8, 41, 4)):
    frames.append((f, stand(f / 48, head=(-4, 0, -6), R=dict(down=-92, fwd=14, elbow=58, twist=-75, fside=22 if i % 2 else -18, curl=0.05, thumb=0.0))))
frames.append((48, stand(1.0)))
action('Saludar', frames)

def festejo(f):
    s = f / 18; air = sin(pi * (s % 1))   # 0 en el piso, 1 arriba
    crouch = 1 - air
    return dict(root=(0, 0, 0.075 * max(0.0, air - 0.25) / 0.75), hip=(0, 0, -0.075 * crouch ** 2),
                spine=(6 * crouch - 3, 0, 0), chest=(-6 * air, 0, 0), head=(-10 * air, 0, 0),
                both=dict(down=-100 - 25 * air, fwd=8, elbow=60 - 40 * air, curl=1.0, thumb=0.9),
                ik={'L': (ANK.y, ANK.z, 14 * air, 14 * air), 'R': (ANK.y, ANK.z, 14 * air, 14 * air)})
action('Festejar', [(f, festejo(f)) for f in range(0, 37, 3)])

VASO_ARM = dict(down=38, fwd=6, elbow=86, curl=0.82, thumb=0.65, wflex=0)
action('LlevarVaso', loop(48, lambda t: stand(t, R=VASO_ARM), 6))
action('CaminarVaso', [(f, walk(f, R=VASO_ARM)) for f in range(0, 33, 2)])
MATE_ARM = dict(down=17, fwd=6, elbow=88, curl=0.82, thumb=0.65)
action('LlevarMate', loop(48, lambda t: stand(t, L=MATE_ARM), 6))
action('CaminarMate', [(f, walk(f, L=MATE_ARM)) for f in range(0, 33, 2)])

# pose de descanso para exportar
for pb in ARM.pose.bones:
    pb.rotation_quaternion = Q(); pb.location = V(); pb.scale = (1, 1, 1)
scene.frame_set(0)

# ---------------------------------------------------------------- guardar y exportar
# Los peinados quedan en el .blend colgados de la coronilla, escondidos: se prenden de a uno para mirarlos.
hb = BONES['Enganche_Cabeza']; tail = hb.matrix_local.copy(); tail.translation = hb.tail_local
for ob in PELOS.values():
    ob.parent = ARM; ob.parent_type = 'BONE'; ob.parent_bone = 'Enganche_Cabeza'
    ob.matrix_parent_inverse = tail.inverted(); ob.matrix_basis = Matrix.Identity(4)
    ob.hide_set(True); ob.hide_render = True

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, f'{GENERO}.blend'))

def export(filename, objs, anims, armature=True, colors=False, fino=True):
    for o in list(scene.objects): o.select_set(False)
    for o in ([ARM] if armature else []) + objs: o.select_set(True)
    bpy.context.view_layer.objects.active = ARM if armature else objs[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(HERE, filename), export_format='GLB', use_selection=True,
        export_animations=anims, export_animation_mode='ACTIONS', export_def_bones=False,
        export_force_sampling=True, export_anim_slide_to_zero=True, export_reset_pose_bones=True,
        export_yup=True, export_apply=False, export_skins=True, export_morph=False,
        export_cameras=False, export_lights=False, export_vertex_color='ACTIVE' if colors else 'MATERIAL',
        export_draco_mesh_compression_enable=colors, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14 if fino else 12, export_draco_normal_quantization=12 if fino else 8,
        export_draco_color_quantization=10 if fino else 8)                  # los peinados, más livianos
    print('Exportado', filename)

CARA = [CABEZA] if CARA_LAMINA else [CABEZA, OJOS['L'], OJOS['R'], CEJAS, BOCA]
export(f'{GENERO}.glb', [CUERPO] + CARA + PROPS, True, colors=CARA_LAMINA)
export(f'{GENERO}_ropa_malla.glb', [MALLA], False)          # así se exporta cualquier prenda nueva
export(f'{GENERO}_ropa_zapatillas.glb', [ZAPATILLAS], False)
export(f'{GENERO}_completo.glb', [CUERPO] + CARA + [MALLA, ZAPATILLAS] + PROPS, True, colors=CARA_LAMINA)

if not MUJER:
    # peinados.glb: copias sueltas, con la coronilla en el origen (ahí se cuelgan en three.js)
    copies = []
    for name, ob in PELOS.items():
        real = ob.name; ob.name = real + '_tmp'
        me = ob.data.copy(); me.transform(Matrix.Translation(-HEAD_TOP))
        c = bpy.data.objects.new(real, me); COL.objects.link(c); copies.append(c)
    export('peinados.glb', copies, False, armature=False, colors=True, fino=False)
print('Listo', GENERO, [a.name for a in ACTIONS], 'peinados:', list(PELOS))
