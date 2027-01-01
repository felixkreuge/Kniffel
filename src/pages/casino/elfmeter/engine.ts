// Regie: Szene, Ballflug, Zeitlupe, Kameras. Die Wertung kommt fertig vom Server, hier wird sie nur gezeigt
import * as THREE from 'three'
import { Clip, Figure, blendPose, copyPose, loadPack, newPose, type Pose } from './figure'
import { GOAL, Goal, Stadium, canvasTex, glowTex } from './stadium'
import { poseKeeper, palms, type Dive } from './keeper'
import { BALLS, JERSEYS, JUBEL, KEEPER, paintBall, paintKit, type Jersey } from './looks'
import { KINDS, type Kind, type Result } from './rules'
import { Arena } from './sound'
import schuetze from '../../../assets/elfmeter/schuetze.bin?url'
import torwart from '../../../assets/elfmeter/torwart.bin?url'
import moves from '../../../assets/elfmeter/moves.bin?url'
import fansUrl from '../../../assets/elfmeter/fans.webp?url'

export type View = 'hinten' | 'augen'
export interface Aim { x: number; y: number }
interface Shot { kind: Kind; aim: Aim; bend: number; result?: Result; seed: number; streak: number }
export interface Hooks { onHit?: (r: Result, kmh: number) => void; onReady?: () => void; onReplay?: (on: boolean) => void }
const V = THREE.Vector3, { smoothstep: ss, lerp, clamp } = THREE.MathUtils
const BR = .11, RUN = .85, STEP = 1 / 240, IN = GOAL.w / 2 - BR - .05
type Mode = 'idle' | 'run' | 'replay' | 'jubel'
const frac = (x: number) => x - Math.floor(x)

