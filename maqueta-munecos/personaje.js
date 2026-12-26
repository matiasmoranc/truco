// Personaje vestible para juegos web con three.js.
// const p = await Personaje.cargar('hombre.glb') // o 'mujer.glb'; escena.add(p.objeto); p.animar('Caminar');
// En cada cuadro: p.actualizar(segundos).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'; // descomprime los .glb

const giroX = g => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(g));
const giroZ = g => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(g));
const ANTEBRAZO = giroX(-74), MANO = giroX(-12);

export class Personaje {
  // Carga desde una URL o desde un ArrayBuffer
  static async cargar(origen) {
    const cargador = new GLTFLoader();
    cargador.setMeshoptDecoder(MeshoptDecoder);
    const gltf = typeof origen === 'string' ? await cargador.loadAsync(origen) : await cargador.parseAsync(origen, '');
    return new Personaje(gltf);
  }

  constructor(gltf) {
    this.objeto = gltf.scene;
    this.quien = 'hombre'; // 'hombre' o 'mujer', viene en el archivo
    this.defecto = {};     // conjunto con el que arranca
    this.catalogo = {};   // slot -> item -> { label, mallas, color }
    this.puesto = {};     // slot -> item puesto
    this.colores = {};    // slot -> color elegido
    this.huesos = {};
    gltf.scene.traverse(n => {
      const d = n.userData;
      if (d.quien) { this.quien = d.quien; this.defecto = d.defecto; }
      if (!d.slot) { if (n.isBone || n.name) this.huesos[n.name] = n; return; }
      n.traverse(m => {
        if (!m.isMesh) return;
        m.castShadow = m.receiveShadow = true;
        if (m.isSkinnedMesh) m.frustumCulled = false; // la ropa flexible se mueve fuera de su caja
      });
      const items = (this.catalogo[d.slot] ??= {});
      const it = (items[d.item] ??= { label: d.label, mallas: [] });
      it.mallas.push(n);
    });
    for (const items of Object.values(this.catalogo)) for (const it of Object.values(items)) this.#prepararColor(it);
    // La cartera cuelga de un punto propio, para que quede vertical aunque el brazo se mueva
    this.colgantes = [];
    this.objeto.updateMatrixWorld(true);
    for (const it of Object.values(this.catalogo.mano || {})) {
      const nodos = it.mallas.filter(n => n.userData.cuelga);
      if (!nodos.length) continue;
      const mano = this.huesos[nodos[0].userData.bone], caja = new THREE.Box3(), punto = new THREE.Group();
      for (const n of nodos) caja.expandByObject(n, true);
      caja.getCenter(punto.position).setY(caja.max.y - 0.015);
      mano.add(punto);
      punto.position.copy(mano.worldToLocal(punto.position));
      punto.updateMatrixWorld(true);
      for (const n of nodos) punto.attach(n);
      this.colgantes.push(punto);
    }
    this.mezclador = new THREE.AnimationMixer(gltf.scene);
    this.acciones = Object.fromEntries(gltf.animations.map(a => [a.name, this.mezclador.clipAction(a)]));
    this.animacion = null;
    this.ponerPrenda('cuerpo', Object.keys(this.catalogo.cuerpo)[0]);
  }

