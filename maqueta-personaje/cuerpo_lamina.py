"""Cuerpo y cara sacados de las láminas de giro (referencias/cuerpo-{hombre,mujer}.webp).

Cada lámina tiene al personaje (pelado, con la malla y las zapatillas) visto desde 8 ángulos, de 45 en 45
grados (4 columnas x 2 filas: 0, 45, 90, 135 / 180, 225, 270, 315). Igual que los peinados:

1. Se recorta la silueta de cada vista (todo lo que no es el fondo gris).
2. Cada vista se escala para que la cabeza mida lo mismo que la nuestra (así sirven los peinados) y se
   busca el eje de giro de cada dibujo para que las 8 siluetas coincidan lo mejor posible.
3. El volumen es lo que cae dentro de las siluetas (casco visual), con tolerancia: un dibujo puede no
   coincidir del todo con los otros, así que un punto se saca sólo si queda afuera en dos vistas o más.
4. El color de cada vértice se toma de las vistas que lo ven de frente y sin nada adelante.
"""
import os, bpy, bmesh, numpy as np
from math import radians, sin, cos
from mathutils import Vector as V

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, 'referencias', 'cuerpo-%s.webp')
ANG = [0, 45, 90, 135, 180, 225, 270, 315]
CW, CH = 384, 512
FILAS = [(0, 458), (495, 966)]      # filas útiles de cada fila de dibujos (sin los números)
ALTO_CABEZA = 0.356                  # de la coronilla al mentón, como nuestra cabeza (los peinados dependen de esto)
CABEZA_DIAG = True                   # las diagonales recortan la forma de la cabeza (pero no la pintan)
TOL, DIL = 0, 3                      # vistas en las que un punto puede quedar afuera, y margen de la silueta en píxeles

_cache = {}

def _dil(m, n=1):
    for _ in range(n):
        o = m.copy(); o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]; m = o
    return m

def _componente_mayor(m):
    lab = np.zeros(m.shape, np.int32); n = 0; mejor, tam = 0, 0
    ys, xs = np.nonzero(m)
    for y, x in zip(ys, xs):
        if lab[y, x]: continue
        n += 1; pila = [(y, x)]; lab[y, x] = n; c = 0
        while pila:
            a, b = pila.pop(); c += 1
            for p, q in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if 0 <= p < m.shape[0] and 0 <= q < m.shape[1] and m[p, q] and not lab[p, q]:
                    lab[p, q] = n; pila.append((p, q))
        if c > tam: mejor, tam = n, c
    return lab == mejor

def vistas(genero):
    """Las 8 vistas: imagen, silueta y medidas en píxeles."""
    if genero in _cache: return _cache[genero]
    im = bpy.data.images.load(REF % genero); w, h = im.size
    a = np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1, :, :3].copy(); bpy.data.images.remove(im)
    bg = np.median(np.concatenate([a[:4].reshape(-1, 3), a[:, :4].reshape(-1, 3)]), 0)
    out = []
    for i, ang in enumerate(ANG):
        r, c = divmod(i, 4); y0, y1 = FILAS[r]
        img = a[y0:y1, c * CW:(c + 1) * CW]
        m = _componente_mayor(np.abs(img - bg).max(2) > 0.06)
        # huecos adentro (el blanco de los ojos se confunde con el fondo gris): se rellenan
        afuera = np.zeros_like(m); afuera[0] = afuera[-1] = True; afuera[:, 0] = afuera[:, -1] = True; afuera &= ~m
        while True:
            n_ = _dil(afuera) & ~m
            if (n_ == afuera).all(): break
            afuera = n_
        m = ~afuera
        ys = np.nonzero(m.any(1))[0]
        top, bot = ys[0], ys[-1] + 1
        out.append(dict(ang=ang, img=img, mask=m, top=top, bot=bot))
    _cache[genero] = out
    return out

def mentón(v):
    """Fila del mentón en la vista de frente: donde la silueta, bajando desde la coronilla, es más angosta (el cuello)."""
    m = v['mask']; ancho = m.sum(1).astype(float)
    t = v['top']; zona = ancho[t + 40:t + 160]
    return t + 40 + int(np.argmin(zona))

