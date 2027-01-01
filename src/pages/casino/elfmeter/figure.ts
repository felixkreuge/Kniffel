// Figuren: lädt Netz + Bewegungen (erzeugt mit scripts/elfmeter) und steuert das Skelett
import * as THREE from 'three'

type Arr = Float32Array | Int16Array | Uint16Array | Uint8Array | Int8Array
interface Pack { head: Record<string, never>; arr: Record<string, Arr> }
const KIND: Record<string, new (b: ArrayBuffer, o: number, n: number) => Arr> = { float32: Float32Array, int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array }
export async function loadPack(url: string): Promise<Pack> {
  const r = await fetch(url); if (!r.ok) throw new Error('Laden fehlgeschlagen')
  const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), arr: Record<string, Arr> = {}
  for (const [k, [t, o, len]] of Object.entries(head.arrays as Record<string, [string, number, number]>)) arr[k] = new KIND[t](b, 4 + n + o, len)
  return { head, arr }
}

export type Region = [x: number, y0: number, y1: number, v0: number, v1: number]
export interface FigureHead { shirt: Region; shorts: Region; socks: Region; joints: number[][]; low: number; names: string[]; parents: number[] }
const V = THREE.Vector3, Q = THREE.Quaternion

/** Haltung: Wurzel + lokale Drehung je Knochen */
export interface Pose { root: THREE.Vector3; q: THREE.Quaternion[] }
export const newPose = (n: number): Pose => ({ root: new V(), q: Array.from({ length: n }, () => new Q()) })
export function copyPose(a: Pose, b: Pose) { a.root.copy(b.root); a.q.forEach((q, i) => q.copy(b.q[i])) }
export function blendPose(a: Pose, b: Pose, t: number) { a.root.lerp(b.root, t); a.q.forEach((q, i) => q.slerp(b.q[i], t)) }

export class Clip {
  fps: number; n: number; hit: number; ball: [number, number]; dur: number
  private q: Int16Array; private r: Float32Array
  constructor(p: Pack, name: string, private bones: number[]) {
    const h = (p.head as unknown as { clips: Record<string, { fps: number; n: number; hit: number; ball: [number, number] }> }).clips[name]
    this.fps = h.fps; this.n = h.n; this.hit = h.hit ?? 0; this.ball = h.ball ?? [0, 0]; this.dur = (h.n - 1) / h.fps
    this.q = p.arr[name + '_q'] as Int16Array; this.r = p.arr[name + '_r'] as Float32Array
  }
  sample(t: number, out: Pose) {
    const f = Math.max(0, Math.min(this.n - 1.001, t * this.fps)), i = Math.floor(f), a = f - i, B = this.bones.length, r = this.r, q = this.q
    out.root.set(r[i * 3] * (1 - a) + r[i * 3 + 3] * a, r[i * 3 + 1] * (1 - a) + r[i * 3 + 4] * a, r[i * 3 + 2] * (1 - a) + r[i * 3 + 5] * a)
    for (const x of out.q) x.identity()
    for (let k = 0; k < B; k++) {
      const o = (i * B + k) * 4, p = o + B * 4
      out.q[this.bones[k]].set(q[o] * (1 - a) + q[p] * a, q[o + 1] * (1 - a) + q[p + 1] * a, q[o + 2] * (1 - a) + q[p + 2] * a, q[o + 3] * (1 - a) + q[p + 3] * a).normalize()
    }
  }
}

const geo = (p: Pack, k: string, uv: boolean) => {
  const g = new THREE.BufferGeometry(), a = p.arr
  const pos = new Float32Array(a[k + '_p'].length / 4 * 3); for (let i = 0, j = 0; i < a[k + '_p'].length; i += 4) for (let c = 0; c < 3; c++) pos[j++] = a[k + '_p'][i + c] / 20000
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(a[k + '_n'], 4, true))
  g.setAttribute('tone', new THREE.BufferAttribute(a[k + '_c'], 4, true))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(a[k + '_j'], 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(a[k + '_w'], 4, true))
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(a[k + '_u'], 2, true))
  g.setIndex(new THREE.BufferAttribute(a[k + '_i'], 1)); return g
}

