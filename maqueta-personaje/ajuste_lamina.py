"""Ajusta nuestro personaje (cuerpo, cara, malla, zapatillas y esqueleto) a la lámina de giro.

En vez de inventar un volumen nuevo (las 8 vistas de la lámina no coinciden del todo entre sí), se deforma
el personaje que ya tenemos, con su esqueleto y sus animaciones, hasta que su silueta de frente (0°) y de
costado (90°) quede igual a la de la lámina:

- alturas: se alinean coronilla, cuello, hombros, axilas, entrepierna y suela;
- tronco, cabeza y piernas: fila por fila, los bordes de nuestra silueta van a los bordes de la lámina
  (de frente para el ancho, de costado para la profundidad);
- brazos: en la lámina cuelgan más cerrados que en nuestra pose A (45°), y las animaciones están hechas para
  esa pose; así que no se cambia el ángulo, sólo el largo del brazo y de la mano y el grosor a lo largo.

La misma deformación se aplica a los huesos, así que los pesos y las animaciones siguen sirviendo.
Después pintar() toma los colores de la lámina (cara, malla, zapatillas, manos).
"""
import bpy, numpy as np
from math import radians, sin, cos
from mathutils import Vector as V
import cuerpo_lamina as CL
import peinados_lamina as PL

BRAZO = ('Brazo', 'Antebrazo', 'Mano', 'Indice', 'Medio', 'Anular', 'Menique', 'Pulgar')
C0 = 400            # columna del eje en las grillas

def _es_brazo(nombre): return nombre.startswith(BRAZO)

def _suavizar(o, d, n):
    """Promedia el desplazamiento de cada vértice con el de sus vecinos."""
    e = np.array([ed.vertices[:] for ed in o.data.edges])
    if not len(e): return d
    grado = np.bincount(e.ravel(), minlength=len(d)).astype(float)[:, None]
    for _ in range(n):
        acc = np.zeros_like(d); np.add.at(acc, e[:, 0], d[e[:, 1]]); np.add.at(acc, e[:, 1], d[e[:, 0]])
        d = np.where(grado > 0, 0.5 * d + 0.5 * acc / np.maximum(grado, 1), d)
    return d

def _partes(o):
    """Pedazos sueltos de una malla (índices de vértices)."""
    me = o.data; vec = [[] for _ in me.vertices]
    for e in me.edges: a, b = e.vertices; vec[a].append(b); vec[b].append(a)
    visto = np.zeros(len(vec), bool); out = []
    for i in range(len(vec)):
        if visto[i]: continue
        pila = [i]; visto[i] = True; p = []
        while pila:
            a = pila.pop(); p.append(a)
            for b in vec[a]:
                if not visto[b]: visto[b] = True; pila.append(b)
        out.append(p)
    return out

def _muestras(o, paso):
    """Puntos sobre la superficie, tan juntos como paso (para que la silueta salga sin agujeros)."""
    me = o.data; me.calc_loop_triangles()
    co = np.array([(o.matrix_world @ v.co)[:] for v in me.vertices])
    tri = np.array([t.vertices[:] for t in me.loop_triangles])
    A, B, C = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    area = np.linalg.norm(np.cross(B - A, C - A), axis=1) / 2
    n = np.clip(np.ceil(area / paso ** 2 * 2), 1, 400).astype(int)
    idx = np.repeat(np.arange(len(tri)), n); rng = np.random.default_rng(2)
    u = rng.random((len(idx), 1)); v = rng.random((len(idx), 1)); sw = (u + v) > 1
    u = np.where(sw, 1 - u, u); v = np.where(sw, 1 - v, v)
    return np.concatenate([A[idx] + (B[idx] - A[idx]) * u + (C[idx] - A[idx]) * v, co])

def _intervalos(fila, k, minimo=3):
    m = np.concatenate([[False], fila, [False]]); d = np.diff(m.astype(np.int8))
    a = np.nonzero(d == 1)[0]; b = np.nonzero(d == -1)[0]
    return [((x - C0) * k, (y - 1 - C0) * k) for x, y in zip(a, b) if y - x >= minimo]