  // El color que se puede cambiar es el que ocupa más superficie en la prenda
  #prepararColor(it) {
    const area = {};
    for (const n of it.mallas) if (!n.userData.fijo) area[n.userData.color] = (area[n.userData.color] || 0) + n.userData.area;
    it.color = Object.entries(area).sort((a, b) => b[1] - a[1])[0]?.[0];
    it.material = null;
    for (const n of it.mallas) if (n.userData.color === it.color && !n.userData.fijo) n.traverse(m => {
      if (!m.isMesh) return;
      it.material ??= m.material.clone(); // copia propia: no tiñe otras prendas
      m.material = it.material;
    });
  }

  get slots() { return Object.keys(this.catalogo); }

  // Opciones visibles de un slot: [{ item, label, color, nuevo }]
  items(slot) {
    return Object.entries(this.catalogo[slot] || {}).filter(([, i]) => !i.mallas[0].userData.oculto)
      .sort(([, a], [, b]) => (a.mallas[0].userData.orden ?? 999) - (b.mallas[0].userData.orden ?? 999)) // lo nuevo, primero
      .map(([item, i]) => ({ item, label: i.label, color: i.color, nuevo: !!i.mallas[0].userData.nuevo }));
  }

  ponerPrenda(slot, item) {
    if (!this.catalogo[slot]?.[item]) return false;
    this.puesto[slot] = item;
    // Un vestido va en lugar de remera y pantalón, que quedan guardados para cuando se saca
    if (slot === 'torso' || slot === 'piernas') delete this.puesto.vestido;
    if (this.colores[slot]) this.#tenir(slot);
    this.refrescar();
    return true;
  }

  quitarPrenda(slot) {
    if (slot === 'cuerpo') return;
    delete this.puesto[slot];
    this.refrescar();
  }

  // color: '#rrggbb', o null para volver al original
  cambiarColor(slot, color) {
    if (color) this.colores[slot] = color; else delete this.colores[slot];
    this.#tenir(slot);
  }

  #tenir(slot) {
    const it = this.catalogo[slot]?.[this.puesto[slot]];
    it?.material?.color.set(this.colores[slot] || it.color);
  }

  // Decide qué mallas se ven, según lo puesto y las reglas entre prendas
  refrescar() {
    const visibles = {};
    for (const slot in this.puesto) visibles[slot] = this.puesto[slot];
    if (visibles.vestido) { delete visibles.torso; delete visibles.piernas; }
    // Para tirar una carta guarda lo que tenga en la mano derecha, salvo las cartas
    if (this.animacion === 'TirarCarta' && visibles.mano && visibles.mano !== 'cartas'
      && this.catalogo.mano[visibles.mano].mallas.some(n => n.userData.bone === 'handR')) delete visibles.mano;
    // Con sombrero, el pelo pasa a su versión corta para no atravesarlo
    // (una vincha o una flor van con el pelo entero, salvo que sea muy voluminoso)
    const entero = this.catalogo.sombrero?.[visibles.sombrero]?.mallas[0].userData.pelo_completo
      && !this.catalogo.pelo?.[visibles.pelo]?.mallas[0].userData.voluminoso;
    if (visibles.sombrero && visibles.pelo && !entero) {
      const corto = this.catalogo.pelo[visibles.pelo].mallas[0].userData.con_sombrero;
      if (corto) {
        visibles.pelo = corto;
        this.catalogo.pelo[corto].material?.color.set(this.colores.pelo || this.catalogo.pelo[this.puesto.pelo].color);
      }
    }
    // Un abrigo con mangas esconde las mangas y los volados de abajo, que lo atravesarían
    const conMangas = this.catalogo.abrigo?.[visibles.abrigo]?.mallas.some(n => n.userData.bone === 'uarmR');
    // Una campera cerrada tapa todo lo de arriba: así no asoman bolsillos, cordones ni volados
    const cerrado = this.catalogo.abrigo?.[visibles.abrigo]?.mallas[0].userData.cerrado;
    // Con abrigo de mangas no van bolsillos ni cordones de abajo; con capucha propia, tampoco otro cuello o capucha
    const bulto = !conMangas ? 9 : this.catalogo.abrigo[visibles.abrigo].mallas[0].userData.semi ? 1 : 2;
    const tapadas = new Set();
    for (const slot in visibles) for (const n of this.catalogo[slot][visibles[slot]].mallas) for (const t of n.userData.tapa || []) tapadas.add(t);
    for (const slot in this.catalogo) for (const item in this.catalogo[slot]) {
      const si = visibles[slot] === item;
      // Con pañuelo o bufanda se esconde el cuello de la camisa, que quedaría atravesado
      for (const n of this.catalogo[slot][item].mallas) n.visible = si && !tapadas.has(n.name) && !(n.userData.cuello && visibles.cuello)
        && !(conMangas && (slot === 'torso' || slot === 'vestido') && (/^(uarm|farm)/.test(n.userData.bone) || n.userData.volado))
        && !(cerrado && ['torso', 'vestido', 'piernas'].includes(slot) && /^(torso|uarm|farm)/.test(n.userData.bone))
        && !(n.userData.bulto >= bulto)
        && !(n.userData.bajo_ropa && (visibles.torso || visibles.vestido));
    }
  }

  // Quieto, Caminar, Saludar, Festejar, TirarCarta
  animar(nombre, { fundido = 0.25, repetir = true } = {}) {
    const a = this.acciones[nombre];
    if (!a || this.animacion === nombre) return;
    this.#sinRetoques();
    const previa = this.acciones[this.animacion];
    a.reset().setLoop(repetir ? THREE.LoopRepeat : THREE.LoopOnce).play();
    a.clampWhenFinished = !repetir;
    if (previa && fundido) a.crossFadeFrom(previa, fundido, false); else previa?.stop();
    this.animacion = nombre;
    this.refrescar();
  }

  actualizar(segundos) {
    // Deshace los retoques del cuadro anterior antes de avanzar la animación
    this.#sinRetoques();
    this.mezclador.update(segundos);
    for (const n of ['farmR', 'farmL', 'handR', 'handL', 'uarmR', 'uarmL']) (this.#pose[n] ??= new THREE.Quaternion()).copy(this.huesos[n].quaternion);
    // Con algo en la mano, el antebrazo se levanta para que el mate no se vuelque
    const nodo = this.catalogo.mano?.[this.puesto.mano]?.mallas[0];
    const lado = nodo?.userData.cuelga ? null : nodo?.userData.bone.slice(-1); // la cartera cuelga
    for (const l of ['R', 'L']) {
      const libre = this.animacion === 'Quieto' || this.animacion === 'Caminar' || (l === 'L' && this.animacion !== 'Festejar');
      const meta = l === lado && libre ? 1 : 0;
      const p = (this.#agarre[l] += (meta - this.#agarre[l]) * Math.min(1, segundos * 8));
      if (p < 0.001) continue;
      this.huesos['farm' + l].quaternion.slerp(ANTEBRAZO, p);
      this.huesos['hand' + l].quaternion.slerp(MANO, p);
    }
    // Con pollera ancha los brazos van un poco más abiertos, para no hundirse en la tela
    const ancha = ['vestido', 'piernas'].some(s => this.catalogo[s]?.[this.puesto[s]]?.mallas.some(n => n.visible && n.userData.ancha));
    this.#abrir += ((ancha && this.animacion !== 'Festejar' ? 1 : 0) - this.#abrir) * Math.min(1, segundos * 8);
    if (this.#abrir > 0.001) {
      this.huesos.uarmR.quaternion.premultiply(giroZ(-8 * this.#abrir));
      this.huesos.uarmL.quaternion.premultiply(giroZ(8 * this.#abrir));
    }
    for (const c of this.colgantes) {
      if (!c.children[0].visible) continue;
      this.objeto.updateMatrixWorld(true);
      c.parent.getWorldQuaternion(c.quaternion).invert().multiply(this.objeto.getWorldQuaternion(new THREE.Quaternion()));
    }
    this.#moverCartas(segundos);
  }
  #agarre = { R: 0, L: 0 };
  #abrir = 0;
  #pose = {};
  #sinRetoques() {
    for (const n in this.#pose) this.huesos[n].quaternion.copy(this.#pose[n]);
    this.#pose = {};
  }

  // ---- La carta que sale volando en 'TirarCarta' ----
  // Para usar tus cartas: p.crearCarta = () => unObjeto3D (acostado, con la cara hacia +Y).
  // p.alTirarCarta = carta => {} avisa cuando la carta sale de la mano; p.alCaerCarta, cuando se apoya.
  // p.destinoCarta es dónde cae, en metros desde los pies: x a su izquierda, z hacia adelante.
  destinoCarta = new THREE.Vector3(-0.1, 0.012, 1.25);
  crearCarta = () => {
    const lado = new THREE.MeshStandardMaterial({ color: '#fbf5e6', roughness: 0.6 });
    return new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.26), lado);
  };
  alTirarCarta = null;
  alCaerCarta = null;
  #cartas = [];       // las que están volando o sobre la mesa
  #enMano = null;     // la que está por tirar
  #antes = 0;

  #moverCartas(segundos) {
    const a = this.acciones.TirarCarta;
    if (this.animacion === 'TirarCarta' && a) {
      const u = a.time / a.getClip().duration, SALE = 0.47;
      if (!this.#enMano && u > 0.07 && u < SALE) {
        const c = this.#enMano = this.crearCarta();
        c.traverse(x => { if (x.isMesh) x.castShadow = x.receiveShadow = true; });
        this.huesos.handR.add(c);
        c.position.set(0, -0.15, 0.075);
        c.rotation.set(Math.PI / 2, 0, 0);
      }
      const paso = u >= SALE && this.#antes < SALE || u < this.#antes && this.#antes < SALE;
      if (this.#enMano && paso) this.#soltar();
      this.#antes = u;
    } else if (this.#enMano) {
      this.#enMano.removeFromParent(); this.#enMano = null; this.#antes = 0;
    }
    for (const v of [...this.#cartas]) {
      v.t += segundos;
      const k = Math.min(1, v.t / 0.6);
      v.carta.position.lerpVectors(v.desde, v.hasta, k);
      v.carta.position.y += 0.34 * 4 * k * (1 - k) * (1 - k);
      v.carta.quaternion.slerpQuaternions(v.giro, v.plano, Math.min(1, k * 1.8));
      if (k < 1) v.carta.rotateY((1 - k) * 9);
      else if (!v.cayo) { v.cayo = true; this.alCaerCarta?.(v.carta); }
      // quedan a la vista las últimas tres, y se van solas a los 9 segundos
      const s = Math.max(0, Math.min(1, (9 - v.t) * 3));
      v.carta.scale.setScalar(s);
      if (!s) this.#sacar(v);
    }
  }

  #soltar() {
    const carta = this.#enMano; this.#enMano = null;
    this.objeto.updateMatrixWorld(true);
    this.objeto.attach(carta);
    const azar = () => Math.random() - 0.5;
    const hasta = this.destinoCarta.clone().add(new THREE.Vector3(azar() * 0.4, this.#cartas.length * 0.007, azar() * 0.3));
    const plano = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), azar() * 1.4);
    this.#cartas.push({ carta, t: 0, desde: carta.position.clone(), hasta, giro: carta.quaternion.clone(), plano });
    if (this.#cartas.length > 3) this.#sacar(this.#cartas[0]);
    this.alTirarCarta?.(carta);
  }

  #sacar(v) { v.carta.removeFromParent(); this.#cartas.splice(this.#cartas.indexOf(v), 1); }

  // Levanta todas las cartas tiradas
  juntarCartas() { for (const v of [...this.#cartas]) this.#sacar(v); }

  // Para guardar y recuperar el conjunto
  exportar() { return { puesto: { ...this.puesto }, colores: { ...this.colores } }; }
  importar(d) {
    this.puesto = {};
    this.colores = { ...d.colores };
    for (const s in d.puesto) this.ponerPrenda(s, d.puesto[s]);
    if (!this.puesto.cuerpo) this.ponerPrenda('cuerpo', Object.keys(this.catalogo.cuerpo)[0]);
    for (const s in this.puesto) this.#tenir(s);
    this.refrescar();
  }
}
