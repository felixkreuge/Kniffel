// Torwart: Haltung aus Physik + IK. Steht tief, drückt sich ab, fliegt, streckt sich zum Ball, landet
import * as THREE from 'three'
import type { Figure } from './figure'
import { GOAL } from './stadium'

const V = THREE.Vector3, Q = THREE.Quaternion, rad = THREE.MathUtils.degToRad, { smoothstep: ss, lerp, clamp } = THREE.MathUtils
/** Wohin die Hände wann wollen (Weltmaße, Zeit ab Schuss). caught = hält den Ball fest */
export interface Dive { x: number; y: number; z: number; at: number; caught: boolean }
const LINE = GOAL.z + .32, REACH = 1.2
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1), q = new Q(), v = new V(), p = new V(), hand = new V(), foot = new V(), pole = new V(), body = new Q()

export function poseKeeper(f: Figure, t: number, clock: number, dive: Dive | null, ball: THREE.Vector3) {
  const P = f.pose, B = (n: string) => P.q[f.idx(n)], S = f.group.scale.x
  P.q.forEach((e) => e.identity()); f.group.position.set(0, .008, LINE)
  const set = (n: string, ax: THREE.Vector3, deg: number) => B(n).multiply(q.setFromAxisAngle(ax, rad(deg)))
  // Bereitschaft: wippen, kurz vor dem Schuss tief gehen
  const load = ss(t, -.42, -.12) * (1 - ss(t, .0, .25)), bob = Math.sin(clock * 5.2), sway = Math.sin(clock * 1.7)
  const ready = { x: sway * .12 * (1 - load), y: .9 + bob * .018 - load * .13 }
  let roll = 0, fly = 0, k = 0, rx = ready.x, ry = ready.y, rz = 0, land = 0
  if (dive) {
    const go = Math.min(-.1, dive.at - .52), dx = dive.x, sg = Math.sign(dx) || 1, a = Math.abs(dx), hy = dive.y
    const w = ss(a, .35, 1.7), phi = rad(lerp(88, 56, ss(hy, .5, 2.3))) * w
    const tx = lerp(dx * .75, dx - sg * Math.sin(phi) * REACH * S, w), ty = Math.max(hy - Math.cos(phi) * REACH * S, lerp(.66, .2, w))
    const u = clamp((t - go) / (dive.at - go), 0, 1), e = u * u * (3 - 2 * u) * .55 + u ** 1.6 * .45; k = u
    const jump = w * .22 * Math.sin(Math.PI * Math.min(1, u * 1.05)) + Math.max(0, ty - ready.y) * .2 * Math.sin(Math.PI * u)
    const dip = -.16 * Math.sin(Math.PI * clamp(u * 2.4, 0, 1)) * (1 - w * .3)
    rx = lerp(ready.x, tx, e); ry = lerp(ready.y, ty, ss(u, .25, 1)) + jump * .6 + dip; rz = (dive.z - LINE) * .35 * e; roll = -sg * phi * ss(u, .12, .95); fly = ss(u, .42, .8) * w
    if (t > dive.at) {
      const s = t - dive.at, vx = (tx - ready.x) / (dive.at - go) * .9 * w, low = lerp(.84, .245, w), vy = lerp(0, .5, w)
      rx = tx + vx / 5 * (1 - Math.exp(-5 * s)); const fall = ty + vy * s - 4.9 * s * s; ry = Math.max(low, fall); if (w < .5) ry = lerp(ty, .84, ss(s, 0, .5))
      const hit = Math.max(0, (vy + Math.sqrt(vy * vy + 19.6 * Math.max(0, ty - low))) / 9.8); land = ss(s, hit - .08, hit + .22) * w; roll = -sg * lerp(phi, rad(86), ss(s, 0, hit + .1) * w)
      ry += land * .05 * Math.exp(-(((s - hit - .12) / .07) ** 2))
    }
  }
  P.root.set(rx, ry, rz).divideScalar(S)
  const lean = lerp(26 + load * 10, 4, Math.max(fly, k * .6))
  body.setFromAxisAngle(Z, roll); B('hips').copy(body).multiply(q.setFromAxisAngle(X, rad(lean * .45)))
  set('spine', X, lean * .25); set('chest', X, lean * .25)
  if (fly > 0) { const s = -Math.sign(roll); set('spine', Z, s * 7 * fly); set('chest', Z, s * 9 * fly); set('hips', Y, -s * 14 * fly) }
  // Blick zum Ball
  f.at('head', p); v.copy(ball).sub(f.group.position).divideScalar(S).sub(p).normalize(); f.globalQ('upper', q); v.applyQuaternion(q.invert())
  const yaw = clamp(Math.atan2(v.x, v.z), -1, 1), pitch = clamp(-Math.asin(clamp(v.y, -1, 1)), -.8, .7)
  for (const n of ['neck', 'head']) B(n).multiply(q.setFromAxisAngle(Y, yaw * .5)).multiply(q.setFromAxisAngle(X, pitch * .5))
  const sgn = dive ? Math.sign(dive.x) || 1 : 1
  for (const [s, g] of [['L', 1], ['R', -1]] as const) {
    // Beine: erst am Boden, im Flug nachgezogen; das nähere Knie angewinkelt
    const near = g === sgn
    foot.set(g * (.3 + load * .05), .085, .02)
    if (!dive && Math.abs(bob) > 0) foot.y += Math.max(0, Math.sin(clock * 5.2 + (g > 0 ? 0 : Math.PI))) * .012
    if (dive && k > 0) { const push = ss(k, near ? .05 : .0, near ? .35 : .3); foot.x = lerp(foot.x, near ? sgn * .62 + rx * .25 : foot.x + rx * .35, push * (1 - fly)); if (near) foot.y += Math.sin(Math.PI * clamp(k * 2.6, 0, 1)) * .1 }
    foot.divideScalar(S)
    if (fly > 0) { v.set(g * (near ? .1 : .16), near ? -.62 : -.94, near ? .12 : -.14); if (land) v.lerp(p.set(g * .1, near ? -.66 : -.86, near ? .26 : .02), land); v.applyQuaternion(body).add(P.root); v.y = Math.max(v.y, .07); foot.lerp(v, fly) }
    pole.set(g * .35, 0, 1).applyQuaternion(body); f.reach('thigh' + s, 'shin' + s, 'foot' + s, foot, pole)
    f.globalQ('shin' + s, q).invert(); B('foot' + s).copy(q.multiply(body)).multiply(new Q().setFromAxisAngle(X, rad(50 * fly * (near ? .5 : 1)))) 
    if (fly < 1) B('foot' + s).slerp(f.globalQ('shin' + s, new Q()).invert(), 1 - fly)
    // Hände
    hand.set(g * (.44 + load * .06) + rx, .98 + bob * .02 - load * .12 + (ry - ready.y) * .6, .38 + load * .05)
    if (dive && k > 0) {
      const r = ss(k, .15, .96), spread = dive.caught ? .1 : .085
      v.set(dive.x, dive.y, dive.z - LINE); p.set(g * spread, -.05, -.02).applyQuaternion(body); v.add(p)
      if (t > dive.at) { const s2 = t - dive.at; v.x += (rx - lerp(dive.x, rx, 0)) * 0; const off = p.set(g * .15, REACH * S * .86, .16).applyQuaternion(body); off.x += rx; off.y += ry; off.z += rz; v.lerp(off, ss(s2, .02, .3) * ss(Math.abs(dive.x), .8, 1.7)); if (dive.caught) { const c = p.set(g * .1, .42, .3).applyQuaternion(body); c.x += rx; c.y += ry; c.z += rz; v.lerp(c, ss(s2, .18, .55)) } }
      hand.lerp(v, r); hand.y = Math.max(hand.y, .07)
    }
    hand.divideScalar(S)
    if (k > .3) B('clav' + s).multiply(q.setFromAxisAngle(Z, rad(g * 26 * ss(k, .3, .9))))
    pole.set(g * .9, -.5, -.35).applyQuaternion(body); if (land && g === sgn) pole.lerp(p.set(0, .5, 1), land); f.reach('arm' + s, 'fore' + s, 'hand' + s, hand, pole)
    // Handflächen nach vorn, Finger gespreizt
    set('hand' + s, X, lerp(-18, -34, k)); set('fingA' + s, X, -8); set('thumb' + s, Z, g * 12)
  }
}
/** Mitte zwischen den Handflächen (Welt) */
export function palms(f: Figure, out: THREE.Vector3) {
  f.at('fingAL', out).add(f.at('fingAR', v)).multiplyScalar(.5); return out.multiplyScalar(f.group.scale.x).add(f.group.position)
}