class Camara:
    """Proyección de una vista: el personaje gira ang grados; la cámara mira desde -Y (ortográfica)."""
    def __init__(s, v, escala, signo):
        s.v = v; s.k = escala; s.phi = radians(v['ang']) * signo; s.cx = None
        s.diagonal = v['ang'] % 90 != 0; s.z_cuello = 99.0
    def uv(s, P):
        c, sn = cos(s.phi), sin(s.phi)
        x = P[:, 0] * c - P[:, 1] * sn
        return np.stack([s.cx + x / s.k, s.v['bot'] - P[:, 2] / s.k], 1)
    def prof(s, P):
        c, sn = cos(s.phi), sin(s.phi)
        return P[:, 0] * sn + P[:, 1] * c       # distancia hacia adentro (cámara en -Y)
    def dir(s):
        """Hacia dónde está la cámara, en coordenadas del personaje."""
        c, sn = cos(s.phi), sin(s.phi)
        return np.array([-sn, -c, 0.0])

def _dentro(mask, xy):
    h, w = mask.shape
    x = np.round(xy[:, 0]).astype(int); y = np.round(xy[:, 1]).astype(int)
    ok = (x >= 0) & (x < w) & (y >= 0) & (y < h)
    r = np.zeros(len(xy), bool); r[ok] = mask[y[ok], x[ok]]
    return r

def _grilla(voxel, alto):
    xs = np.arange(-0.55, 0.55, voxel); ys = np.arange(-0.35, 0.35, voxel); zs = np.arange(0, alto + 0.02, voxel)
    return xs, ys, zs

def casco(cams, masks, voxel, alto, tol=1):
    """Centros de los vóxeles que quedan dentro de las siluetas (se permite quedar afuera en tol vistas)."""
    xs, ys, zs = _grilla(voxel, alto); keep = []
    X, Y = np.meshgrid(xs, ys, indexing='ij'); XY = np.stack([X.ravel(), Y.ravel()], 1)
    for z in zs:
        P = np.concatenate([XY, np.full((len(XY), 1), z)], 1)
        fuera = np.zeros(len(P), np.int8)
        for cam, m in zip(cams, masks):
            if cam.diagonal and z > cam.z_cuello and not CABEZA_DIAG: continue     # en las diagonales la cabeza está girada distinto
            fuera += ~_dentro(m, cam.uv(P))
        keep.append(P[fuera <= tol])
    return np.concatenate(keep)

def _iou(cam, m, P, voxel):
    """Qué tanto la proyección del volumen tapa la silueta de la vista."""
    proj = np.zeros(m.shape, bool); xy = np.round(cam.uv(P)).astype(int)
    ok = (xy[:, 0] >= 0) & (xy[:, 0] < m.shape[1]) & (xy[:, 1] >= 0) & (xy[:, 1] < m.shape[0])
    proj[xy[ok, 1], xy[ok, 0]] = True
    proj = _dil(proj, max(1, int(round(voxel / cam.k / 2))))
    return (proj & m).sum() / max(1, (proj | m).sum())

def calibrar(genero):
    vs = vistas(genero)
    f = vs[0]; ch = mentón(f)
    escala = ALTO_CABEZA / (ch - f['top'])            # metros por píxel (igual en todas las vistas)
    alto = (f['bot'] - f['top']) * escala
    print(genero, 'alto', round(alto, 3), 'mentón fila', ch, 'escala', escala)
    z_cuello = alto - ALTO_CABEZA - 0.03
    mejores = None
    for signo in (1, -1):
        cams = [Camara(v, escala * (f['bot'] - f['top']) / (v['bot'] - v['top']), signo) for v in vs]
        for c in cams: c.z_cuello = z_cuello
        for cam, v in zip(cams, vs):
            m = v['mask']; banda = m[int(v['bot'] - 0.55 * (v['bot'] - v['top'])):int(v['bot'] - 0.35 * (v['bot'] - v['top']))]
            xs = np.nonzero(banda)[1]; cam.cx = float(np.median(xs))
        masks = [_dil(v['mask'], 2) for v in vs]
        vox = 0.02
        for it in range(4):
            for i, cam in enumerate(cams):
                mejor = (-1, cam.cx); base = cam.cx
                for d in range(-8, 9, 2) if it < 2 else range(-3, 4):
                    cam.cx = base + d
                    P = casco(cams, masks, vox, alto)
                    sc = np.mean([_iou(c, v['mask'], P, vox) for c, v in zip(cams, vs)])
                    if sc > mejor[0]: mejor = (sc, cam.cx)
                cam.cx = mejor[1]
            print(' signo', signo, 'vuelta', it, 'iou', round(mejor[0], 4), [round(c.cx - CW / 2, 1) for c in cams])
        if mejores is None or mejor[0] > mejores[0]: mejores = (mejor[0], cams)
    return mejores[1], alto