export class Figure {
  group = new THREE.Group(); bones: THREE.Bone[] = []; head: FigureHead; pose: Pose
  kit: THREE.MeshStandardMaterial; trim = { value: new THREE.Color('#ffffff') }
  private J: THREE.Vector3[]; private I: Record<string, number>
  constructor(p: Pack) {
    const h = this.head = p.head as unknown as FigureHead
    this.J = h.joints.map((j) => new V(...(j as [number, number, number]))); this.I = Object.fromEntries(h.names.map((n, i) => [n, i])); this.pose = newPose(h.names.length)
    h.names.forEach((n, i) => { const b = new THREE.Bone(); b.name = n; const pa = h.parents[i]; if (pa >= 0) { this.bones[pa].add(b); b.position.copy(this.J[i]).sub(this.J[pa]) } else b.position.copy(this.J[i]); this.bones.push(b) })
    const inv = this.J.map((j) => new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)), sk = new THREE.Skeleton(this.bones, inv)
    // Haut, Haare, Schuhe: Farbe + Rauheit stecken in den Punkten
    const skin = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: .55 })
    skin.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tone; varying vec4 vTone; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone; vP = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTone; varying vec3 vP; float h3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); vec4 a = fract(sin(vec4(0.,1.,57.,58.) + dot(i, vec3(1.,57.,113.))) * 43758.5), b = fract(sin(vec4(113.,114.,170.,171.) + dot(i, vec3(1.,57.,113.))) * 43758.5); vec4 m = mix(a, b, f.z); return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y); }')
        // Haar (Rauheit .9): feine Strähnen, Haut: leichte Poren
        .replace('#include <color_fragment>', 'diffuseColor.rgb = pow(vTone.rgb, vec3(2.2)); if (abs(vTone.a - .9) < .012) { float st = h3(vP * vec3(620., 90., 260.)) * .65 + h3(vP * vec3(1300., 200., 600.)) * .35; diffuseColor.rgb *= .35 + 1.5 * st * st; } else if (vTone.a < .6 && vTone.a > .5) diffuseColor.rgb *= .94 + .12 * h3(vP * 900.);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vTone.a;')
        // Haut lässt Licht am Rand durchscheinen
        .replace('#include <opaque_fragment>', 'float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.); outgoingLight += diffuseColor.rgb * rim * .35;\n#include <opaque_fragment>')
    }
    this.kit = new THREE.MeshStandardMaterial({ roughness: .78, side: THREE.DoubleSide, envMapIntensity: .6 })
    this.kit.onBeforeCompile = (s) => {
      s.uniforms.uTrim = this.trim
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tone; varying vec4 vTone;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTone; uniform vec3 uTrim;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uTrim, smoothstep(.4, .6, vTone.g)) * mix(1., vTone.r, .85);\nfloat knit = sin(vMapUv.x * 1500.) * sin(vMapUv.y * 1500.); diffuseColor.rgb *= 1. + knit * .05;')
        .replace('#include <opaque_fragment>', 'float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5); outgoingLight += (diffuseColor.rgb * .5 + .02) * rim * .6;\n#include <opaque_fragment>')
    }
    const root = new THREE.Group(); root.add(this.bones[0]); this.group.add(root)
    for (const [k, m] of [['a', skin], ['k', this.kit]] as const) {
      const me = new THREE.SkinnedMesh(geo(p, k, k === 'k'), m); me.bind(sk, new THREE.Matrix4()); me.frustumCulled = false; me.castShadow = me.receiveShadow = true; root.add(me)
    }
    this.rest()
  }
  idx(n: string) { return this.I[n] }
  /** Länge zwischen zwei Gelenken */
  len(a: string, b: string) { return this.J[this.I[a]].distanceTo(this.J[this.I[b]]) }
  rest() { this.pose.root.copy(this.J[0]).y -= this.head.low; this.pose.q.forEach((q) => q.identity()); this.apply() }
  apply() { const p = this.pose; this.bones[0].position.copy(p.root); p.q.forEach((q, i) => this.bones[i].quaternion.copy(q)) }
  /** Gelenk im Raum der Figur (ohne group) */
  at(n: string, out = new V()) {
    out.set(0, 0, 0); let i = this.I[n]; const P = this.head.parents
    while (P[i] >= 0) { out.applyQuaternion(this.pose.q[i]).add(this.bones[i].position); i = P[i] }
    return out.applyQuaternion(this.pose.q[i]).add(this.pose.root)
  }
  globalQ(n: string, out = new Q()) { out.identity(); let i = this.I[n]; const P = this.head.parents; while (i >= 0) { out.premultiply(this.pose.q[i]); i = P[i] } return out }
  /** Arm oder Bein zum Ziel strecken (Zwei-Gelenk-IK), pole = Richtung für Ellenbogen/Knie */
  reach(a: string, b: string, c: string, target: THREE.Vector3, pole: THREE.Vector3, w = 1) {
    const A = this.at(a, t1), la = this.len(a, b), lb = this.len(b, c), d = t2.copy(target).sub(A); const L = Math.min(la + lb - .004, Math.max(.12, d.length())); d.normalize()
    const x = (la * la - lb * lb + L * L) / (2 * L), y = Math.sqrt(Math.max(0, la * la - x * x))
    const side = t3.copy(pole).addScaledVector(d, -pole.dot(d)).normalize(), elbow = t4.copy(d).multiplyScalar(x).addScaledVector(side, y), fore = t5.copy(d).multiplyScalar(L).sub(elbow)
    const par = this.globalQ(this.head.names[this.head.parents[this.I[a]]], q1), rA = t6.copy(this.J[this.I[b]]).sub(this.J[this.I[a]]).normalize(), rB = t7.copy(this.J[this.I[c]]).sub(this.J[this.I[b]]).normalize()
    // Kürzeste Drehung im Raum des Elternteils, damit sich Schulter und Hüfte nicht verdrillen
    const inv = q2.copy(par).invert(), dA = elbow.normalize().applyQuaternion(inv), qa = q3.setFromUnitVectors(rA, dA)
    const dB = fore.normalize().applyQuaternion(inv).applyQuaternion(q4.copy(qa).invert()), qb = q5.setFromUnitVectors(rB, dB)
    this.pose.q[this.I[a]].slerp(qa, w); this.pose.q[this.I[b]].slerp(qb, w)
  }
}
const t1 = new V(), t2 = new V(), t3 = new V(), t4 = new V(), t5 = new V(), t6 = new V(), t7 = new V(), q1 = new Q(), q2 = new Q(), q3 = new Q(), q4 = new Q(), q5 = new Q()