class Silueta:
    """Silueta en una grilla métrica: fila = z / k (desde el piso), columna = u / k + C0."""
    def __init__(s, k, filas=520):
        s.k = k; s.m = np.zeros((filas, 2 * C0), bool)
    @classmethod
    def de_lamina(cls, cam, v, k, mask=None):
        s = cls(k); R, C = np.mgrid[0:s.m.shape[0], 0:s.m.shape[1]]
        u = (C - C0) * k; z = R * k
        px = cam.cx + u / cam.k; py = cam.v['bot'] - z / cam.k
        s.m = CL._dentro(v['mask'] if mask is None else mask, np.stack([px.ravel(), py.ravel()], 1)).reshape(s.m.shape)
        return s
    @classmethod
    def de_puntos(cls, uz, k):
        s = cls(k); c = np.round(uz[:, 0] / k).astype(int) + C0; r = np.round(uz[:, 1] / k).astype(int)
        ok = (c >= 0) & (c < s.m.shape[1]) & (r >= 0) & (r < s.m.shape[0]); s.m[r[ok], c[ok]] = True
        s.m = CL._dil(s.m, 1); s.m = ~CL._dil(~s.m, 1)          # cierre: sin agujeritos entre puntos
        return s
    def fila(s, z): return s.m[int(np.clip(round(z / s.k), 0, s.m.shape[0] - 1))]
    def ints(s, z): return _intervalos(s.fila(z), s.k)
    def tope(s): return np.nonzero(s.m.any(1))[0][-1] * s.k

def _centro(ints):
    return min(ints, key=lambda i: 0 if i[0] <= 0 <= i[1] else min(abs(i[0]), abs(i[1])))

def sin_orejas(sil, m, zona=None):
    """Saca las orejas de la silueta de frente (el costado de la cabeza sigue recto donde están).
    Devuelve (z de abajo, z de arriba, medio ancho hasta la punta de la oreja)."""
    k = sil.k; top = m['tope']; zs = np.arange(m['cuello'] + 0.03, top - 0.01, k)
    h = []
    for z in zs:
        i = sil.ints(z); c = _centro(i) if i else (0, 0); h.append(max(-c[0], c[1]))
    h = np.array(h); craneo = h[zs > top - 0.17].max()
    if zona: z0, z1, ext = zona[0] - 0.012, zona[1] + 0.012, zona[2]
    else:
        idx = np.nonzero(h > craneo + 0.012)[0]
        if not len(idx): return None
        z0 = zs[idx.min()] - 0.012; z1 = zs[idx.max()] + 0.012; ext = h[idx].max()
    e0 = _centro(sil.ints(z0)); e1 = _centro(sil.ints(z1)); u = (np.arange(sil.m.shape[1]) - C0) * k
    for z in np.arange(z0, z1, k):
        t = (z - z0) / (z1 - z0); a = e0[0] * (1 - t) + e1[0] * t; b = e0[1] * (1 - t) + e1[1] * t
        sil.m[int(round(z / k)), (u < a) | (u > b)] = False
    return z0 + 0.012, z1 - 0.012, ext

def marcas(sil):
    """Alturas de referencia de una silueta de frente (con brazos)."""
    k = sil.k; top = sil.tope(); zs = np.arange(0, top, k)
    ancho = lambda z: (lambda c: c[1] - c[0])(_centro(sil.ints(z))) if sil.ints(z) else 0
    zona = [z for z in zs if top - 0.48 < z < top - 0.3]
    cuello = min(zona, key=ancho); wc = ancho(cuello)
    hombro = next(z for z in zs[::-1] if z < cuello - 0.02 and ancho(z) > 2.2 * wc)
    axila = next(z for z in zs[::-1] if z < hombro - 0.03 and len(sil.ints(z)) >= 3)
    entre = next(z for z in zs[::-1] if z < axila - 0.25 and not sil.fila(z)[C0 - 1:C0 + 2].any())
    return dict(suela=0.0, entre=entre, axila=axila, hombro=hombro, cuello=cuello, tope=top)

def _tronco(ints, z, entre):
    """Los intervalos del tronco y piernas (sin brazos ni manos)."""
    if not ints: return []
    if z > entre:
        return [_centro(ints)]
    izq = [i for i in ints if i[1] <= 0.02]; der = [i for i in ints if i[0] >= -0.02]
    out = []
    if izq: out.append(max(izq, key=lambda i: i[1]))
    if der: out.append(min(der, key=lambda i: i[0]))
    return sorted(set(out))