def _zbuffer(cam, P, shape):
    xy = np.round(cam.uv(P)).astype(int); d = cam.prof(P)
    ok = (xy[:, 0] >= 0) & (xy[:, 0] < shape[1]) & (xy[:, 1] >= 0) & (xy[:, 1] < shape[0])
    zb = np.full(shape, np.inf); np.minimum.at(zb, (xy[ok, 1], xy[ok, 0]), d[ok])
    # un poco de dilatación (mínimo de los vecinos) para que no queden agujeros
    z2 = zb.copy()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        z2 = np.minimum(z2, np.roll(np.roll(zb, dy, 0), dx, 1))
    return z2

def _muestra(img, xy):
    h, w = img.shape[:2]
    x = np.clip(xy[:, 0], 0, w - 1.001); y = np.clip(xy[:, 1], 0, h - 1.001)
    x0 = x.astype(int); y0 = y.astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy

def pintar(cams, vs, co, nr, voxel):
    acc = np.zeros((len(co), 3)); wt = np.zeros(len(co)); mejor = np.zeros(len(co))
    for cam, v in zip(cams, vs):
        zb = _zbuffer(cam, co, v['mask'].shape)
        xy = cam.uv(co); d = cam.prof(co)
        xi = np.clip(np.round(xy[:, 0]).astype(int), 0, zb.shape[1] - 1); yi = np.clip(np.round(xy[:, 1]).astype(int), 0, zb.shape[0] - 1)
        vis = d <= zb[yi, xi] + 2.5 * voxel
        dentro = _dentro(_dil(~_dil(~v['mask'], 2), 0), xy)    # lejos del borde de la silueta (el borde mezcla fondo)
        # casi una sola vista por punto: mezclar vistas que no coinciden del todo deja la cara doble.
        # las vistas de frente, espalda y costados mandan; las diagonales sólo donde ésas ven de refilón
        w = (np.clip(nr @ cam.dir(), 0, None) ** 10) * (1.0 if not cam.diagonal else np.clip((cam.z_cuello - co[:, 2]) / 0.04, 0, 1)) * vis * dentro + 1e-9
        acc += _muestra(v['img'], xy) * w[:, None]; wt += w; mejor = np.maximum(mejor, w)
    return acc / wt[:, None]

def construir(genero, name, material, voxel=0.004):
    vs = vistas(genero)
    cams, alto = calibrar(genero)
    masks = [_dil(v['mask'], DIL) for v in vs]
    P = casco(cams, masks, voxel, alto, tol=TOL)
    print('Cuerpo lámina', genero, 'vóxeles', len(P))
    import peinados_lamina as PL
    me = PL._a_malla(P, voxel, name)
    bm = bmesh.new(); bm.from_mesh(me); PL._sueltos(bm, 0.05); bm.to_mesh(me); bm.free()
    me.calc_normals_split() if hasattr(me, 'calc_normals_split') else None
    co = np.array([v.co[:] for v in me.vertices]); nr = np.array([v.normal[:] for v in me.vertices])
    rgb = pintar(cams, vs, co, nr, voxel)
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    at = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    at.data.foreach_set('color', np.concatenate([lin, np.ones((len(lin), 1))], 1).astype(np.float32).ravel())
    me.color_attributes.active_color = at
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob, cams, alto
