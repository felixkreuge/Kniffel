// Flutlichtstadion: Rasen, Tor, Ränge, Fans, Dach, Banden, Fahnen
import * as THREE from 'three'
import { FONT } from './looks'

export const GOAL = { z: -11, w: 7.32, h: 2.44, r: .06, depth: 2.1 }
const tex = (w: number, h: number, f: (c: CanvasRenderingContext2D) => void, srgb = true) => {
  const e = document.createElement('canvas'); e.width = w; e.height = h; f(e.getContext('2d')!); const t = new THREE.CanvasTexture(e); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}
export const canvasTex = tex
function rng(s: number) { return () => (s = (s * 16807) % 2147483647) / 2147483647 }
export const glowTex = () => tex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.12, 'rgba(235,244,255,.75)'); g.addColorStop(.35, 'rgba(160,200,255,.2)'); g.addColorStop(1, 'rgba(120,170,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128) })

/** Rand eines abgerundeten Rechtecks um den Platz: s in Metern, off = Abstand nach außen */
const HX = 40, HZ = 60, R = 24, CZ = GOAL.z + 52.5
const STR = [2 * (HX - R), Math.PI * R / 2, 2 * (HZ - R), Math.PI * R / 2, 2 * (HX - R), Math.PI * R / 2, 2 * (HZ - R), Math.PI * R / 2]
export const PERIM = STR.reduce((a, b) => a + b)
function edge(s: number, off: number): [x: number, z: number, nx: number, nz: number] {
  s = ((s % PERIM) + PERIM) % PERIM; let i = 0; while (s > STR[i]) s -= STR[i++]
  const a = HX - R, b = HZ - R, q = Math.floor(i / 2)
  let x: number, z: number, nx: number, nz: number
  if (i % 2 === 0) { const t = s; [x, z, nx, nz] = [[-a + t, -HZ, 0, -1], [HX, -b + t, 1, 0], [a - t, HZ, 0, 1], [-HX, b - t, -1, 0]][q] as [number, number, number, number] } else {
    const w = (s / STR[i]) * Math.PI / 2 + [-Math.PI / 2, 0, Math.PI / 2, Math.PI][q], cx = [a, a, -a, -a][q], cz = [-b, b, b, -b][q]; nx = Math.cos(w); nz = Math.sin(w); x = cx + nx * R; z = cz + nz * R }
  return [x + nx * off, z + nz * off + CZ, nx, nz]
}
/** Mitte der Kurve hinter dem Tor */
const MID = STR[0] / 2
const TIERS = [{ off: .5, y: 1.1, rows: 22, d: .82, r: .46 }, { off: 20.5, y: 13.2, rows: 15, d: .8, r: .58 }]

function band(off0: number, y0: number, off1: number, y1: number, uPer: number, v = 1, flip = false) {
  const N = 160, p: number[] = [], u: number[] = [], ix: number[] = []
  for (let i = 0; i <= N; i++) { const s = i / N * PERIM, a = edge(s, off0), b = edge(s, off1); p.push(a[0], y0, a[1], b[0], y1, b[1]); u.push(s / uPer, 0, s / uPer, v); if (i < N) { const k = i * 2; flip ? ix.push(k, k + 1, k + 2, k + 2, k + 1, k + 3) : ix.push(k, k + 2, k + 1, k + 2, k + 3, k + 1) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); return g
}

export class Stadium {
  group = new THREE.Group()
  /** 0 = gespannt, 1 = außer sich */
  mood = { value: .15 }; time = { value: 0 }; flash = { value: 0 }
  private board: THREE.CanvasTexture; private boardText = ''; private flags: THREE.InstancedMesh; private sparks: THREE.Points; private smoke: THREE.Sprite[] = []; private boardC: CanvasRenderingContext2D
  constructor(fans: THREE.Texture, high: boolean) {
    const g = this.group, rnd = rng(11)
    fans.colorSpace = THREE.SRGBColorSpace; fans.anisotropy = 4
    // ── Rasen ──
    const grass = tex(512, 512, (c) => { c.fillStyle = '#356e2b'; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 26000; i++) { const x = rnd() * 512, y = rnd() * 512, l = 3 + rnd() * 7; c.strokeStyle = `hsla(${96 + rnd() * 24},${38 + rnd() * 20}%,${15 + rnd() * 22}%,.55)`; c.lineWidth = .8 + rnd(); c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - .5) * 4, y - l); c.stroke() } })
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.repeat.set(70, 90); grass.anisotropy = 16
    const pm = new THREE.MeshStandardMaterial({ map: grass, roughness: .92, envMapIntensity: .25 })
    pm.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;')
      // Mähstreifen, Flecken, Kreidelinien direkt im Shader: gestochen scharf ohne Riesentextur
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;
float ln(float d, float w){ float a = fwidth(d) + .004; return 1. - smoothstep(w - a, w + a, abs(d)); }
float box(vec2 p, vec2 c, vec2 h){ vec2 q = abs(p - c) - h; return max(q.x, q.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); vec4 h = fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
vec2 P = vec2(vW.x, vW.z + 11.); float inside = step(abs(P.x), 36.) * step(-3.2, P.y) * step(P.y, 108.);
float st = smoothstep(-.06, .06, sin(P.y * 3.14159 / 5.5)), sx = smoothstep(-.05, .05, sin(P.x * 3.14159 / 5.));
diffuseColor.rgb *= mix(.72, 1.02, st) * mix(.93, 1.05, sx) * (.82 + .36 * n2(P * .7)) * (.9 + .2 * n2(P * 5.));
float worn = smoothstep(.95, .1, length((P - vec2(0., 11.)) * vec2(1., .9))) * .55 + smoothstep(2.6, .4, length((P - vec2(0., .9)) * vec2(.8, 1.9))) * .5;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23, .17, .08) * (.7 + .6 * n2(P * 14.)), worn * (.35 + .65 * n2(P * 9.)));
float L = 0.; L = max(L, ln(P.y, .06) * step(abs(P.x), 34.)); L = max(L, ln(box(P, vec2(0., 8.25), vec2(20.16, 8.25)), .06)); L = max(L, ln(box(P, vec2(0., 2.75), vec2(9.16, 2.75)), .06));
L = max(L, ln(length(P - vec2(0., 11.)) - 9.15, .06) * step(16.5, P.y)); L = max(L, ln(P.y - 52.5, .06) * step(abs(P.x), 34.)); L = max(L, ln(length(P - vec2(0., 52.5)) - 9.15, .06)); L = max(L, ln(abs(P.x) - 34., .06) * step(0., P.y) * step(P.y, 105.)); L = max(L, 1. - smoothstep(.1, .125, length(P - vec2(0., 11.))));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .93, .92), L * (.72 + .28 * n2(P * 40.)) * .93);
vec3 tr = mix(vec3(.012, .06, .2), vec3(.018, .08, .25), n2(P * 3.)); diffuseColor.rgb = mix(tr, diffuseColor.rgb, inside);`)
    }
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(130, 160), pm); pitch.rotation.x = -Math.PI / 2; pitch.position.set(0, 0, CZ); pitch.receiveShadow = true; g.add(pitch)
    // echte Halme rund um den Punkt
    const blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute([-.0035, 0, 0, .0035, 0, 0, 0, 1, 0], 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
    const bm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .9, side: THREE.DoubleSide, envMapIntensity: .2 }); bm.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;') }
    const N = high ? 30000 : 14000, im = new THREE.InstancedMesh(blade, bm, N), m = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), col = new THREE.Color()
    for (let i = 0; i < N; i++) { const r = Math.sqrt(rnd()) * 4.6, a = rnd() * 7; const x = Math.cos(a) * r, z = .6 + Math.sin(a) * r; eu.set((rnd() - .5) * .9, rnd() * 7, (rnd() - .5) * .9); m.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(eu), new THREE.Vector3(1, Math.hypot(x, z) < .13 ? .004 : .014 + rnd() * .02, 1)); im.setMatrixAt(i, m); const st = Math.sin((z + 11) * Math.PI / 5.5) > 0 ? 1 : .72; col.setHSL(.28 + rnd() * .05, .46, (.13 + rnd() * .1) * st); im.setColorAt(i, col) }
    im.receiveShadow = true; im.frustumCulled = false; g.add(im)
    // ── Ränge ──
    const fog = (s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }) => s
    const seats = tex(256, 256, (c) => { c.fillStyle = '#0a1c38'; c.fillRect(0, 0, 256, 256); for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) { c.fillStyle = rnd() < .5 ? '#12417f' : '#0e356a'; c.fillRect(x * 16 + 2, y * 32 + 8, 12, 15); c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(x * 16, y * 32 + 25, 16, 7) } }); seats.wrapS = seats.wrapT = THREE.RepeatWrapping
    // Publikum rundum als Textur aus echten Fans, in der Kurve als einzelne Leute
    const im2 = fans.image as HTMLImageElement, W2 = 1024, row = 64
    const crowd = (ch: boolean) => tex(W2, 512, (c) => { c.fillStyle = '#071224'; c.fillRect(0, 0, W2, 512); const r2 = rng(5); for (let y = 0; y < 8; y++) for (let x = 0; x < 30; x++) { const k = Math.floor(r2() * 16) + (ch && r2() < .8 ? 16 : 0); c.globalAlpha = .9; c.drawImage(im2, (k % 8) * 128, Math.floor(k / 8) * 64 * 2, 128, 128, x * 34.13 - 20 + r2() * 6, y * row - 18 + r2() * 5, 76, 86) } })
    const cA = crowd(false), cB = crowd(true); cA.wrapS = cA.wrapT = cB.wrapS = cB.wrapT = THREE.RepeatWrapping
    const cm = new THREE.MeshBasicMaterial({ map: cA, color: '#56678c' })
    cm.onBeforeCompile = (s) => { fog(s); s.uniforms.mapB = { value: cB }; s.uniforms.uMood = this.mood; s.uniforms.uT = this.time
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D mapB; uniform float uMood, uT; float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }')
        .replace('#include <map_fragment>', 'vec2 cell = floor(vMapUv * vec2(30., 8.)); float ph = hh(cell); vec2 uv2 = vMapUv + vec2(0., sin(uT * (5. + ph * 3.) + ph * 6.3) * .008 * (.3 + uMood)); vec4 ca = mix(texture2D(map, uv2), texture2D(mapB, uv2), step(ph, uMood)); diffuseColor.rgb *= ca.rgb * (.75 + .25 * ph);') }
    const geos: [THREE.BufferGeometry, THREE.Material][] = []
    for (const t of TIERS) geos.push([band(t.off, t.y, t.off + t.rows * t.d, t.y + t.rows * t.r, 16, t.rows / 8), cm])
    const wall = new THREE.MeshStandardMaterial({ color: '#16233c', roughness: .9 }), conc = new THREE.MeshStandardMaterial({ color: '#2a3750', roughness: .95, side: THREE.DoubleSide })
    geos.push([band(.3, 0, .3, 1.1, 10), wall], [band(.3, 1.1, .5, 1.1, 10), conc], [band(18.5, 11.2, 20.5, 11.2, 10), conc], [band(20.5, 11.2, 20.5, 13.2, 10), conc], [band(32.5, 21.9, 33, 29, 10), wall])
    // Dach: helle Membran, von innen beleuchtet
    const mem = tex(256, 256, (c) => { const gr = c.createLinearGradient(0, 256, 0, 0); gr.addColorStop(0, '#dfeaff'); gr.addColorStop(.25, '#7f9cc9'); gr.addColorStop(1, '#22365c'); c.fillStyle = gr; c.fillRect(0, 0, 256, 256); c.fillStyle = 'rgba(8,18,38,.75)'; c.fillRect(0, 0, 7, 256); c.fillRect(128, 0, 3, 256); for (let i = 1; i < 6; i++) c.fillRect(0, i * 44, 256, 2) }); mem.wrapS = THREE.RepeatWrapping
    geos.push([band(17, 20.9, 36, 27.5, 9, 1, true), new THREE.MeshBasicMaterial({ map: mem, side: THREE.DoubleSide, color: '#7088b4' })], [band(16.8, 20, 17, 21, 9), new THREE.MeshBasicMaterial({ color: '#dbe8ff', side: THREE.DoubleSide })])
    for (const [ge, ma] of geos) g.add(new THREE.Mesh(ge, ma))
    void seats
    // Lichtband unterm Dach
    const LN = 150, lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, .75, .2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.4, 6), fog: false }), LN), lp = new Float32Array(LN * 3)
    for (let i = 0; i < LN; i++) { const [x, z, nx, nz] = edge(i / LN * PERIM, 16.5); m.compose(new THREE.Vector3(x, 20.1, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-nx, -nz)), new THREE.Vector3(1, 1, 1)); lamp.setMatrixAt(i, m); lp.set([x - nx * .3, 20.1, z - nz * .3], i * 3) }
    lamp.frustumCulled = false; g.add(lamp)
    const gt = glowTex(), lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3))
    const lamps = new THREE.Points(lg, new THREE.PointsMaterial({ map: gt, size: 9.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: '#cfe0ff', opacity: .9, fog: false })); lamps.frustumCulled = false; g.add(lamps)
    // ── Kurve hinterm Tor: einzelne Fans ──
    const spots: number[] = []
    for (const [ti, t] of TIERS.entries()) for (let r = 0; r < t.rows; r++) { const half = 46 + r * .6; for (let s = -half; s < half; s += .58 + (ti ? .06 : 0)) { if (Math.abs(((s + 300) % 15) - 7.5) < .55 || rnd() < .03) continue; const [x, z] = edge(MID + s + rnd() * .2, t.off + (r + .5) * t.d); spots.push(x, t.y + (r + .5) * t.r + .02, z) } }
    const n = spots.length / 3, fg = new THREE.InstancedBufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute([-.71, 0, 0, .71, 0, 0, .71, 1.42, 0, -.71, 1.42, 0], 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); fg.setIndex([0, 1, 2, 0, 2, 3])
    fg.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 3)); const sd = new Float32Array(n); for (let i = 0; i < n; i++) sd[i] = rnd(); fg.setAttribute('seed', new THREE.InstancedBufferAttribute(sd, 1)); fg.instanceCount = n
    const fm = new THREE.ShaderMaterial({ uniforms: { map: { value: fans }, uMood: this.mood, uT: this.time }, alphaToCoverage: true,
      vertexShader: `attribute vec3 spot; attribute float seed; varying vec2 vU; varying float vL, vF; uniform float uMood, uT;
