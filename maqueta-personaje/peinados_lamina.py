"""Peinados sacados de las láminas (referencias/peinados-{frente,espalda,costado}.webp).

Cada lámina tiene 10 peinados (5 columnas x 2 filas) vistos de frente (girado unos 30 grados hacia la
derecha del personaje), de espalda y de costado (lado derecho). Para cada peinado:

1. Se recorta el pelo de cada vista por color (silueta).
2. La cabeza de las láminas no tiene las mismas proporciones que la nuestra, así que cada vista se adapta a
   nuestra cabeza con un mapeo radial: lo que está dentro de la cabeza se escala, y lo que sobresale
   (el volumen del pelo) conserva su espesor en metros.
3. El volumen del pelo es lo que cae dentro de las siluetas en todas las vistas y fuera de la cabeza
   (casco visual), y se convierte en malla lisa.
4. El color de cada vértice se toma de la lámina que mejor lo ve, así el pelo queda pintado como en la imagen.

Se usa desde construir_personaje.py: construir(numero, nombre, ...) devuelve el objeto del peinado.
"""
import os, bpy, bmesh, numpy as np
from math import radians, sin, cos, pi
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, 'referencias', 'peinados-%s.webp')
TH = radians(30)          # cuánto está girada la vista "de frente" de la lámina
CHIN_ROW = 300
ASIMETRICOS = {3, 4}
Z_ASIM = 1.70             # arriba de esto el lado izquierdo de los asimétricos no se toma del derecho
Z_OREJA = 1.58            # debajo de esto (orejas, nuca) el pelo no se despega más de ESPESOR_BAJO de la cabeza
ESPESOR_BAJO = {6: 0.025, 7: 0.03, 8: 0.03, 9: None}
PUNTAS = {7}              # puntas filosas: casi sin suavizar
SOLO_CAPA = {1}           # el rapado es sólo la capa pegada      # con raya o jopo de costado: el lado izquierdo no es el derecho espejado            # fila del mentón en las celdas (las tres láminas están alineadas igual)
CELL_H = 430
FILA2 = {'frente': 7, 'espalda': 6, 'costado': 10}   # la segunda fila de dibujos está un poco más arriba (medido por la remera)

_cache = {}
DEBUG = None   # dict: guarda los vóxeles y las vistas de cada peinado (para comparar con la lámina)

def _load(v):
    if v not in _cache:
        im = bpy.data.images.load(REF % v); w, h = im.size
        _cache[v] = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3].copy()
        bpy.data.images.remove(im)
    return _cache[v]

def _cell(v, k):
    a = _load(v); c, r = k % 5, k // 5
    x0 = int(c * 307.2); y0 = r * (512 - FILA2[v])
    return a[y0:y0 + CELL_H, x0:x0 + 307]

def _dil(m):
    o = m.copy(); o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]; return o

def _ero(m):
    o = m.copy(); o[1:] &= m[:-1]; o[:-1] &= m[1:]; o[:, 1:] &= m[:, :-1]; o[:, :-1] &= m[:, 1:]; return o

def _hueco_chico(h, maximo=400):
    """De los huecos encerrados por el pelo, sólo los chicos (los grandes pueden ser la cara)."""
    out = np.zeros_like(h); pend = h.copy()
    while pend.any():
        ys, xs = np.nonzero(pend); r = np.zeros_like(h); r[ys[0], xs[0]] = True
        while True:
            n = _dil(r) & h
            if (n == r).all(): break
            r = n
        pend &= ~r
        if r.sum() <= maximo: out |= r
    return out

def _componente(m):
    """La parte conexa del pelo que toca su punto más alto (deja afuera cejas, ojos y ropa)."""
    ys, xs = np.nonzero(m)
    if not len(ys): return m
    puente = _dil(_dil(m)); i = np.argmin(ys); r = np.zeros_like(m); r[ys[i], xs[i]] = True
    while True:
        n = _dil(r) & puente
        if (n == r).all(): return r & m
        r = n