class Campo:
    """Desplazamiento horizontal suave d(z, u) que lleva nuestros bordes a los de la lámina."""
    def __init__(s, nuestra, lamina, Z, entre_n, entre_l, exterior=False, arreglar=None):
        s.k = nuestra.k; s.zs = np.arange(0, nuestra.tope() + 0.06, s.k); s.us = np.arange(-0.6, 0.6, 0.005)
        D = np.zeros((len(s.zs), len(s.us)))
        for i, z in enumerate(s.zs):
            zl = max(float(Z(z)), 0.015)      # al ras del piso la lámina tiene la sombra de las zapatillas
            a = nuestra.ints(z); b = lamina.ints(zl)
            if exterior:
                a = [(a[0][0], a[-1][1])] if a else []; b = [(b[0][0], b[-1][1])] if b else []
                if arreglar and b: b = [arreglar(zl, b[0])]
            else:
                a = _tronco(a, z, entre_n); b = _tronco(b, zl, entre_l)
                if arreglar and b: b = arreglar(zl, b)
            if not a or not b or len(a) != len(b):
                if a and b: a = [(a[0][0], a[-1][1])]; b = [(b[0][0], b[-1][1])]
                else: D[i] = np.nan; continue
            xo = np.array([p for i_ in a for p in i_]); xr = np.array([p for i_ in b for p in i_])
            # afuera de los bordes: se corre igual que el borde más cercano
            D[i] = np.interp(s.us, xo, xr - xo)
        # filas sin dato: copiar la vecina; después suavizar a lo alto (±1,5 cm)
        ok = ~np.isnan(D[:, 0])
        for j in range(D.shape[1]): D[~ok, j] = np.interp(s.zs[~ok], s.zs[ok], D[ok, j])
        n = max(1, int(0.015 / s.k)); ker = np.ones(2 * n + 1) / (2 * n + 1)
        # tres pasadas (casi gaussiano): los bordes de la lámina van de a píxel y con una sola pasada quedaban
        # escalones finos que la luz marcaba como rayas horizontales (sobre todo en la cara)
        for _ in range(3):
            Dp = np.pad(D, ((n, n), (0, 0)), mode='edge')
            D = np.stack([np.convolve(Dp[:, j], ker, mode='valid') for j in range(D.shape[1])], 1)
        s.D = D
    def __call__(s, z, u):
        fi = np.clip(z / s.k, 0, len(s.zs) - 1.001); i0 = fi.astype(int); t = fi - i0
        a = np.zeros(len(u)); b = np.zeros(len(u))
        for i in np.unique(i0):
            m = i0 == i; a[m] = np.interp(u[m], s.us, s.D[i]); b[m] = np.interp(u[m], s.us, s.D[i + 1])
        return a * (1 - t) + b * t

def _brazo_lamina(sil, m, lado):
    """Filas del brazo en la lámina (vista de frente): (z, centro, ancho). lado: +1 izquierdo (u>0)."""
    k = sil.k; filas = []; vacias = 0
    for z in np.arange(m['hombro'] - 0.04, 0.2, -k):
        ints = sil.ints(z); t = _tronco(ints, z, m['entre'])
        resto = [i for i in ints if i not in t and (i[0] + i[1]) * lado > 0]
        if resto:
            a = max(resto, key=lambda i: (i[0] + i[1]) * lado); vacias = 0
            filas.append((z, (a[0] + a[1]) / 2, a[1] - a[0], a))
        elif filas:
            vacias += 1
            if vacias > 8: break
    return filas