void main(){ float s2 = fract(seed * 91.7), up = step(s2, uMood * 1.15 - .05 + .12 * sin(uT * .7 + spot.x * .2)); float k = floor(seed * 15.999);
 vU = (vec2(mod(k, 8.), 3. - floor(k / 8.) - 2. * up) + uv * vec2(.985, .985) + .0075) / vec2(8., 4.);
 float hop = abs(sin(uT * (5.2 + s2 * 1.4) + seed * 40.)) * .26 * uMood * up + sin(uT * 2. + seed * 60.) * .012;
 vec3 p = spot; vec2 d = normalize(cameraPosition.xz - spot.xz); p.xz += vec2(d.y, -d.x) * (position.x + sin(uT * 1.7 + seed * 50.) * .03) * (fract(seed * 7.) > .5 ? 1. : -1.); p.y += position.y * (.94 + s2 * .12) + hop;
 vec4 mv = viewMatrix * vec4(p, 1.); vL = (.3 + .3 * fract(seed * 33.)) * mix(1.15, .55, smoothstep(2., 20., spot.y)); vF = smoothstep(20., 70., -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vU; varying float vL, vF; void main(){ vec4 c = texture2D(map, vU); if (c.a < .35) discard; c.rgb = c.rgb * vL * vec3(.86, .93, 1.08); c.rgb = mix(c.rgb, vec3(.03, .055, .12), .1 + .25 * vF); gl_FragColor = vec4(c.rgb, c.a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`, side: THREE.DoubleSide })
    const fansM = new THREE.Mesh(fg, fm); fansM.frustumCulled = false; g.add(fansM)
    // Fahnen
    const ft = tex(1024, 256, (c) => { const d: ((x: number) => void)[] = [(x) => { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#f4f7fb' : '#0b57b0'; c.fillRect(x, i * 42.7, 256, 43) } }, (x) => { c.fillStyle = '#0b57b0'; c.fillRect(x, 0, 256, 256); c.fillStyle = '#fff'; c.font = FONT(62); c.textAlign = 'center'; c.fillText('BERLIN', x + 128, 150) }, (x) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#f4f7fb' : '#0b57b0'; c.fillRect(x + i * 64, j * 64, 64, 64) } }, (x) => { c.fillStyle = '#f4f7fb'; c.fillRect(x, 0, 256, 256); c.fillStyle = '#0b57b0'; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 90, 0); c.lineTo(x + 256, 190); c.lineTo(x + 256, 256); c.lineTo(x + 180, 256); c.lineTo(x, 60); c.fill() }]; d.forEach((f, i) => f(i * 256)) })
    const fl = new THREE.PlaneGeometry(2.6, 1.7, 12, 5); fl.translate(1.3, 2.4, 0); const FN = 22
    const flm = new THREE.MeshBasicMaterial({ map: ft, side: THREE.DoubleSide, color: '#66779c' }); flm.onBeforeCompile = (s) => { s.uniforms.uT = this.time; s.uniforms.uMood = this.mood; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT, uMood; varying float vS;').replace('#include <uv_vertex>', '#include <uv_vertex>\nfloat id = float(gl_InstanceID); vMapUv = vec2((uv.x + mod(id, 4.)) / 4., uv.y);').replace('#include <begin_vertex>', 'vec3 transformed = position; float w = uv.x; float t = uT * (4. + mod(id, 3.)) + id * 2.; transformed.z += sin(w * 5. - t) * .28 * w; transformed.y += cos(w * 3. - t * .8) * .16 * w; float sw = sin(uT * (1.3 + uMood * 1.6) + id * 1.7) * .55; transformed.xy = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * transformed.xy; vS = cos(w * 5. - t) * w;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vS;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= .85 + .3 * vS;') }
    this.flags = new THREE.InstancedMesh(fl, flm, FN); for (let i = 0; i < FN; i++) { const t = TIERS[i % 5 === 4 ? 1 : 0], r = 2 + Math.floor(rnd() * 16), [x, z] = edge(MID + (i / FN - .5) * 62 + rnd() * 2, t.off + r * t.d); m.compose(new THREE.Vector3(x, t.y + r * t.r + .2, z + .3), q.identity(), new THREE.Vector3(1, 1, 1).multiplyScalar(.8 + rnd() * .6)); this.flags.setMatrixAt(i, m) } this.flags.frustumCulled = false; g.add(this.flags)
    // Zaunfahnen
    const bt = tex(2048, 128, (c) => { const T = ['FLUTLICHT', 'OSTKURVE', 'KNIFFEL BERLIN', 'BLAU-WEISS', 'SPREEATHEN', 'KUMPELRUNDE']; T.forEach((s, i) => { const x = i * 341; c.fillStyle = i % 2 ? '#f4f7fb' : '#0b57b0'; c.fillRect(x, 0, 335, 128); c.strokeStyle = i % 2 ? '#0b57b0' : '#f4f7fb'; c.lineWidth = 5; c.strokeRect(x + 8, 9, 319, 110); c.fillStyle = i % 2 ? '#0b57b0' : '#f4f7fb'; c.font = FONT(s.length > 11 ? 38 : 50); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x + 167, 67) }) }); bt.wrapS = THREE.RepeatWrapping
    for (const [o, y, h, per] of [[.24, .12, .95, 30], [18.4, 11.1, 1.3, 40]] as const) g.add(new THREE.Mesh(band(o, y, o, y + h, per), new THREE.MeshBasicMaterial({ map: bt, color: '#56678c' })))
    // LED-Bande
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64; this.boardC = cv.getContext('2d')!; this.board = new THREE.CanvasTexture(cv); this.board.colorSpace = THREE.SRGBColorSpace; this.board.wrapS = THREE.RepeatWrapping; this.board.repeat.set(1.6, 1); this.say('KNIFFEL BERLIN  ★  FLUTLICHTSPIEL  ★  ')
    const led = new THREE.Mesh(new THREE.PlaneGeometry(26, 1), new THREE.MeshBasicMaterial({ map: this.board, color: new THREE.Color(1.5, 1.5, 1.6) })); led.position.set(0, .5, GOAL.z - 5); g.add(led)
    const back = new THREE.Mesh(new THREE.BoxGeometry(26, 1.02, .12), wall); back.position.set(0, .5, GOAL.z - 5.08); g.add(back)
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(26, 2.2), new THREE.MeshBasicMaterial({ color: '#2f7fe0', transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false, alphaMap: tex(8, 64, (c) => { const q2 = c.createLinearGradient(0, 0, 0, 64); q2.addColorStop(0, '#fff'); q2.addColorStop(1, '#000'); c.fillStyle = q2; c.fillRect(0, 0, 8, 64) }, false) })); refl.rotation.x = -Math.PI / 2; refl.position.set(0, .01, GOAL.z - 3.9); g.add(refl)
    // Blitzlichter
    const SN = 260, sp = new Float32Array(SN * 3), ss = new Float32Array(SN); for (let i = 0; i < SN; i++) { const t = TIERS[i % 2], r = rnd() * t.rows, [x, z] = edge(MID + (rnd() - .5) * 130, t.off + r * t.d - .4); sp.set([x, t.y + r * t.r + 1.2, z], i * 3); ss[i] = rnd() } const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(ss, 1))
    this.sparks = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { map: { value: gt }, uT: this.time, uF: this.flash }, vertexShader: 'attribute float seed; uniform float uT, uF; varying float a; void main(){ float k = floor(uT * 9.) + floor(seed * 97.); a = step(1. - uF * .09, fract(sin(k * 12.9 + seed * 78.2) * 43758.5)) * (1. - fract(uT * 9.)); vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = a > 0. ? 900. / -mv.z : 0.; gl_Position = projectionMatrix * mv; }', fragmentShader: 'uniform sampler2D map; varying float a; void main(){ gl_FragColor = vec4(1., 1., 1., texture2D(map, gl_PointCoord).a * a); }' })); this.sparks.frustumCulled = false; g.add(this.sparks)
    // Rauch in Blau und Weiß
    for (let i = 0; i < 7; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: i % 2 ? '#cfe0ff' : '#2f78d8', transparent: true, opacity: .13, depthWrite: false, fog: false })); const [x, z] = edge(MID + (i - 3) * 9 + rnd() * 4, 9 + rnd() * 6); s.position.set(x, 8 + rnd() * 5, z + 3); s.scale.setScalar(13 + rnd() * 9); s.userData = { y: s.position.y, p: rnd() * 6 }; this.smoke.push(s); g.add(s) }
    g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix() }); this.smoke.forEach((s) => { s.matrixAutoUpdate = true })
  }
  say(t: string, hot = false) {
    if (t === this.boardText) return; this.boardText = t; const c = this.boardC; c.fillStyle = hot ? '#ffffff' : '#04112a'; c.fillRect(0, 0, 1024, 64); c.fillStyle = hot ? '#0b57b0' : '#e9f2ff'; c.font = FONT(44); c.textBaseline = 'middle'; c.textAlign = 'left'
    const w = c.measureText(t).width, k = Math.max(1, Math.floor(1024 / w)), sc = 1024 / (w * k); c.save(); c.scale(sc, 1); for (let i = 0; i < k; i++) c.fillText(t, i * w, 35); c.restore(); c.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < 64; y += 4) c.fillRect(0, y, 1024, 1); this.board.needsUpdate = true
  }
  update(dt: number) { this.time.value += dt; this.board.offset.x = (this.board.offset.x + dt * .07) % 1; for (const s of this.smoke) { s.position.y = s.userData.y + Math.sin(this.time.value * .3 + s.userData.p) * 1.5; s.material.rotation += dt * .05 } }
}

/** Tornetz: Flächen, die wie Tuch schwingen; der Ball beult sie aus */
class Sheet {
  mesh: THREE.Mesh; d: Float32Array; v: Float32Array; rest: Float32Array; nx: number; ny: number
  constructor(private o: THREE.Vector3, private u: THREE.Vector3, private w: THREE.Vector3, public n: THREE.Vector3, tx: THREE.Texture, private sag: number, nx: number, ny: number) {
    this.nx = nx; this.ny = ny; const N = (nx + 1) * (ny + 1); this.d = new Float32Array(N); this.v = new Float32Array(N); this.rest = new Float32Array(N)
    const g = new THREE.BufferGeometry(), p = new Float32Array(N * 3), uv = new Float32Array(N * 2), ix: number[] = []
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = j * (nx + 1) + i; uv[k * 2] = i / nx * u.length() / .96; uv[k * 2 + 1] = j / ny * w.length() / .96; this.rest[k] = Math.sin(i / nx * Math.PI) ** .5 * Math.sin(j / ny * Math.PI) ** .7 * this.sag; this.d[k] = this.rest[k]; if (i < nx && j < ny) ix.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1) }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix)
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tx, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: '#dfe8f5' })); this.mesh.frustumCulled = false; this.write()
  }
  reset() { this.d.set(this.rest); this.v.fill(0) }
  step(dt: number, t: number) {
    const { nx, ny, d, v, rest } = this
    for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = j * (nx + 1) + i, lap = d[k - 1] + d[k + 1] + d[k - nx - 1] + d[k + nx + 1] - 4 * d[k] - (rest[k - 1] + rest[k + 1] + rest[k - nx - 1] + rest[k + nx + 1] - 4 * rest[k]); v[k] += (lap * 900 - (d[k] - rest[k]) * 26 - v[k] * 3.4 + Math.sin(t * 1.3 + i * .5) * .12) * dt }
    for (let k = 0; k < d.length; k++) d[k] += v[k] * dt
  }
  /** Ball drückt ins Netz → Eindringtiefe (0 = berührt nicht) */
  push(b: THREE.Vector3, r: number): number {
    const L = tA.copy(b).sub(this.o), a = L.dot(this.u) / this.u.lengthSq(), c = L.dot(this.w) / this.w.lengthSq(), h = L.dot(this.n) + r; if (a < .005 || a > .995 || c < .005 || c > .995 || h < -.5) return 0
    const { nx, ny, d, v } = this, lu = this.u.length() / nx, lw = this.w.length() / ny; let pen = 0
    const ci = Math.round(a * nx), cj = Math.round(c * ny), here = this.rest[Math.min(ny - 1, Math.max(1, cj)) * (nx + 1) + Math.min(nx - 1, Math.max(1, ci))]; if (h < here) return 0; pen = h - here
    for (let j = Math.max(1, cj - 3); j <= Math.min(ny - 1, cj + 3); j++) for (let i = Math.max(1, ci - 3); i <= Math.min(nx - 1, ci + 3); i++) { const q = Math.hypot((i / nx - a) * this.u.length() / lu, (j / ny - c) * this.w.length() / lw), want = here + pen * Math.exp(-(q * q) / 3.2), k = j * (nx + 1) + i; if (d[k] < want) { v[k] = Math.max(v[k], Math.min(9, (want - d[k]) * 60)); d[k] = want } }
    return pen
  }
  write() {
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, { nx, ny, o, u, w, n, d } = this
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = j * (nx + 1) + i, a = i / nx, b = j / ny, e = d[k]; p.setXYZ(k, o.x + u.x * a + w.x * b + n.x * e, o.y + u.y * a + w.y * b + n.y * e, o.z + u.z * a + w.z * b + n.z * e) }
    p.needsUpdate = true
  }
}
const tA = new THREE.Vector3()
export class Goal {
  group = new THREE.Group(); sheets: Sheet[]; private frame = new THREE.Group(); shake = 0
  constructor() {
    const { w, h, r, depth, z } = GOAL, W = w / 2 + r, H = h + r, V = THREE.Vector3
    const pm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .32, envMapIntensity: .9 })
    const bar = (a: THREE.Vector3, b: THREE.Vector3, rr: number, m: THREE.Material = pm) => { const L = a.distanceTo(b), q = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, L, 18), m); q.position.copy(a).add(b).multiplyScalar(.5); q.quaternion.setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize()); q.castShadow = true; this.frame.add(q) }
    for (const s of [-1, 1]) { bar(new V(s * W, 0, z), new V(s * W, H, z), r); const e = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), pm); e.position.set(s * W, H, z); this.frame.add(e); const dk = new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: .6 }); bar(new V(s * (W + .35), 0, z - depth - .9), new V(s * (W + .35), H + .25, z - depth - .9), .045, dk); bar(new V(s * W, .03, z), new V(s * W, .03, z - depth), .025); const cable = new THREE.LineBasicMaterial({ color: '#9fb0c8', transparent: true, opacity: .5 }); this.frame.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V(s * W, H - .05, z - depth), new V(s * (W + .35), H + .25, z - depth - .9)]), cable)) }
    bar(new V(-W, H, z), new V(W, H, z), r); bar(new V(-W, .03, z - depth), new V(W, .03, z - depth), .025)
    // Sechseck-Maschen, blau-weiß
    const nt = canvasTex(256, 256, (c) => { c.clearRect(0, 0, 256, 256); c.lineWidth = 3.8; c.lineCap = 'round'; const n = 8, s = 32; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { c.strokeStyle = (i + j) % 8 < 4 ? 'rgba(255,255,255,.95)' : 'rgba(215,230,255,.95)'; const x = i * s, y = j * s; c.beginPath(); c.moveTo(x, y + 8); c.lineTo(x + 16, y); c.lineTo(x + 32, y + 8); c.moveTo(x + 16, y); c.lineTo(x + 16, y); c.moveTo(x, y + 8); c.lineTo(x, y + 20); c.lineTo(x + 16, y + 32); c.moveTo(x + 32, y + 8); c.lineTo(x + 32, y + 20); c.lineTo(x + 16, y + 32); c.stroke() } }); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.anisotropy = 16
    const B = z - depth
    this.sheets = [
      new Sheet(new V(-W, 0, B), new V(2 * W, 0, 0), new V(0, H, 0), new V(0, 0, -1), nt, .16, 34, 12),
      new Sheet(new V(-W, H, B), new V(2 * W, 0, 0), new V(0, 0, depth), new V(0, 1, 0), nt, -.1, 34, 8),
      new Sheet(new V(-W, 0, z), new V(0, 0, -depth), new V(0, H, 0), new V(-1, 0, 0), nt, .08, 10, 12),
      new Sheet(new V(W, 0, z), new V(0, 0, -depth), new V(0, H, 0), new V(1, 0, 0), nt, .08, 10, 12)]
    this.group.add(this.frame, ...this.sheets.map((s) => s.mesh))
  }
  reset() { this.sheets.forEach((s) => s.reset()); this.shake = 0 }
  step(dt: number, t: number) { this.sheets.forEach((s) => s.step(dt, t)); this.shake *= Math.exp(-dt * 7) }
  draw(t: number) { this.sheets.forEach((s) => s.write()); this.frame.position.set(Math.sin(t * 90) * .012 * this.shake, 0, Math.sin(t * 70) * .02 * this.shake) }
}