def mascara_pelo(c, k):
    mx = c.max(-1); mn = c.min(-1); sat = (mx - mn) / np.maximum(mx, 1e-4)
    if k == 7:   # rubio: más amarillo que la piel
        r, g, b = c[..., 0], c[..., 1], c[..., 2]
        hue = np.where(mx == r, ((g - b) / np.maximum(mx - mn, 1e-4)) / 6.0, 0.0)
        m = (hue > 0.078) & (sat > 0.3) & (mx > 0.3)
        m |= (mx < 0.62) & (sat > 0.2) & (hue > 0.07)
    else:
        m = ((mx < 0.62) & (sat > 0.2)) | (mx < 0.3)
    m[CHIN_ROW + 100:] = False
    m = _componente(m)
    # sin agujeritos: las sombras entre mechones también son pelo (cierre morfológico + huecos encerrados)
    c2 = _dil(_dil(_dil(m)))
    c2 = _ero(_ero(_ero(c2)))
    afuera = np.zeros_like(c2); afuera[0, :] = afuera[-1, :] = afuera[:, 0] = afuera[:, -1] = True
    afuera &= ~c2
    while True:
        n = _dil(afuera) & ~c2
        if (n == afuera).all(): break
        afuera = n
    return c2 | _hueco_chico(~afuera & ~c2)

def cobertura(c, mk):
    """0..1: cuánto pelo hay en cada píxel (los degradés quedan a medias). Sólo lo conectado al pelo."""
    mx = c.max(-1); a = np.clip((0.93 - mx) / 0.45, 0, 1)
    reg = mk.copy(); zona = a > 0.12
    while True:
        n = _dil(reg) & (zona | mk)
        if (n == reg).all(): break
        reg = n
    return np.maximum(mk.astype(np.float32), a * reg)

def figura(c, corte=CHIN_ROW):
    """Cabeza + cuello de la lámina (todo lo que no es fondo), cortada a la altura del mentón."""
    mx = c.max(-1); mn = c.min(-1); sat = (mx - mn) / np.maximum(mx, 1e-4)
    f = ~((sat < 0.08) & (mx > 0.7)); f[corte:] = False
    return f