def ajustar(genero, ARM, objs, SH, WR, D_ARM):
    vs = CL.vistas(genero); cams, alto = CL.calibrar(genero)
    k = cams[0].k
    fr = Silueta.de_lamina(cams[0], vs[0], k); co_l = Silueta.de_lamina(cams[2], vs[2], k)
    # nuestra silueta (con la malla y las zapatillas puestas)
    def pts(filtro=None):
        out = []
        for o in objs:
            if o.type != 'MESH' or o.name.startswith('Pelo'): continue
            P = _muestras(o, k * 0.4)
            if filtro is not None: P = P[filtro(o, P)]
            out.append(P)
        return np.concatenate(out)
    grupos = {}
    def peso_brazo(o, P):
        """Peso de los huesos del brazo en cada punto (del vértice más cercano)."""
        from mathutils.kdtree import KDTree
        me = o.data; nombres = {g.index: g.name for g in o.vertex_groups}
        w = np.array([sum(g.weight for g in v.groups if _es_brazo(nombres.get(g.group, ''))) for v in me.vertices])
        co = np.array([(o.matrix_world @ v.co)[:] for v in me.vertices])
        kd = KDTree(len(co))
        for i, p in enumerate(co): kd.insert(p, i)
        kd.balance()
        return np.array([w[kd.find(p)[1]] for p in P]) if len(w) else np.zeros(len(P))
    todo = pts(); nf = Silueta.de_puntos(todo[:, [0, 2]], k)
    mn = marcas(nf); ml = marcas(fr)
    print('marcas nuestras', {a: round(b, 3) for a, b in mn.items()}); print('marcas lámina ', {a: round(b, 3) for a, b in ml.items()})
    claves = ['suela', 'entre', 'hombro', 'cuello', 'tope']
    Z = lambda z: np.interp(z, [mn[c] for c in claves], [ml[c] for c in claves], left=None, right=None) + \
        np.where(np.asarray(z) > mn['tope'], np.asarray(z) - mn['tope'], 0)
    # tronco: puntos que no son brazo (salvo el hombro, arriba de la axila)
    tronco = pts(lambda o, P: peso_brazo(o, P) < 0.5)
    nf_t = Silueta.de_puntos(tronco[:, [0, 2]], k)
    # de costado, sin la nariz: el perfil de la cara se ajusta liso y la nariz se ubica aparte (ver nariz())
    cab0 = next(o for o in objs if o.name == 'Cabeza'); cc = np.array([(cab0.matrix_world @ v.co)[:] for v in cab0.data.vertices])
    nz = [np.array(q) for q in _partes(cab0) if len(q) < 0.2 * len(cc) and abs(cc[q, 0].mean()) < 0.02 and cc[q, 1].mean() < -0.1]
    perfil = tronco
    if nz:
        N = cc[min(nz, key=lambda q: cc[q, 1].min())]; lo, hi = N.min(0), N.max(0)
        fuera = ~((np.abs(perfil[:, 0]) < hi[0] + 0.004) & (perfil[:, 1] < hi[1] - 0.006) & (perfil[:, 2] > lo[2] - 0.004) & (perfil[:, 2] < hi[2] + 0.004))
        perfil = perfil[fuera]
    nc_t = Silueta.de_puntos(np.stack([-perfil[:, 1], perfil[:, 2]], 1), k)
    # y la nariz de la lámina (la punta del perfil): esas filas del borde de adelante se interpolan
    zn = _z_nariz(cams[2], vs[2]); zn0, zn1 = zn - 0.035, zn + 0.03
    # de costado la mano de la lámina sobresale adelante de la cadera: esas filas se interpolan
    bl = {s: _brazo_lamina(fr, ml, s) for s in (1, -1)}
    piel = lambda img: (img[..., 0] - img[..., 2] > 0.32) & (img[..., 0] > 0.8)
    fr_piel = Silueta.de_lamina(cams[0], vs[0], k, mask=vs[0]['mask'] & piel(vs[0]['img']))
    manos = {}
    for s, filas in bl.items():
        con = [z for z, c, w, a in filas if fr_piel.fila(z)[int(round(c / k)) + C0]]
        manos[s] = (max(con), min(z for z, *_ in filas)) if con else (filas[-1][0] + 0.1, filas[-1][0])
    zm0 = min(m[1] for m in manos.values()) - 0.015; zm1 = max(m[0] for m in manos.values()) + 0.03
    print('manos (muñeca, punta)', manos)
    bordes = {}
    def arreglar(zl, b):
        if zm0 < zl < zm1:
            for zz in (zm0, zm1):
                if zz not in bordes:
                    i = co_l.ints(zz); bordes[zz] = (i[0][0], i[-1][1])
            t = (zl - zm0) / (zm1 - zm0)
            return (bordes[zm0][0] * (1 - t) + bordes[zm1][0] * t, bordes[zm0][1] * (1 - t) + bordes[zm1][1] * t)
        if zn0 < zl < zn1:
            for zz in (zn0, zn1):
                if zz not in bordes:
                    i = co_l.ints(zz); bordes[zz] = (i[0][0], i[-1][1])
            t = (zl - zn0) / (zn1 - zn0)
            return (b[0], bordes[zn0][1] * (1 - t) + bordes[zn1][1] * t)
        return b
    # de frente, entre la axila y el hombro los brazos de la lámina están pegados al tronco: ahí el costado
    # del tronco es la recta que va del borde en la axila al borde arriba del hombro
    cab = next(o for o in objs if o.name == 'Cabeza'); zona = None
    for parte in _partes(cab):
        P = np.array([(cab.matrix_world @ cab.data.vertices[i].co)[:] for i in parte])
        if np.abs(P[:, 0]).mean() > 0.1: zona = (P[:, 2].min(), P[:, 2].max(), np.abs(P[:, 0]).max())
    on = sin_orejas(nf_t, mn, zona); ol = sin_orejas(fr, ml)
    print('orejas nuestras', on, 'lámina', ol)
    def borde(z): return _tronco(fr.ints(z), z, ml['entre'])[0]
    za, zh = ml['axila'] - 0.01, ml['hombro']; ba, bh = borde(za), borde(zh)
    def arreglar_fr(zl, b):
        if za < zl < zh and len(b) == 1:
            t = (zl - za) / (zh - za)
            return [(ba[0] * (1 - t) + bh[0] * t, ba[1] * (1 - t) + bh[1] * t)]
        return b
    cx = Campo(nf_t, fr, Z, mn['entre'], ml['entre'], arreglar=arreglar_fr)
    cy = Campo(nc_t, co_l, Z, mn['entre'], ml['entre'], exterior=True, arreglar=arreglar)
    def tronco_map(P):
        z2 = Z(P[:, 2]); x2 = P[:, 0] + cx(P[:, 2], P[:, 0]); y2 = P[:, 1] - cy(P[:, 2], -P[:, 1])
        return np.stack([x2, y2, z2], 1)
    # brazos: largo hasta la muñeca, largo de la mano y grosor a lo largo
    d = np.array(D_ARM[:]); SHn = np.array(SH[:]); WRn = np.array(WR[:])
    Ln = np.linalg.norm(WRn - SHn)
    brazo_pts = pts(lambda o, P: (peso_brazo(o, P) > 0.5) & (P[:, 0] > 0))
    t_n = (brazo_pts - SHn) @ d; punta_n = t_n.max(); Hn = punta_n - Ln
    # grosor nuestro a lo largo (en la vista de frente, perpendicular al brazo, en el plano XZ)
    perp = np.array([d[2], 0, -d[0]]) * -1
    def perfil(t, r, L, n=24):
        out = []
        for j in range(n):
            a, b = j / n * L, (j + 1) / n * L; m_ = (t >= a) & (t < b)
            out.append(np.ptp(r[m_]) if m_.sum() > 5 else np.nan)
        return np.array(out)
    gn = perfil(t_n, (brazo_pts - SHn) @ perp, Ln)
    # el hombro (donde nace el brazo): alto y profundidad con el tronco; el ancho, en proporción al ancho de
    # hombros de la lámina (de frente, un poco debajo de la línea de los hombros, con brazos)
    S2 = tronco_map(SHn[None])[0]
    def medio(sil, z): i = sil.ints(z); c = _centro(i); return max(-c[0], c[1])
    S2[0] = SHn[0] * medio(fr, ml['hombro'] - 0.03) / medio(nf, mn['hombro'] - 0.03)
    print('hombro', SHn.round(3), '->', S2.round(3))
    res = {}
    for s, filas in bl.items():
        zw, zp = manos[s]
        F = np.array([(c, z) for z, c, w, a in filas if z > zw + 0.02])
        A = np.polyfit(F[:, 1], F[:, 0], 1)                  # u = A0 z + A1
        beta = np.arctan(abs(A[0]))                           # ángulo con la vertical
        su = s * abs(S2[0]); hz = S2[2]
        wu = np.polyval(A, zw); Lr = np.hypot(wu - su, zw - hz)
        Hr = (zw - zp) / cos(beta)
        g_r = []
        for j in range(24):
            zz = hz - (j + 0.5) / 24 * (hz - zw)
            w = [w for z, c, w, a in filas if abs(z - zz) < k * 1.5]
            g_r.append(np.mean(w) * cos(beta) if w else np.nan)
        res[s] = (Lr, Hr, np.array(g_r), np.degrees(beta), np.array([su, hz]), np.array([wu - su, zw - hz]) / Lr)
    Lr = np.mean([r[0] for r in res.values()]); Hr = np.mean([r[1] for r in res.values()])
    g_r = np.nanmean([r[2] for r in res.values()], 0)
    ratio = g_r / gn; ok = ~np.isnan(ratio)
    ratio = np.interp(np.arange(24), np.nonzero(ok)[0], ratio[ok]); ratio = np.clip(np.convolve(np.pad(ratio, 2, mode='edge'), np.ones(5) / 5, 'valid'), 0.6, 1.6)
    hr = Hr / Hn
    print('brazo: largo nuestro %.3f lámina %.3f, mano %.3f -> %.3f, ángulo lámina %s, grosor x %s' % (
        Ln, Lr, Hn, Hr, [round(r[3]) for r in res.values()], ratio.round(2)))
    def brazo_map(P):
        out = P.copy()
        for sx in (1, -1):
            f = np.array([sx, 1, 1.0]); m_ = (P[:, 0] * sx) > 0
            Q = P[m_] * f; t = (Q - SHn) @ d; r = Q - SHn - np.outer(t, d)
            ta = np.clip(t / Ln, 0, None)
            esc = np.where(ta <= 1, np.interp(ta * 24 - 0.5, np.arange(24), ratio), hr * 0.85)
            t2 = np.where(ta <= 1, t * Lr / Ln, Lr + (t - Ln) * hr)
            Q2 = S2 + np.outer(t2, d) + r * esc[:, None]      # en el lado izquierdo; el derecho se espeja
            out[m_] = Q2 * f
        return out
    def deformar(P, wb):
        A_ = tronco_map(P)
        if wb is None or not wb.any(): return A_
        B_ = brazo_map(P)
        return A_ * (1 - wb[:, None]) + B_ * wb[:, None]
    # mallas
    for o in objs:
        if o.type != 'MESH' or o.parent_type == 'BONE': continue      # los peinados también se deforman
        me = o.data; mw = np.array(o.matrix_world); inv = np.linalg.inv(mw)
        co = np.array([(o.matrix_world @ v.co)[:] for v in me.vertices])
        nombres = {g.index: g.name for g in o.vertex_groups}
        wb = np.array([min(1.0, sum(g.weight for g in v.groups if _es_brazo(nombres.get(g.group, '')))) for v in me.vertices]) if nombres else None
        co2 = deformar(co, wb)
        if o.name in ('Cuerpo', 'Ropa_Malla', 'Ropa_Zapatillas'):
            co2 = co + _suavizar(o, co2 - co, 12)      # sin quiebres en las uniones (hombro, entrepierna)
        co2 = (np.c_[co2, np.ones(len(co2))] @ inv.T)[:, :3]
        me.vertices.foreach_set('co', co2.astype(np.float32).ravel()); me.update()
        o.data.update()
    # huesos
    bpy.context.view_layer.objects.active = ARM; bpy.ops.object.mode_set(mode='EDIT')
    for b in ARM.data.edit_bones:
        es = _es_brazo(b.name) or b.name.startswith(('Enganche_Mano', 'Enganche_Brazo', 'Prop_'))
        for attr in ('head', 'tail'):
            p = np.array(getattr(b, attr)[:])[None]
            setattr(b, attr, V(deformar(p, np.array([1.0 if es else 0.0]))[0]))
    bpy.ops.object.mode_set(mode='OBJECT')
    return dict(genero=genero, marcas_n=mn, marcas_l=ml, cams=cams, S2=S2, d=d, perp=perp,
                brazos={s_: (r[4], r[5]) for s_, r in res.items()}, vistas=vs)