export class Engine {
  arena = new Arena(); view: View = 'hinten'; hooks: Hooks = {}
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(50, .5, .05, 260)
  private stadium!: Stadium; private goal = new Goal(); private me!: Figure; private tw!: Figure; private clips: Record<string, Clip> = {}; private tmp!: Pose; private tmp2!: Pose
  private ball!: THREE.Mesh; private pos = new V(0, BR, 0); private vel = new V(); private spin = new V(); private free = false
  private mode: Mode = 'idle'; private t = -RUN; private clock = 0; private shot: Shot | null = null; private dive: Dive | null = null; private from = new V(); private to = new V(); private T = .5; private g = 9.8; private v0 = new V(); private hitDone = false; private told = false; private slow = 1; private jt = 0; private jclip = 'jubel'; private idleBlend = 1
  private look = new V(0, 1.2, GOAL.z); private at = new V(.6, 1.9, 6); private cut = true; private raf = 0; private last = 0; private acc = 0; private ms = 16; private dead = false; private ratio = 2; private kick = 0
  private tufts!: THREE.Points; private tv: Float32Array = new Float32Array(90); private grounded = 0; private keyLight!: THREE.DirectionalLight; private catchAt = new V(); private face = 0
  constructor(private canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap
    this.ratio = Math.min(2, window.devicePixelRatio || 1)
  }
  async load(progress: (p: number) => void) {
    let n = 0; const step = <T,>(p: Promise<T>) => p.then((x) => { progress(++n / 5); return x })
    const [a, b, c, fans] = await Promise.all([step(loadPack(schuetze)), step(loadPack(torwart)), step(loadPack(moves)), step(new THREE.TextureLoader().loadAsync(fansUrl)), step(document.fonts?.load('900 40px Outfit').catch(() => []) ?? Promise.resolve([]))])
    if (this.dead) return
    const s = this.scene; s.background = new THREE.Color('#050b1a'); s.fog = new THREE.Fog('#0b1830', 35, 170)
    const high = (navigator.hardwareConcurrency ?? 4) > 4
    this.stadium = new Stadium(fans, high); s.add(this.stadium.group, this.goal.group)
    this.me = new Figure(a); this.tw = new Figure(b); this.me.group.scale.setScalar(.965); this.tw.group.scale.setScalar(.975); s.add(this.me.group, this.tw.group)
    const bones = (c.head as unknown as { bones: number[] }).bones; for (const k of Object.keys((c.head as unknown as { clips: object }).clips)) this.clips[k] = new Clip(c, k, bones)
    this.tmp = newPose(this.me.bones.length); this.tmp2 = newPose(this.me.bones.length)
    this.lights(); this.makeBall(); this.dress(this.tw, KEEPER, 'BÄR', '1'); this.setKit('heim', '')
    this.resize(); this.reset(); this.loop(performance.now()); this.cut = true
  }
  private lights() {
    const s = this.scene
    s.add(new THREE.HemisphereLight('#a9c6ff', '#1f3d1c', .62))
    const mk = (x: number, y: number, z: number, i: number, size: number, c = '#f3f7ff') => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z - 5); l.target.position.set(0, 0, -5); l.castShadow = true; l.shadow.mapSize.set(size, size); const o = l.shadow.camera; o.left = -9; o.right = 9; o.top = 10; o.bottom = -10; o.near = 5; o.far = 70; l.shadow.bias = -.0006; l.shadow.normalBias = .025; l.shadow.radius = 3; s.add(l, l.target); return l }
    this.keyLight = mk(-17, 27, 20, 2.9, 2048); mk(21, 25, 10, 1.7, 1024); const b = new THREE.DirectionalLight('#9fc2ff', 1.5); b.position.set(6, 18, -30); s.add(b)
    // Spiegelungen: dunkler Himmel, heller Lichtkranz, grüner Boden
    const e = new THREE.Scene(), box = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })), p = box.geometry.attributes.position, col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 40; const k = y < 0 ? [.03, .06, .025] : y < .35 ? [.05, .08, .18] : [.015, .03, .07]; col.set(k, i * 3) } box.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3)); e.add(box)
    const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 15, 17) }); for (let i = 0; i < 26; i++) { const w = i / 26 * Math.PI * 2, q = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.5, .3), lm); q.position.set(Math.cos(w) * 32, 18, Math.sin(w) * 32); q.lookAt(0, 0, 0); e.add(q) }
    const pm = new THREE.PMREMGenerator(this.r); s.environment = pm.fromScene(e, .02).texture; pm.dispose()
  }
  private makeBall() {
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BR, 48, 32), new THREE.MeshStandardMaterial({ roughness: .36 })); this.ball.castShadow = true; this.ball.receiveShadow = true; this.scene.add(this.ball); this.setBall('flutlicht')
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90).fill(-9), 3)); this.tufts = new THREE.Points(g, new THREE.PointsMaterial({ color: '#5d8a35', size: .022 })); this.tufts.frustumCulled = false; this.scene.add(this.tufts)
  }
  setBall(id: string) {
    const b = BALLS[id] ?? BALLS.flutlicht, W = 768, H = 384, px = new ImageData(W, H), bp = new ImageData(W, H); paintBall(px.data, bp.data, W, H, b)
    const m = this.ball.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.bumpMap?.dispose(); m.map = canvasTex(W, H, (c) => c.putImageData(px, 0, 0)); m.bumpMap = canvasTex(W, H, (c) => c.putImageData(bp, 0, 0), false); m.bumpScale = 1.6
    m.metalness = b.metal ?? 0; m.roughness = b.rough ?? .36; if (b.glow) { m.emissive.set(b.glow); m.emissiveMap = canvasTex(W, H, (c) => { const g = new ImageData(W, H); for (let i = 0; i < W * H; i++) { const v = bp.data[i * 4 + 1]; g.data.set([v, v, v, 255], i * 4) } c.putImageData(g, 0, 0) }); m.emissiveIntensity = .9 } else { m.emissive.set('#000'); m.emissiveMap = null } m.needsUpdate = true
  }
  private dress(f: Figure, j: Jersey, name: string, no: string) { f.kit.map?.dispose(); f.kit.map = canvasTex(1024, 1024, (c) => paintKit(c, 1024, j, f.head, name, no)); f.kit.needsUpdate = true; f.trim.value.set(j.trim) }
  setKit(id: string, name: string) { this.dress(this.me, JERSEYS[id] ?? JERSEYS.heim, name, '11') }
  resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix() }
  setView(v: View) { this.view = v; this.cut = true }

  /** Bildpunkt (0..1) → Stelle im Tor, immer innerhalb des Rahmens */
  aimAt(x: number, y: number): Aim {
    const d = new V(x * 2 - 1, 1 - y * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(), k = (GOAL.z - this.cam.position.z) / d.z, p = d.multiplyScalar(Math.max(0, k)).add(this.cam.position)
    return { x: clamp(p.x, -IN, IN), y: clamp(p.y, BR + .04, GOAL.h - BR - .06) }
  }
  /** Bildhöhe (0..1), auf der das Tor in h Metern Höhe liegt */
  goalY(h: number) { return .5 - new V(0, h, GOAL.z).project(this.cam).y / 2 }
  /** Ball im Bild (0..1) */
  ballAt() { const p = this.pos.clone().project(this.cam); return { x: p.x / 2 + .5, y: .5 - p.y / 2 } }
  get ready() { return this.mode === 'idle' }

  shoot(kind: Kind, aim: Aim, bend: number, streak: number) { this.endReplay(); this.reset(); this.shot = { kind, aim, bend, seed: 0, streak }; this.mode = 'run'; this.t = -RUN; this.idleBlend = 0; this.arena.start(); this.arena.rise(); this.stadium.flash.value = 1 }
  result(r: Result, seed: number) { const s = this.shot; if (!s || s.result) return; s.result = r; s.seed = seed; this.plan() }
  /** Server nicht erreicht: zurück auf Anfang */
  cancel() { this.reset() }
  skip() { if (this.mode === 'replay') this.endReplay(true) }
  celebrate(id: string) { this.endReplay(); this.reset(); const j = JUBEL[id] ?? JUBEL.arme; this.jclip = this.clips[j.clip] ? j.clip : 'jubel'; this.mode = 'jubel'; this.jt = 0; this.clips[this.jclip].sample(0, this.tmp); { const q = this.tmp.q[0], d = new V(0, 0, 1).applyQuaternion(q); this.face = -Math.atan2(d.x, d.z) } this.cut = true; this.stadium.mood.value = 1; this.stadium.flash.value = 1; this.stadium.say('TOOOOR!  ★  ', true); this.arena.goal(1) }
  idle() { this.endReplay(); this.reset() }

  /** Flugbahn und Torwart passend zum Ergebnis */
  private plan() {
    const s = this.shot!, { aim, seed, kind } = s, sg = Math.sign(aim.x) || (seed > .5 ? 1 : -1), s2 = frac(seed * 97.31), s3 = frac(seed * 13.7)
    const to = this.to.set(aim.x, aim.y, GOAL.z); this.T = [.56, .47, .39][kind]
    if (s.result === 'post') { if (Math.abs(aim.x) > 1.9 || aim.y < 1.3) { to.x = sg * (GOAL.w / 2 - .015); to.y = clamp(aim.y, .3, 2.1) } else to.y = GOAL.h - .01 }
    if (s.result === 'over') { to.y = 2.95 + s2 * .8; to.x = aim.x * 1.05 }
    if (s.result === 'wide') { to.x = sg * (4.05 + s2 * .6); to.y = Math.min(aim.y, 1.9) }
    const mid = Math.abs(aim.x) < 1; if (s.result === 'save') to.z = GOAL.z + (mid ? .95 : .55)
    const low = to.y < .55; this.g = low ? 4 : kind === 2 ? 6 : 8.4; this.from.set(0, BR, 0)
    const T = this.T; this.v0.set(to.x / T, (to.y - BR + this.g / 2 * T * T) / T, to.z / T)
    this.dive = null; const at = T
    if (s.result === 'save') this.dive = { x: to.x, y: to.y, z: to.z + .1, at, caught: mid || (kind < 2 && s2 < .45) }
    else if (Math.abs(aim.x) > .9 && s3 < .5) this.dive = { x: aim.x - sg * (.62 + s2 * .35), y: clamp(aim.y * .8 - .1, .3, 2), z: GOAL.z + .5, at: at + .1, caught: false } // richtige Ecke, zu spät
    else this.dive = { x: -sg * (2 + s2 * .9), y: .35 + s3 * 1.3, z: GOAL.z + .5, at: at + .06, caught: false }
  }
  private reset() {
    this.mode = 'idle'; this.shot = null; this.dive = null; this.t = -RUN; this.slow = 1; this.hitDone = this.told = this.free = false; this.grounded = 0; this.pos.set(0, BR, 0); this.vel.set(0, 0, 0); this.ball.quaternion.identity(); this.ball.visible = true; this.goal.reset(); this.cut = true; this.stadium.mood.value = .15; this.stadium.flash.value = .25; this.stadium.say('KNIFFEL BERLIN  ★  FLUTLICHTSPIEL  ★  ')
  }
  private endReplay(ready = false) { if (this.mode !== 'replay') return; this.hooks.onReplay?.(false); this.reset(); if (ready) this.hooks.onReady?.() }

  // ── Simulation mit festem Takt ──
  private step(dt: number, live: boolean) {
    this.t += dt; const s = this.shot, t = this.t; this.goal.step(dt, this.clock); if (!s?.result) return
    const r = s.result, A = live ? this.arena : null
    if (t >= 0 && this.kick === 0) { this.kick = 1; A?.kick(s.kind); if (!live) this.arena.kick(0); const P = this.tufts.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < 30; i++) { const q = frac(i * .618), w = frac(i * .37) * 6.28; P.setXYZ(i, Math.cos(w) * .07, .02, Math.sin(w) * .07); this.tv.set([Math.cos(w) * q, 1 + q * 2.2, -1 - q * 2.5], i * 3) } }
    if (t < 0) return
    if (!this.free) {
      const T = this.T, u = Math.min(t, T), c = s.bend * 3.2 * (r === 'save' ? .7 : 1), cu = Math.sin(Math.PI * u / T)
      this.pos.set(this.v0.x * u + c * cu * .5, BR + this.v0.y * u - this.g / 2 * u * u, this.v0.z * u); this.pos.y = Math.max(BR, this.pos.y)
      this.vel.set(this.v0.x - c * .5 * Math.PI / T * (u / T), this.v0.y - this.g * u, this.v0.z); this.spin.set(-16 - s.kind * 7, -s.bend * 60, s.bend * 20)
      if (t >= T) this.impact(r, s, live)
    } else this.fly(dt, r)
    const w = this.spin.length(); if (w > .01) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.spin.clone().divideScalar(w), w * dt))
  }
  private impact(r: Result, s: Shot, live: boolean) {
    this.free = true; const v = this.vel, a = this.arena, s2 = frac(s.seed * 41.3)
    if (r === 'post') { const bar = this.to.y > GOAL.h - .05 && Math.abs(this.to.x) < 3.4; a.post(); this.goal.shake = 1; if (bar) v.set(v.x * .5, s2 > .5 ? 5.5 : -6, -v.z * .42) ; else v.set(-v.x * .55 - Math.sign(this.to.x) * (1.5 + s2 * 3), v.y * .4 + 1, -v.z * .4); this.spin.multiplyScalar(-.6) }
    else if (r === 'save') { a.glove(); if (!this.dive?.caught) { const g = Math.sign(this.to.x) || 1; v.set(g * (4 + s2 * 4) + v.x * .1, 2.2 + s2 * 2.5, Math.abs(this.to.x) > 2.2 && s2 > .4 ? -3.5 : 4.5); this.spin.multiplyScalar(-.5) } }
    if (live && !this.hitDone) {
      this.hitDone = true; const k = KINDS[s.kind].kmh; this.hooks.onHit?.(r, Math.round(lerp(k[0], k[1], frac(s.seed * 7.7))))
      if (r === 'goal') { a.goal(Math.min(1, s.streak / 6)); this.stadium.mood.value = 1; this.stadium.flash.value = 1; this.stadium.say('TOOOOR!  ★  ', true) } else { a.groan(); this.stadium.mood.value = .05 }
    }
  }
  private fly(dt: number, r: Result) {
    const p = this.pos, v = this.vel
    if (r === 'save' && this.dive?.caught) { palms(this.tw, this.catchAt); p.lerp(this.catchAt, 1 - Math.exp(-dt * 40)); this.spin.set(0, 0, 0); return }
    v.y -= 9.8 * dt; v.multiplyScalar(1 - .12 * dt); p.addScaledVector(v, dt)
    if (p.y < BR) { p.y = BR; if (v.y < -.9) { if (v.y < -2 && this.grounded++ < 4) this.arena.bounce(-v.y); v.y *= -.52 } else v.y = 0; const f = Math.exp(-dt * 1.4); v.x *= f; v.z *= f; this.spin.set(v.z / BR, 0, -v.x / BR) }
    if (r === 'goal' || (r === 'save' && p.z < GOAL.z && Math.abs(p.x) < GOAL.w / 2)) {
      for (const sh of this.goal.sheets) { const pen = sh.push(p, BR); if (pen > 0) { const vn = v.dot(sh.n); if (!this.told) { this.told = true; this.arena.net() } const f = (pen * 420 + Math.max(0, vn) * 16) * dt; v.addScaledVector(sh.n, -Math.min(f, Math.max(0, vn) + 1.2 * dt * 10)); v.multiplyScalar(1 - 3.2 * dt); this.spin.multiplyScalar(1 - 4 * dt) } }
      if (p.y > GOAL.h - .16 && p.z < GOAL.z) { p.y = GOAL.h - .16; v.y = Math.min(0, v.y) }
      const X = GOAL.w / 2 + .1; if (Math.abs(p.x) > X && p.z < GOAL.z) { p.x = Math.sign(p.x) * X; v.x *= -.2 } if (p.z < GOAL.z - GOAL.depth - .75) { p.z = GOAL.z - GOAL.depth - .75; v.z = Math.abs(v.z) * .1 }
    }
    if (p.z < GOAL.z - 4.85 && p.y < 1.1 && v.z < 0) { p.z = GOAL.z - 4.85; v.z *= -.4 }
    if (p.z < -22) this.ball.visible = false
  }
  private simulate(dt: number, live: boolean) { this.acc += dt; let n = 0; while (this.acc >= STEP && n++ < 60) { this.acc -= STEP; this.step(STEP, live) } if (n >= 60) this.acc = 0 }

  private loop = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.loop); const raw = (now - this.last) / 1000; this.last = now; if (document.hidden) return
    this.advance(Math.min(.05, Math.max(0, raw)))
    this.r.render(this.scene, this.cam)
    // Zu langsam? Auflösung in Ruhe senken, lieber flüssig
    if (raw < .2) { this.ms = this.ms * .96 + raw * 1000 * .04; if (this.ms > 26 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - .25); this.ms = 16; this.resize() } }
  }
  /** Eine Bildlänge weiter (auch für Tests) */
  advance(dt: number) {
    this.clock += dt; this.stadium.update(dt); const s = this.shot
    if (this.mode === 'run' && s) {
      // Antwort noch unterwegs: der Anlauf zieht sich unmerklich, geschossen wird erst mit Ergebnis
      const want = s.result ? 1 : clamp((-.03 - this.t) / .45, 0, 1); this.slow = lerp(this.slow, want, 1 - Math.exp(-dt * 18)); this.simulate(dt * (s.result ? Math.max(.5, this.slow) : this.slow), true)
      const big = s.result && (s.result === 'save' || s.result === 'post' || (s.result === 'goal' && s.streak >= 4)), end = this.T + (big ? .95 : s.result === 'goal' ? 1.25 : 1.1)
      if (s.result && this.t > end) { if (big) this.startReplay(); else { this.reset(); this.hooks.onReady?.() } }
    } else if (this.mode === 'replay' && s) {
      const near = ss(this.t, this.T - .22, this.T - .02) * (1 - ss(this.t, this.T + .22, this.T + .5)); this.simulate(dt * lerp(.55, .17, near), false); if (this.t > this.T + .62) this.endReplay(true)
    } else { this.goal.step(Math.min(dt, 1 / 60), this.clock); if (this.mode === 'jubel') this.jt += dt }
    this.stadium.flash.value = Math.max(this.mode === 'idle' ? .25 : .5, this.stadium.flash.value - dt * .4)
    this.poses(dt); this.camera(dt); this.ball.position.copy(this.pos); if (this.mode === 'jubel') this.ball.visible = false; this.goal.draw(this.clock)
    if (this.kick) { const P = this.tufts.geometry.attributes.position as THREE.BufferAttribute, k = this.mode === 'replay' ? .35 : 1; for (let i = 0; i < 30; i++) { this.tv[i * 3 + 1] -= 9.8 * dt * k; const y = P.getY(i) + this.tv[i * 3 + 1] * dt * k; if (y > .005) P.setXYZ(i, P.getX(i) + this.tv[i * 3] * dt * k, y, P.getZ(i) + this.tv[i * 3 + 2] * dt * k) } P.needsUpdate = true }
    if (this.t < 0) this.kick = 0
  }
  private startReplay() {
    const s = this.shot!; this.hooks.onReplay?.(true); this.mode = 'replay'; this.t = -.16; this.free = this.told = false; this.grounded = 0; this.kick = 0; this.pos.set(0, BR, 0); this.goal.reset(); this.cut = true; this.ball.visible = true; void s
  }
  private poses(dt: number) {
    const f = this.me, k = this.shot?.kind ?? 1
    f.bones[f.idx('head')].scale.setScalar(this.view === 'augen' && (this.mode === 'idle' || this.mode === 'run') ? .001 : 1)
    if (this.mode === 'jubel') {
      const c = this.clips[this.jclip], t = this.jclip === 'jubel' ? this.jt % c.dur : Math.min(this.jt, c.dur); c.sample(t, f.pose); const end = this.jclip !== 'jubel' ? ss(this.jt, c.dur - .25, c.dur + .2) : 0
      c.sample(0, this.tmp2); const x0 = this.tmp2.root.x, z0 = this.tmp2.root.z
      if (end > 0) { const j = this.clips.jubel, rx = f.pose.root.x, rz = f.pose.root.z; j.sample((this.jt - c.dur + .25) % j.dur, this.tmp); this.tmp.root.x = rx; this.tmp.root.z = rz; blendPose(f.pose, this.tmp, end) }
      f.pose.root.x -= x0; f.pose.root.z -= z0; f.group.rotation.y = this.face; f.group.position.set(0, .008, -1); f.apply()
    } else {
      // Wurzel so legen, dass der Treffpunkt genau am Ball ist
      const c = this.clips['kick' + k], b = c.ball, t = this.t + RUN; c.sample(t, f.pose); f.pose.root.x -= b[0]; f.pose.root.z -= b[1]
      if (this.t < -RUN + .3) { const i = this.clips.kick1; i.sample(0, this.tmp); this.tmp.root.x -= i.ball[0]; this.tmp.root.z -= i.ball[1]; this.breathe(this.tmp); this.idleBlend = this.mode === 'idle' ? 0 : ss(this.t, -RUN, -RUN + .28); copyPose(this.tmp2, f.pose); copyPose(f.pose, this.tmp); blendPose(f.pose, this.tmp2, this.idleBlend) }
      const over = this.t - (c.dur - RUN) + .35
      if (this.shot?.result && over > 0) { const g = this.shot.result === 'goal', j = this.clips.jubel; if (g) { j.sample((over + .25) % j.dur, this.tmp); this.tmp.root.x = f.pose.root.x; this.tmp.root.z = f.pose.root.z; blendPose(f.pose, this.tmp, ss(over, 0, .3)) } }
      f.group.rotation.y = Math.PI
      // Aus den Augen: Anlauf beginnt gerade hinter dem Ball, damit Ball und Tor zusammen im Bild sind
      const e = this.view === 'augen' && this.mode !== 'replay' ? 1 - ss(this.t, -RUN + .1, -.05) : 0; f.group.position.set(e * .72, .008, e * .62); f.apply()
    }
    poseKeeper(this.tw, this.mode === 'jubel' ? -9 : this.t, this.clock, this.mode === 'run' || this.mode === 'replay' ? this.dive : null, this.pos); this.tw.apply(); void dt
  }
  private breathe(p: Pose) { const q = new THREE.Quaternion(), b = Math.sin(this.clock * 2.1); p.q[this.me.idx('chest')].multiply(q.setFromAxisAngle(new V(1, 0, 0), b * .018)); for (const [n, s] of [['armL', 1], ['armR', -1]] as const) p.q[this.me.idx(n)].multiply(q.setFromAxisAngle(new V(0, 0, 1), b * .02 * s)); p.q[this.me.idx('head')].multiply(q.setFromAxisAngle(new V(1, 0, 0), -.08 + Math.sin(this.clock * .9) * .05)) }

  private camera(dt: number) {
    const c = this.cam, asp = c.aspect, b = this.pos, p = new V(), l = new V(); let fov = 2 * Math.atan(Math.tan(Math.atan(4.3 / 17.6)) / asp) * 57.3, k = 7
    if (this.mode === 'jubel') { const w = -.45 + this.jt * .16, R = 3.7 - Math.min(.7, this.jt * .2); const h = this.me.at('chest', p).applyAxisAngle(new V(0, 1, 0), this.face).clone(); l.set(h.x * .965, clamp(h.y, .9, 1.25), h.z * .965 - 1); p.set(l.x + Math.sin(w) * R, .95, l.z + Math.cos(w) * R); fov = clamp(2 * Math.atan(.95 / asp / R) * 57.3, 38, 62); k = 6 }
    else if (this.mode === 'replay') {
      const sg = Math.sign(this.to.x) || 1, r = this.shot!.result
      if (r === 'goal') { p.set(-sg * 2.9, this.to.y > 1.2 ? .45 : 1.5, GOAL.z - 1.75); const e = ss(this.t, this.T - .25, this.T + .05); l.set(lerp(0, this.to.x * .7, e), lerp(1, lerp(1.1, b.y, .6), e), lerp(-4, GOAL.z - .2, e)); fov = clamp(62 / Math.sqrt(asp / .55), 46, 74) }
      else { p.set(this.to.x * .55 + sg * 2.9, .75 + this.to.y * .2, GOAL.z + 3.9); l.set(r === 'save' ? lerp(this.to.x, this.dive?.x ?? 0, .35) * .9 : this.to.x * .97, clamp(this.to.y * .75, .6, 1.6), GOAL.z + .3); if (this.t < this.T - .12) l.lerp(b, .25); fov = clamp(50 / Math.sqrt(asp / .55), 38, 64) }
      k = 9
    } else if (this.view === 'augen') {
      const h = this.me.at('head', p).multiplyScalar(.965); p.set(this.me.group.position.x - h.x, h.y + .12, this.me.group.position.z - h.z - .16); const fl = ss(this.t, -.05, .25); fov = lerp(90, Math.min(76, fov * .96), fl)
// Blick so neigen, dass der ruhende Ball immer auf 72 % der Bildhöhe liegt, also über den Knöpfen
      const down = Math.atan2(p.y - BR, Math.max(p.z, .55)) - Math.atan(.44 * Math.tan(fov / 114.6)), zt = this.mode === 'run' ? lerp(-5.2, -.9, ss(this.t, -RUN + .15, -.2)) : -5.2, q = Math.hypot(p.x, p.z - zt)
      l.set(0, p.y - Math.tan(down) * q, zt); const g = new V(this.to.x * .25, .9, GOAL.z), dl = l.clone().sub(p).normalize(), dg = g.sub(p).normalize(); l.copy(p).addScaledVector(dl.lerp(dg, fl).normalize(), 8); k = this.t < 0 ? 26 : 8; if (this.t > .1) p.y = Math.max(p.y, 1.55)
    } else { const fl = this.mode === 'run' ? ss(this.t, -.1, .5) : 0, run = this.mode === 'run' ? ss(this.t, -RUN, 0) : 0; p.set(.1 + run * .45 - fl * .35 + Math.sin(this.clock * .4) * .05, 1.95 - run * .15 - fl * .1 + Math.sin(this.clock * .6) * .02, 6.6 - run * 1.3 - fl * 2.2); l.set(b.x * .12 * fl, lerp(1.5, 1.35, fl), GOAL.z); k = 5 }
    const a = this.cut ? 1 : 1 - Math.exp(-dt * k); this.at.lerp(p, a); this.look.lerp(l, a); this.cut = false
    c.position.copy(this.at); const sh = this.mode === 'run' && this.t > 0 && this.t < .25 ? (this.shot?.kind ?? 0) * .006 : 0; c.position.y += Math.sin(this.clock * 120) * sh; c.lookAt(this.look); if (Math.abs(c.fov - fov) > .05) { c.fov = a === 1 ? fov : lerp(c.fov, fov, a); c.updateProjectionMatrix() }
  }
  /** Für Tests: Zustand und einzelne Bilder */
  get state() { return { mode: this.mode, t: this.t, info: this.r.info.render } }
  pause() { cancelAnimationFrame(this.raf) }
  draw() { this.r.render(this.scene, this.cam) }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); this.arena.stop(); this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const x of ([] as THREE.Material[]).concat(m.material ?? [])) { for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose(); x.dispose() } }); this.scene.environment?.dispose(); this.r.dispose(); this.r.forceContextLoss() }
}
void glowTex