# ---------------------------------------------------------------- vistas
# Cada vista: dirección hacia la cámara y proyección (x, y, z) -> (u, v) en metros, u a la derecha de la imagen.
def _proj(vista, P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    if vista == 'espalda': return np.stack([-x, z], 1)
    if vista == 'costado': return np.stack([-y, z], 1)
    c, s = cos(TH), sin(TH); return np.stack([x * c - y * s, z], 1)
CAM = {'espalda': V((0, 1, 0)), 'costado': V((-1, 0, 0)), 'frente': V((-sin(TH), -cos(TH), 0))}

NB = 180   # cubetas de ángulo
OREJAS = np.array([[-0.156, 0.0, 1.59], [0.156, 0.0, 1.59]])    # centro de nuestras orejas
OREJA_BAJA = {'frente': 41, 'espalda': 46, 'costado': 40}         # píxeles que la oreja de la lámina está más abajo
OREJA_RADIO = 0.055
def _radios(q):
    """q: puntos 2D normalizados al centro. Radio máximo por ángulo, sin las orejas (apertura morfológica)."""
    a = ((np.arctan2(q[:, 1], q[:, 0]) + pi) / (2 * pi) * NB).astype(int) % NB
    r = np.zeros(NB); np.maximum.at(r, a, np.hypot(q[:, 0], q[:, 1]))
    # cubetas vacías: interpolar
    idx = np.nonzero(r > 0)[0]
    r = np.interp(np.arange(NB), np.concatenate([idx - NB, idx, idx + NB]), np.concatenate([r[idx]] * 3))
    w = 7   # ±14 grados: saca protuberancias angostas como las orejas
    ext = np.concatenate([r[-w:], r, r[:w]])
    mn = np.array([ext[i:i + 2 * w + 1].min() for i in range(NB)])
    ext = np.concatenate([mn[-w:], mn, mn[:w]])
    return np.array([ext[i:i + 2 * w + 1].max() for i in range(NB)])

class Mapa:
    """Mapeo de nuestra vista (metros) a la celda de la lámina (píxeles)."""
    def __init__(s, vista, head_pts, fig):
        uv = _proj(vista, head_pts)
        lo, hi = uv.min(0), uv.max(0)
        s.co = (lo + hi) / 2; s.ho = (hi - lo) / 2
        ys, xs = np.nonzero(fig)
        px = np.stack([xs.astype(float), -ys.astype(float)], 1)      # v hacia arriba
        lo, hi = px.min(0), px.max(0)
        s.cs = (lo + hi) / 2; s.hs = (hi - lo) / 2
        s.Ro = _radios((uv - s.co) / s.ho); s.Rs = _radios((px - s.cs) / s.hs)
        s.k = s.ho[0] / s.hs[0]          # metros por píxel
        # OREJA_BAJA se midió con las orejas viejas en z=1.59; si las nuestras bajan, la lámina se corre menos
        s.orejas = _proj(vista, OREJAS); s.baja = OREJA_BAJA[vista] - (1.59 - OREJAS[0, 2]) / s.k
        s.vista = vista
    def a_lamina(s, uv):
        """uv (N, 2) en metros -> (x, y) en píxeles de la celda."""
        q = (uv - s.co) / s.ho; rn = np.hypot(q[:, 0], q[:, 1]); al = np.arctan2(q[:, 1], q[:, 0])
        b = ((al + pi) / (2 * pi) * NB) % NB; i0 = b.astype(int) % NB; f = b - np.floor(b)
        Ro = s.Ro[i0] * (1 - f) + s.Ro[(i0 + 1) % NB] * f; Rs = s.Rs[i0] * (1 - f) + s.Rs[(i0 + 1) % NB] * f
        ca, sa = np.cos(al), np.sin(al)
        dentro = rn <= Ro
        rin = rn * Rs / np.maximum(Ro, 1e-6)
        P_in = s.cs + np.stack([rin * ca * s.hs[0], rin * sa * s.hs[1]], 1)
        # afuera: espesor en metros conservado
        Bo = s.co + np.stack([Ro * ca * s.ho[0], Ro * sa * s.ho[1]], 1)
        do = np.stack([ca * s.ho[0], sa * s.ho[1]], 1); do /= np.linalg.norm(do, axis=1, keepdims=True)
        d = np.einsum('ij,ij->i', uv - Bo, do) / s.k
        Bs = s.cs + np.stack([Rs * ca * s.hs[0], Rs * sa * s.hs[1]], 1)
        ds = np.stack([ca * s.hs[0], sa * s.hs[1]], 1); ds /= np.linalg.norm(ds, axis=1, keepdims=True)
        P_out = Bs + ds * np.maximum(d, 0)[:, None]
        P = np.where(dentro[:, None], P_in, P_out)
        out = np.stack([P[:, 0], -P[:, 1]], 1)
        # las orejas de la lámina están más abajo que las nuestras: se corre la zona de alrededor para que coincidan
        d2 = np.min([np.sum((uv - o) ** 2, axis=1) for o in s.orejas], axis=0)
        out[:, 1] += s.baja * np.exp(-d2 / OREJA_RADIO ** 2)
        return out

def _muestra(img, xy):
    """Bilineal; afuera de la celda devuelve el borde."""
    h, w = img.shape[:2]
    x = np.clip(xy[:, 0], 0, w - 1.001); y = np.clip(xy[:, 1], 0, h - 1.001)
    x0 = x.astype(int); y0 = y.astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    if img.ndim == 2: img = img[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    r = a * (1 - fy) + b * fy
    if img.shape[2] == 1:   # máscaras: afuera de la celda no hay nada (si no, el borde se estira al infinito)
        fuera = (xy[:, 0] < 0) | (xy[:, 0] > w - 1) | (xy[:, 1] < 0) | (xy[:, 1] > h - 1)
        r[fuera] = 0
    return r

def _puntos_superficie(objs, n=6):
    pts = []
    for o in objs:
        me = o.data; me.calc_loop_triangles()
        co = np.array([(o.matrix_world @ v.co)[:] for v in me.vertices])
        tri = np.array([t.vertices[:] for t in me.loop_triangles])
        A, B, C = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
        rng = np.random.default_rng(1)
        for _ in range(n):
            u = rng.random((len(tri), 1)); v = rng.random((len(tri), 1)); sw = (u + v) > 1
            u = np.where(sw, 1 - u, u); v = np.where(sw, 1 - v, v)
            pts.append(A + (B - A) * u + (C - A) * v)
        pts.append(co)
    return np.concatenate(pts)

def _bvh(objs):
    verts, polys = [], []
    for o in objs:
        off = len(verts); verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [[i + off for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys)

def _a_malla(pts, voxel, name, suave=True):
    """Puntos (centros de vóxel) -> malla lisa con nodos de geometría (puntos a volumen a malla)."""
    me = bpy.data.meshes.new(name + '_pts'); me.from_pydata([tuple(p) for p in pts], [], [])
    ob = bpy.data.objects.new(name + '_pts', me); bpy.context.scene.collection.objects.link(ob)
    ng = bpy.data.node_groups.new(name + '_gn', 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = ng.nodes; L = ng.links
    gi = N.new('NodeGroupInput'); go = N.new('NodeGroupOutput')
    m2p = N.new('GeometryNodeMeshToPoints')
    p2v = N.new('GeometryNodePointsToVolume'); p2v.resolution_mode = 'VOXEL_SIZE'
    p2v.inputs['Voxel Size'].default_value = voxel * 0.9; p2v.inputs['Radius'].default_value = voxel * 1.0
    p2v.inputs['Density'].default_value = 1.0
    v2m = N.new('GeometryNodeVolumeToMesh'); v2m.inputs['Threshold'].default_value = 0.3
    L.new(gi.outputs[0], m2p.inputs['Mesh']); L.new(m2p.outputs['Points'], p2v.inputs['Points'])
    L.new(p2v.outputs['Volume'], v2m.inputs['Volume']); L.new(v2m.outputs['Mesh'], go.inputs[0])
    mod = ob.modifiers.new('gn', 'NODES'); mod.node_group = ng
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg)
    out = bpy.data.meshes.new_from_object(ev)
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); bpy.data.node_groups.remove(ng)
    bm = bmesh.new(); bm.from_mesh(out)
    _sueltos(bm)
    for _ in range(4 if suave else 1): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for _ in range(6 if suave else 2): bmesh.ops.smooth_laplacian_vert(bm, verts=bm.verts, lambda_factor=0.6, lambda_border=0.0,
                                                        use_x=True, use_y=True, use_z=True, preserve_volume=True)
    bm.to_mesh(out); bm.free()
    return out

def construir(k, name, cabeza, cuerpo, material, material_corto, col, voxel=0.0028):
    """k: número de peinado (1..10). Devuelve el objeto con color por vértice sacado de las láminas."""
    head_pts = _puntos_superficie([cabeza])
    neck = _puntos_superficie([cuerpo], 1); neck = neck[neck[:, 2] > 1.422]
    figpts = np.concatenate([head_pts, neck])
    vistas = {}
    for v in ('frente', 'espalda', 'costado'):
        c1 = _cell(v, 0); ck = _cell(v, k - 1)
        mk = mascara_pelo(ck, k); fg = figura(ck, CHIN_ROW + 100) | mk   # sin cortar en el mentón: el cuello tapa el pelo que cae atrás
        vistas[v] = dict(mapa=Mapa(v, figpts, figura(c1)), img=ck, mask=mk.astype(np.float32), sil=fg.astype(np.float32),
                         cob=cobertura(ck, mk))
    # grilla de vóxeles alrededor de la cabeza
    lo = np.array([-0.26, -0.28, 1.22]); hi = np.array([0.26, 0.26, 1.92])
    g = [np.arange(lo[i], hi[i], voxel) for i in range(3)]
    X, Y, Z = np.meshgrid(*g, indexing='ij'); P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    keep = np.ones(len(P), bool)
    def muestra(v, Q, key):
        d = vistas[v]; xy = d['mapa'].a_lamina(_proj(v, Q))
        return _muestra(d[key], xy)[:, 0]
    # 1) casco visual con la silueta completa (pelo + cara + cuello) de cada vista
    for v in ('costado', 'espalda', 'frente'):
        keep[keep] = muestra(v, P[keep], 'sil') > 0.5
    # el frente girado al otro lado: el mismo dibujo, espejado (en los asimétricos, sólo para los costados de abajo)
    Pm = P[keep].copy(); Pm[:, 0] *= -1
    ok = muestra('frente', Pm, 'sil') > 0.5
    if k in ASIMETRICOS: ok |= Pm[:, 2] > Z_ASIM
    keep[keep] = ok
    P = P[keep]
    rad = np.linalg.norm((P - [0, -0.01, 1.60]) / [0.155, 0.162, 0.178], axis=1)
    P = P[rad > 0.8]
    if DEBUG is not None: DEBUG[(k, 1)] = P.copy()
    # nada de pelo delante de la cara por debajo de las cejas (ojos libres)
    P = P[~((P[:, 1] < -0.07) & (P[:, 2] < 1.69))]
    # debajo de la oreja, sólo donde el costado de la lámina tiene pelo (si no, el frente girado deja pelo bajo la mandíbula)
    if len(P): P = P[(P[:, 2] > Z_OREJA) | (muestra('costado', P, 'mask') > 0.3)]                                # lo que está bien adentro de la cabeza ni se mira
    # 2) afuera de la cabeza y del cuello
    bvh = _bvh([cabeza, cuerpo]); ok = np.ones(len(P), bool); lim = ESPESOR_BAJO.get(k, 0.012)
    cada = [_bvh([cabeza]), _bvh([cuerpo])]       # el cuello sube por adentro de la cabeza: adentro de cualquiera de los dos no va
    for i, p in enumerate(P):
        hit = bvh.find_nearest(V(p), 0.05)
        if any(h[0] is not None and (V(p) - h[0]).dot(h[1]) < 0.0015 for h in (b.find_nearest(V(p), 0.05) for b in cada)): ok[i] = False
        elif lim and p[2] < Z_OREJA + 0.1 and (hit[0] is None or hit[3] > lim + 0.05 * min(1.0, max(0.0, (p[2] - Z_OREJA + 0.08) / 0.18))): ok[i] = False   # abajo el pelo va pegado
    P = P[ok]
    if DEBUG is not None: DEBUG[(k, 2)] = P.copy()
    # 3) lo que cada vista ve de frente y en la lámina es piel, no es pelo (se pela de a capas)
    head = _puntos_superficie([cabeza, cuerpo], 40)          # denso: la cabeza tapa lo que está detrás
    head = head[head[:, 2] > 1.2]
    VIS = [('frente', False), ('espalda', False), ('costado', False), ('costado', True), ('frente', True)]
    for _ in range(12):
        quitar = np.zeros(len(P), bool)
        for v, mir in VIS:
            f = np.array([-1.0, 1, 1]) if mir else np.ones(3)
            Q = P * f; H = head * f
            cam = np.array(CAM[v][:]); dq = Q @ cam; dh = H @ cam
            uq = np.floor(_proj(v, Q) / voxel).astype(int); uh = np.floor(_proj(v, H) / voxel).astype(int)
            key = lambda u: (u[:, 0] + 1000) * 4000 + (u[:, 1] + 1000)
            kq = key(uq); kh = key(uh)
            todo = np.concatenate([kq, kh]); prof = np.concatenate([dq, dh])
            uni, inv = np.unique(todo, return_inverse=True)
            front = np.full(len(uni), -9.0); np.maximum.at(front, inv, prof)
            sup = dq >= front[inv[:len(kq)]] - voxel * 1.5
            if mir and v == 'frente' and k in ASIMETRICOS: sup &= Q[:, 2] < Z_ASIM
            piel = muestra(v, Q[sup], 'mask') < 0.5
            idx = np.nonzero(sup)[0][piel]; quitar[idx] = True
        if not quitar.any(): break
        P = P[~quitar]
    if DEBUG is not None: DEBUG[(k, 3)] = P.copy()
    # sin láminas finas sueltas: apertura morfológica (lo de menos de ~5 mm de espesor lo hace la capa pegada)
    if len(P):
        idx = np.round((P - lo) / voxel).astype(int); occ = np.zeros([len(x) for x in g], bool); occ[tuple(idx.T)] = True
        def ero(a):
            o = a.copy(); o[1:] &= a[:-1]; o[:-1] &= a[1:]; o[:, 1:] &= a[:, :-1]; o[:, :-1] &= a[:, 1:]; o[:, :, 1:] &= a[:, :, :-1]; o[:, :, :-1] &= a[:, :, 1:]; return o
        def dil3(a):
            o = a.copy(); o[1:] |= a[:-1]; o[:-1] |= a[1:]; o[:, 1:] |= a[:, :-1]; o[:, :-1] |= a[:, 1:]; o[:, :, 1:] |= a[:, :, :-1]; o[:, :, :-1] |= a[:, :, 1:]; return o
        op = dil3(ero(occ)) & occ       # sólo lo de menos de ~5 mm (más fuerte se comía la punta del jopo y el borde de la nuca)
        P = P[op[tuple(idx.T)]]
    if k in SOLO_CAPA: P = P[:0]
    if DEBUG is not None: DEBUG[k] = (P.copy(), vistas)
    print('Peinado lámina', k, name, 'vóxeles', len(P))
    bm = bmesh.new()
    # capa pegada a la cabeza: rapados y degradés, con transparencia donde el pelo se aclara
    tmp = _base_capa(cabeza, cuerpo)
    cb = bmesh.new(); cb.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    bmesh.ops.subdivide_edges(cb, edges=cb.edges[:], cuts=3, use_grid_fill=True, smooth=1.0)
    cb.normal_update(); cb.verts.index_update(); cb.verts.ensure_lookup_table()
    co = np.array([v.co[:] for v in cb.verts]); nr = np.array([v.normal[:] for v in cb.verts])
    rgb, cov = _pintar(vistas, co, nr, k)
    # las orejas de la lámina no se pintan sobre la cabeza
    for ox in (-1, 1):
        e = np.array([ox * abs(OREJAS[0, 0]), OREJAS[0, 1], OREJAS[0, 2]]); dd = np.linalg.norm((co - e) / [0.03, 0.04, 0.055], axis=1)
        cov *= np.clip((dd - 0.8) / 0.3, 0, 1)        # sólo la oreja y un borde chico
    # ni la cara: la capa pegada no baja por la frente (cejas y sombras de la lámina quedarían pintadas)
    cara = np.clip((-0.08 - co[:, 1]) / 0.03, 0, 1) * np.clip((1.715 - co[:, 2]) / 0.02, 0, 1)
    cov *= 1 - cara
    # tampoco la mandíbula ni las patillas largas: delante de la oreja y abajo, piel
    cov *= 1 - np.clip((0.0 - co[:, 1]) / 0.02, 0, 1) * np.clip((OREJAS[0, 2] - 0.003 - co[:, 2]) / 0.02, 0, 1)
    cov, rgb = _limpiar_capa(cb, cov, rgb, vistas)
    for v, n in zip(cb.verts, nr): v.co += V(n) * 0.0022
    caras = [f for f in cb.faces if max(cov[v.index] for v in f.verts) > 0.02]
    _sumar(bm, [[(cb.verts[v.index].co, rgb[v.index], min(1.0, cov[v.index] * 1.15)) for v in f.verts] for f in caras], 0)
    cb.free()
    # volumen
    if len(P) > 50:
        me = _a_malla(P, voxel, name, suave=k not in PUNTAS)
        co = np.array([v.co[:] for v in me.vertices]); nr = np.array([v.normal[:] for v in me.vertices])
        rgb, _ = _pintar(vistas, co, nr, k)
        _sumar(bm, [[(me.vertices[i].co, rgb[i], 1.0) for i in p.vertices] for p in me.polygons], 1)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(material_corto); me.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    at = me.color_attributes.get('Color'); me.color_attributes.active_color = at; me.color_attributes.render_color_index = 0
    print('  vértices', len(me.vertices))
    ob = bpy.data.objects.new(name, me); col.objects.link(ob)
    return ob

def _base_capa(cabeza, cuerpo):
    """Cabeza + nuca (la parte de arriba del cuello), para que el degradé siga hasta el cuello."""
    from mathutils.bvhtree import BVHTree
    hm = cabeza.matrix_world
    bvh = BVHTree.FromPolygons([hm @ v.co for v in cabeza.data.vertices], [p.vertices[:] for p in cabeza.data.polygons])
    def afuera(p):                                   # la nuca que queda adentro de la cabeza no va (capa doble)
        loc, n, _, d = bvh.find_nearest(p)
        return loc is None or d > 0.004 and (p - loc).dot(n) > 0
    vs, fs = [], []
    for o, filtro in ((cabeza, None), (cuerpo, lambda p: p.z > 1.36 and abs(p.x) < 0.11 and p.y > -0.06 and afuera(p))):
        co = [o.matrix_world @ v.co for v in o.data.vertices]; idx = {}
        for pl in o.data.polygons:
            if filtro and not all(filtro(co[i]) for i in pl.vertices): continue
            f = []
            for i in pl.vertices:
                if i not in idx: idx[i] = len(vs); vs.append(co[i][:])
                f.append(idx[i])
            fs.append(f)
    me = bpy.data.meshes.new('base_capa'); me.from_pydata(vs, [], fs); return me

def _limpiar_capa(cb, cov, rgb, vistas):
    """Degradé limpio: sin manchas sueltas (sombras de la piel de la lámina), suave y del color del pelo."""
    n = len(cov); vec = [[] for _ in range(n)]
    for e in cb.edges:
        a, b = e.verts[0].index, e.verts[1].index; vec[a].append(b); vec[b].append(a)
    # 1) sólo lo que está conectado al pelo lleno
    ok = cov > 0.75; pila = list(np.nonzero(ok)[0])
    while pila:
        i = pila.pop()
        for j in vec[i]:
            if not ok[j] and cov[j] > 0.1: ok[j] = True; pila.append(j)
    cov = np.where(ok, cov, 0.0)
    # 2) suave: promedio con los vecinos
    for _ in range(10):
        cov = 0.5 * cov + 0.5 * np.array([cov[v].mean() if v else cov[i] for i, v in enumerate(vec)])
    cov = np.clip((cov - 0.1) / 0.75, 0, 1); cov = cov * cov * (3 - 2 * cov)
    # 3) color: el del pelo; la textura de la lámina sólo donde el pelo está lleno
    m = vistas['espalda']['mask'] > 0.5; base = np.median(vistas['espalda']['img'][m], axis=0) if m.any() else rgb.mean(0)
    for _ in range(2):
        rgb = 0.5 * rgb + 0.5 * np.array([rgb[v].mean(0) if v else rgb[i] for i, v in enumerate(vec)])
    t = np.clip((cov - 0.55) / 0.35, 0, 1)[:, None]
    rgb0 = rgb; rgb = base * (1 - t) + rgb * t
    # donde la lámina deja ver piel (el degradé, las patillas rapadas) el color es piel con la luz de la lámina:
    # sobre la cabeza con luz quedaba una mancha más clara. Ahí la capa va con el color del pelo y transparente,
    # y la piel que se ve es la de la cabeza
    vf = vistas['frente']; im = vf['img'][..., :3]
    cand = (im[..., 0] - im[..., 2] > 0.25) & (im[..., 0] > 0.7) & (vf['mask'] < 0.5)
    piel = np.median(im[cand], axis=0) if cand.sum() > 50 else np.array([0.93, 0.7, 0.56])
    eje = piel - base; n2 = float(eje @ eje)
    if n2 > 0.15 ** 2:
        t_ = np.clip(((rgb0 - base) @ eje) / n2, 0, 1)                     # 0 color del pelo, 1 color de la piel
        pelo = 1 - np.clip((t_ - 0.1) / 0.8, 0, 1)
    else:
        pelo = np.ones(len(rgb))
    cov = cov * pelo
    rgb = base + (rgb - base) * pelo[:, None]
    # el borde de la capa (donde la lámina ya no tiene pelo) se desvanece en 1,5 cm: sin línea marcada
    import heapq
    co = np.array([v.co[:] for v in cb.verts]); dist = np.full(n, np.inf)
    # también donde termina la malla (bajo la mandíbula), salvo donde la cabeza se junta con la nuca
    borde = np.array([v.is_boundary for v in cb.verts])
    parte = np.full(n, -1); np_ = 0
    for s0 in range(n):
        if parte[s0] >= 0: continue
        pila2 = [s0]; parte[s0] = np_
        while pila2:
            i = pila2.pop()
            for j in vec[i]:
                if parte[j] < 0: parte[j] = np_; pila2.append(j)
        np_ += 1
    from mathutils.kdtree import KDTree
    kd = KDTree(n)
    for i, v in enumerate(cb.verts): kd.insert(v.co, i)
    kd.balance()
    for i in np.nonzero(borde)[0]:
        if any(parte[j] != parte[i] for _, j, _ in kd.find_range(cb.verts[i].co, 0.015)): borde[i] = False
    pila = [(0.0, int(i)) for i in np.nonzero((cov < 0.03) | borde)[0]]
    for _, i in pila: dist[i] = 0.0
    heapq.heapify(pila)
    while pila:
        d, i = heapq.heappop(pila)
        if d > dist[i] or d > 0.02: continue
        for j in vec[i]:
            nd = d + float(np.linalg.norm(co[i] - co[j]))
            if nd < dist[j]: dist[j] = nd; heapq.heappush(pila, (nd, j))
    r = np.clip(dist / 0.02, 0, 1); cov = cov * r * r * (3 - 2 * r)
    return cov, rgb

def _sueltos(bm, minimo=0.02):
    """Saca los pedacitos sueltos del volumen (menos del 2% de los vértices)."""
    bm.verts.ensure_lookup_table(); visto = set(); partes = []
    for v in bm.verts:
        if v in visto: continue
        parte = []; pila = [v]; visto.add(v)
        while pila:
            a = pila.pop(); parte.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in visto: visto.add(b); pila.append(b)
        partes.append(parte)
    total = len(bm.verts)
    malos = [v for p in partes if len(p) < minimo * total for v in p]
    if malos: bmesh.ops.delete(bm, geom=malos, context='VERTS')

def _sumar(bm, caras, mat):
    """Agrega caras [(co, rgb sRGB, alfa)...] con color por vértice lineal en el atributo 'Color'."""
    lay = bm.verts.layers.float_color.get('Color') or bm.verts.layers.float_color.new('Color')
    cache = {}
    for cara in caras:
        vs = []
        for co, c, a in cara:
            key = (round(co[0], 6), round(co[1], 6), round(co[2], 6), mat)
            if key not in cache:
                v = bm.verts.new(co); lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
                v[lay] = (lin[0], lin[1], lin[2], a); cache[key] = v
            vs.append(cache[key])
        if len(set(vs)) >= 3:
            try: bm.faces.new(vs).material_index = mat
            except ValueError: pass

def _pintar(vistas, co, nr, k):
    """Color (sRGB) y cobertura de pelo (0..1) de cada punto, tomados de la vista que mejor lo ve."""
    acc = np.zeros((len(co), 3)); wc = np.zeros(len(co)); cob = np.zeros(len(co)); ws = np.zeros(len(co))
    for v, mir in (('frente', False), ('espalda', False), ('costado', False), ('costado', True), ('frente', True)):
        if mir and v == 'frente' and k in ASIMETRICOS: continue
        f = np.array([-1.0, 1, 1]) if mir else np.ones(3)
        Q = co * f; n = nr * f
        w = np.clip(n @ np.array(CAM[v][:]), 0, None) ** 4 + 1e-4
        d = vistas[v]; xy = d['mapa'].a_lamina(_proj(v, Q))
        m = _muestra(d['mask'], xy)[:, 0]; c = _muestra(d['cob'], xy)[:, 0]
        acc += _muestra(d['img'], xy) * (w * (0.02 + m))[:, None]; wc += w * (0.02 + m)
        cob += c * w; ws += w
    return acc / wc[:, None], cob / ws