def _lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def _pesos_brazo(o):
    nombres = {g.index: g.name for g in o.vertex_groups}
    if not nombres: return np.zeros(len(o.data.vertices))
    return np.array([min(1.0, sum(g.weight for g in v.groups if _es_brazo(nombres.get(g.group, '')))) for v in o.data.vertices])

def _blur(a, r):
    """Desenfoque de caja (3 pasadas ~ gaussiano) de radio r píxeles, en 2D."""
    for _ in range(3):
        for ax in (0, 1):
            c = np.cumsum(np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in range(a.ndim)], mode='edge'), axis=ax)
            a = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return a

def _piel(img): return (img[..., 0] - img[..., 2] > 0.3) & (img[..., 0] > 0.75)

def colores(info, cabeza, mats):
    """Colores de la lámina. El cuerpo, la malla y las zapatillas quedan de un color liso (la luz de la escena
    les da el volumen, así no quedan manchas ni bordes de una vista a otra). La cara lleva pintado sólo el
    detalle de la lámina de frente (ojos, cejas, boca, nariz): la luz de la lámina se saca dividiendo por la
    piel de alrededor, así el dibujo se funde con la piel lisa sin bordes."""
    cams, vs = info['cams'], info['vistas']; c0, v0 = cams[0], vs[0]
    img, mask = v0['img'], v0['mask']; h = img.shape[0]
    fila = lambda z: int(c0.v['bot'] - z / c0.k)
    ml = info['marcas_l']
    piel = _piel(img) & mask
    cara = piel.copy(); cara[fila(ml['cuello'] - 0.02):] = False
    skin = np.median(img[cara], 0)
    tronco = mask & ~piel; tronco[:fila(ml['hombro'] - 0.05)] = False; tronco[fila(ml['entre'] + 0.05):] = False
    malla = np.median(img[tronco], 0)
    pies = mask & ~piel; pies[:fila(0.07)] = False
    zapa = np.median(img[pies], 0)
    print('colores lámina: piel', skin.round(3), 'malla', malla.round(3), 'zapatilla', zapa.round(3))
    # la lámina tiene la luz ya puesta: el color medio queda un poco oscuro como albedo
    luz = 1.12
    def poner(m, c):
        b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*_lin(np.clip(c * luz, 0, 1)), 1)
    poner(mats['piel'], skin); poner(mats['malla'], malla); poner(mats['ribete'], malla * 0.93)
    poner(mats['zapa'], zapa); poner(mats['suela'], zapa * 0.82)
    # detalle de la cara = lámina / piel de alrededor
    cab = mask.copy(); cab[fila(ml['cuello'] - 0.02):] = False
    def media(m, r):
        cov = _blur(m.astype(float), r); return _blur(img * m[..., None], r) / np.maximum(cov, 1e-6)[..., None], cov
    B0, _ = media(cab, 12)
    liso = cab & (np.abs(img - B0).max(2) < 0.08)          # piel sin dibujo (ni ojos, ni cejas, ni boca)
    S = np.zeros_like(img)
    for r in (6, 14, 30):
        s_, cov = media(liso, r); S = np.where((cov > 0.3)[..., None] & (S.sum(2) == 0)[..., None], s_, S)
    S = np.where(S.sum(2)[..., None] == 0, skin, S)
    D = np.clip(img / np.maximum(S, 1e-3), 0, 1.15)
    # debajo de la boca la lámina tiene la sombra de la mandíbula: con la luz de la escena quedaba como barba
    f0 = fila(ml['cuello'] + 0.075); f1 = fila(ml['cuello'] + 0.02)
    for r_ in range(f0, h):
        t = min(1.0, (r_ - f0) / max(1, f1 - f0)); D[r_] = D[r_] * (1 - t) + np.maximum(D[r_], 1.0) * t
    nariz(info, cabeza)
    # subdivisión de superficie (Catmull-Clark): la cabeza queda redonda y lisa, sin el cuadriculado que deja
    # partir las caras en el lugar; y con vértices de sobra para el dibujo de la cara
    import bpy
    sub = cabeza.modifiers.new('Sub', 'SUBSURF'); sub.levels = sub.render_levels = 2
    with bpy.context.temp_override(object=cabeza, active_object=cabeza, selected_objects=[cabeza]):
        bpy.ops.object.modifier_move_to_index(modifier='Sub', index=0)
        bpy.ops.object.modifier_apply(modifier='Sub')
    # la cara va en una textura (no por vértice): la lámina se agranda con bordes suaves y los ojos, cejas y
    # boca quedan limpios, sin el escalonado de pintar punto por punto
    # hacia el borde de la cabeza, piel lisa; y de costado sólo hasta antes de las orejas (ancho de la frente)
    filas_c = np.nonzero(cab.any(1))[0]; t0 = filas_c[0]
    anchos = [np.ptp(np.nonzero(cab[r])[0]) / 2 for r in range(t0 + 25, t0 + 45) if cab[r].any()]
    xs = np.nonzero(cab[t0 + 25:t0 + 45])[1]; cx_ = xs.mean(); hw = np.median(anchos)
    lado = np.clip((0.92 * hw - np.abs(np.arange(img.shape[1]) - cx_)) / (0.14 * hw), 0, 1)[None, :]
    interior = _blur(((~CL._dil(~cab, 6)) * lado).astype(float), 3)[..., None]
    D = 1 + (D - 1) * interior
    filas = np.nonzero(cab.any(1))[0]; cols = np.nonzero(cab.any(0))[0]
    y0, y1 = max(0, filas[0] - 4), min(h, fila(ml['cuello'] - 0.03)); x0, x1 = max(0, cols[0] - 4), min(img.shape[1], cols[-1] + 5)
    Dc = D[y0:y1, x0:x1]; hc, wc = Dc.shape[:2]; E = 6
    gy = (np.arange(hc * E) + 0.5) / E - 0.5; gx = (np.arange(wc * E) + 0.5) / E - 0.5
    X, Y = np.meshgrid(gx, gy)
    U = CL._muestra(Dc, np.c_[X.ravel(), Y.ravel()]).reshape(hc * E, wc * E, 3)
    Bu = _blur(U, E // 2); U = np.clip(Bu + 1.2 * (Bu - _blur(Bu, E)), 0, 1.3)   # bordes suaves y nítidos
    T = np.clip(skin * luz * U, 0, 1)
    T[-8:, :8] = np.clip(skin * luz, 0, 1)                                       # rincón de piel lisa (nuca)
    H_, W_ = T.shape[:2]
    tex = bpy.data.images.new('Cara_' + info.get('genero', 'x'), W_, H_, alpha=False)
    tex.pixels.foreach_set(np.c_[T[::-1].reshape(-1, 3), np.ones(H_ * W_)].astype(np.float32).ravel())
    tex.file_format = 'PNG'; tex.pack()
    me = cabeza.data; mw = cabeza.matrix_world
    co = np.array([(mw @ v.co)[:] for v in me.vertices]); nr = np.array([(mw.to_3x3() @ v.normal).normalized()[:] for v in me.vertices])
    xy = c0.uv(co)
    uv = np.c_[(xy[:, 0] - x0 + 0.5) / wc, 1 - (xy[:, 1] - y0 + 0.5) / hc]
    esquina = np.array([4 / W_, 4 / H_])
    li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li)
    luv = uv[li].copy()
    de_frente = (nr @ c0.dir() > -0.05) & (co[:, 1] < 0.02)
    for pl in me.polygons:
        vv = pl.vertices[:]
        if not all(de_frente[k] for k in vv):
            luv[pl.loop_start:pl.loop_start + pl.loop_total] = esquina
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    lay = me.uv_layers.new(name='UVMap'); lay.data.foreach_set('uv', luv.astype(np.float32).ravel())
    while me.color_attributes: me.color_attributes.remove(me.color_attributes[0])
    m = mats['cara']; nt = m.node_tree; nodo = nt.nodes.new('ShaderNodeTexImage'); nodo.image = tex
    nodo.extension = 'EXTEND'
    nt.links.new(nodo.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    for k in range(len(me.materials)): me.materials[k] = m

def _z_nariz(c, v):
    """Altura de la punta de la nariz de la lámina: lo más adelante del perfil (vista de costado)."""
    m = v['mask']; top = v['top']
    filas = np.arange(top + 20, top + 110)
    frente = np.array([np.nonzero(m[r])[0].max() if m[r].any() else 0 for r in filas], float)
    frente = np.convolve(frente, np.ones(3) / 3, 'same')
    r = filas[1 + np.argmax(frente[1:-1])]
    return (c.v['bot'] - r) * c.k

def nariz(info, cabeza, esc=1.2):
    """La nariz va a la altura de la de la lámina y un poco más grande."""
    z = _z_nariz(info['cams'][2], info['vistas'][2])
    me = cabeza.data; co = np.array([x.co[:] for x in me.vertices])
    partes = [np.array(p) for p in _partes(cabeza)]
    cand = [p for p in partes if len(p) < 0.2 * len(co) and abs(co[p, 0].mean()) < 0.02 and co[p, 1].mean() < -0.1]
    if not cand: print('nariz: no encontrada'); return
    p = min(cand, key=lambda q: co[q, 1].min()); P = co[p]; cen = P.mean(0)
    resto = np.setdiff1d(np.arange(len(co)), p)
    cara = co[resto][(np.abs(co[resto, 0]) < 0.015) & (np.abs(co[resto, 2] - z) < 0.012) & (co[resto, 1] < 0)]
    yc = cara[:, 1].min() if len(cara) else cen[1]
    Q = cen + (P - cen) * esc; Q[:, 2] += z - cen[2]
    Q[:, 1] += (yc + 0.012) - Q[:, 1].max()           # la parte de atrás, metida 1,2 cm en la cara
    for i, q in zip(p, Q): me.vertices[i].co = q
    me.update()
    print('nariz: de z %.3f a %.3f, punta y %.3f' % (cen[2], z, Q[:, 1].min()))

def pegar_capas(cabeza, pelos, sep=0.0022):
    """La capa de pelo pegada a la cabeza (material 0) se armó sobre la cabeza sin subdividir: la cabeza final,
    más redonda, asomaba por debajo. Cada vértice de la capa queda al menos `sep` por fuera de la cabeza."""
    from mathutils.bvhtree import BVHTree
    mw = cabeza.matrix_world
    bvh = BVHTree.FromPolygons([mw @ v.co for v in cabeza.data.vertices], [p.vertices[:] for p in cabeza.data.polygons])
    for o in pelos:
        me = o.data; mi = o.matrix_world.inverted(); mo = o.matrix_world
        capa = {i for p in me.polygons if p.material_index == 0 for i in p.vertices}
        n = 0
        for i in capa:
            v = me.vertices[i]; p = mo @ v.co
            loc, nr, _, _ = bvh.find_nearest(p)
            if loc is None: continue
            if (p - loc).dot(nr) < sep:
                v.co = mi @ (loc + nr * sep); n += 1
        me.update()
        print('capa', o.name, 'vértices corridos', n, 'de', len(capa))
