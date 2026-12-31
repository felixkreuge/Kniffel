import { ReactNode, useId } from 'react'

// Becher als SVG: oben breit, unten schmal, Öffnung als Ellipse
const BODY = 'M14 22 L86 22 L76 112 Q50 120 24 112 Z'

/** Motive, die auf die Becherform zugeschnitten werden */
const lin = (id: string, stops: string[], v = false) => <linearGradient id={id} x1="0" x2={v ? 0 : 1} y2={v ? 1 : 0}>{stops.map((c, i) => <stop key={i} offset={i / (stops.length - 1)} stopColor={c} />)}</linearGradient>
const all = (fill: string) => <rect y="20" width="100" height="100" fill={fill} />
export const SCENES: Record<string, (u: string) => ReactNode> = {
  soelden: (u) => <><defs>{lin(u, ['#2f8be0', '#bfe3ff'], true)}</defs>{all(`url(#${u})`)}
    <circle cx="72" cy="42" r="6" fill="#ffe08a" />
    <path d="M6 112 34 56l14 22 14-30 34 64z" fill="#3f74ab" /><path d="m34 56-9 18 7-3 5 6 6-6zM62 48 51 71l8-4 5 7 6-6 5 4z" fill="#fff" />
    <path d="M10 98q22-14 42-4t40-6v34H10z" fill="#f4faff" />
    <path d="M14 46 88 66" stroke="#10213d" strokeWidth="1.2" /><path d="M36 52v5" stroke="#10213d" strokeWidth="1.2" /><rect x="27" y="57" width="18" height="13" rx="3" fill="#d81f2a" /><path d="M30 60h5v5h-5zM37 60h5v5h-5z" fill="#dff0ff" />
    <text x="50" y="111" textAnchor="middle" fontSize="11" fontWeight="900" fill="#c4141f" fontFamily="Outfit">SÖLDEN</text></>,
  huette: (u) => <><defs>{lin(u, ['#4a2a10', '#b57a42', '#4a2a10'])}</defs>{all(`url(#${u})`)}
    {[38, 54, 70, 86, 102].map((y) => <path key={y} d={`M10 ${y}q40 7 80 0`} stroke="#2b160a" strokeWidth="2.5" fill="none" />)}
    <rect x="39" y="58" width="22" height="24" rx="2" fill="#ffd36a" stroke="#2b160a" strokeWidth="3" /><path d="M50 58v24M39 70h22" stroke="#2b160a" strokeWidth="2" />
    <path d="M8 24h84v6q-6 8-12 1-6 9-13 0-7 8-14 0-6 9-13 0-7 7-13 0-7 7-19 0z" fill="#fff" /></>,
  karo: (u) => <><defs><pattern id={u} width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#fff" /><path d="M0 0h8v16H0z" fill="#d81f2a" opacity=".6" /><path d="M0 0h16v8H0z" fill="#d81f2a" opacity=".6" /></pattern></defs>{all(`url(#${u})`)}
    <path d="M50 88c-16-11-17-24-8-26 4-1 7 2 8 5 1-3 4-6 8-5 9 2 8 15-8 26z" fill="#fff" stroke="#8a0f1a" strokeWidth="2" /></>,
  mass: (u) => <><defs>{lin(u, ['#c97a08', '#ffc53d', '#ffdc7a', '#c97a08'])}</defs>{all(`url(#${u})`)}
    {[[34, 60], [46, 80], [60, 66], [68, 90], [40, 98], [54, 50]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2" fill="#fff" opacity=".6" />)}
    <path d="M10 20h80v14q-3 10-10 3-3 14-11 2-6 9-13 0-5 8-12 0-6 16-13 0-8 6-21-4z" fill="#fff9ea" /></>,
  melone: () => <>{all('#ff5a6e')}{[[32, 48], [48, 58], [64, 48], [38, 72], [58, 76], [72, 66], [28, 64]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="1.8" ry="3.2" fill="#1c1c22" />)}
    <path d="M10 90q40 9 80 0v6q-40 9-80 0z" fill="#f4ffe6" /><path d="M10 96q40 9 80 0v30H10z" fill="#1f9a4a" /></>,
  flamingo: (u) => <><defs>{lin(u, ['#ffc2dc', '#f0468a'], true)}</defs>{all(`url(#${u})`)}
    <path d="M56 104V84M50 104V84" stroke="#fff" strokeWidth="2" /><ellipse cx="53" cy="76" rx="15" ry="9" fill="#fff" /><path d="M42 74C30 62 50 58 42 48c-3-4-9-2-8 3" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" /><path d="m31 50-1 7 5-4z" fill="#2b160a" /></>,
  karibik: (u) => <><defs>{lin(u, ['#ffd36a', '#ff8f6b'], true)}</defs>{all(`url(#${u})`)}<circle cx="64" cy="54" r="11" fill="#fff3c4" />
    <path d="M8 74h84v50H8z" fill="#17b8b8" /><path d="M10 80q10 5 20 0t20 0 20 0 20 0M10 92q10 5 20 0t20 0 20 0 20 0" stroke="#c9fff6" strokeWidth="2" fill="none" />
    <path d="M34 104q-4-28 4-50" stroke="#6b3e17" strokeWidth="4" fill="none" /><path d="M38 54q-14-8-20 4 10-4 20-4zm0 0q2-14 16-10-10 2-16 10zm0 0q14-4 18 9-8-8-18-9zm0 0q-14 0-14 14 6-10 14-14z" fill="#0f7a45" /></>,
  zebra: () => <>{all('#fff')}<path d="M10 34q20 10 44 0-20 16-44 8zM90 44Q66 50 52 42q14 18 38 10zM10 58q24 10 40 2-14 18-40 6zM90 68q-24 6-36-2 8 18 36 10zM10 82q26 8 42 0-16 18-42 8zM90 92q-22 6-34 0 8 14 34 8zM20 106q18 5 32 0-12 14-30 8z" fill="#14141a" /></>,
  camo: () => <>{all('#5b6b3a')}<path d="M12 34q14-8 22 2t-8 16q-16 2-14-18zM58 40q18-6 26 6t-16 14q-18-2-10-20zM30 76q18-10 24 4t-14 16q-16-4-10-20zM66 90q12-8 18 2t-12 14q-12-4-6-16z" fill="#2f3d1e" /><path d="M36 54q12-4 16 4t-10 8q-10-2-6-12zM60 70q12-4 14 6t-12 6q-8-4-2-12zM18 94q10-6 14 4t-10 8q-8-4-4-12zM42 24q14-2 12 6t-14 4z" fill="#a89a62" /></>,
  pirat: () => <>{all('#14141a')}<path d="M10 100q40 8 80 0v6q-40 8-80 0z" fill="#c2203f" /><path d="m30 58 40 32M70 58 30 90" stroke="#f4f0e4" strokeWidth="5" strokeLinecap="round" />
    <path fillRule="evenodd" d="M50 46c-11 0-17 7-17 16 0 6 3 10 7 12v7c0 2 1 3 3 3h14c2 0 3-1 3-3v-7c4-2 7-6 7-12 0-9-6-16-17-16zm-7 13a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm14 0a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm-7 11 3 5h-6z" fill="#f4f0e4" stroke="#14141a" strokeWidth="1" /></>,
  regenbogen: () => <>{['#ff4d6d', '#ff9350', '#ffd23d', '#34c26a', '#2b8cff', '#8a55ee'].map((c, i) => <path key={c} d={`M0 ${22 + i * 16}q50 12 100 0v17q-50 12-100 0z`} fill={c} />)}</>,
  lava: (u) => <><defs>{lin(u, ['#ffb02e', '#ff3d12'], true)}</defs>{all('#1c0906')}<path d="m38 24 6 18-12 14 14 14-8 18 12 12-4 20M62 24l-6 14 14 16-10 16 14 14-8 28M44 42l12-4M46 70l14 0M50 100l16-12M32 56l-14 6M70 54l14-4M74 84l10 4" stroke={`url(#${u})`} strokeWidth="3.5" fill="none" strokeLinejoin="round" strokeLinecap="round" /></>,
  disco: () => <>{all('#3a4252')}{Array.from({ length: 63 }, (_, i) => { const x = i % 9; const y = Math.floor(i / 9); return <rect key={i} x={9 + x * 9.3} y={30 + y * 12.5} width="8" height="11" fill={['#dfe9f7', '#8fa3bf', '#ff8fd0', '#b9c8de', '#7fe0ff', '#66758c', '#ffe08a'][(x * 5 + y * 3) % 7]} /> })}</>,
  nordlicht: (u) => <><defs>{lin(u, ['#19e0a000', '#19e0a0', '#8a55ee00'], true)}</defs>{all('#081433')}<path d="M8 40q20-14 34 4t26-4 24 0v44q-12-6-24 2t-28-2-32 4z" fill={`url(#${u})`} /><path d="M8 118 30 86l12 14 18-24 34 44z" fill="#040a1c" />{[[24, 34], [70, 32], [50, 28], [82, 50]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1" fill="#fff" />)}</>,
}

function Fill({ id, uid }: { id: string; uid: string }) {
  if (SCENES[id]) return <><defs><clipPath id={`k${uid}`}><path d={BODY} /></clipPath></defs><g clipPath={`url(#k${uid})`}>{SCENES[id](`s${uid}`)}</g></>
  switch (id) {
    case 'hertha':
      return (
        <>
          <defs>
            <pattern id={`st${uid}`} width="16" height="10" patternUnits="userSpaceOnUse">
              <rect width="8" height="10" fill="#005ca9" />
              <rect x="8" width="8" height="10" fill="#ffffff" />
            </pattern>
          </defs>
          <path d={BODY} fill={`url(#st${uid})`} />
          <path d="M18 54 L82 54 L80 70 L20 70 Z" fill="#002d5a" />
          <text x="50" y="66" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff" fontFamily="Outfit">BERLIN</text>
        </>
      )
    case 'leder':
      return (
        <>
          <defs>
            <linearGradient id={`l${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#3b200f" /><stop offset=".45" stopColor="#8a5530" /><stop offset="1" stopColor="#2b160a" />
            </linearGradient>
          </defs>
          <path d={BODY} fill={`url(#l${uid})`} />
          <path d="M17 34 L83 34" stroke="#d9a066" strokeWidth="1.5" strokeDasharray="3 3" />
          <path d="M23 104 L77 104" stroke="#d9a066" strokeWidth="1.5" strokeDasharray="3 3" />
        </>
      )
    case 'neon':
      return (
        <>
          <path d={BODY} fill="#0b0b1a" />
          <path d={BODY} fill="none" stroke="#3fd0ff" strokeWidth="2.5" style={{ filter: 'drop-shadow(0 0 4px #3fd0ff)' }} />
          <path d="M20 60 L80 60" stroke="#ff3fd0" strokeWidth="2.5" style={{ filter: 'drop-shadow(0 0 4px #ff3fd0)' }} />
          <path d="M22 80 L78 80" stroke="#3fd0ff" strokeWidth="1.5" opacity=".7" />
        </>
      )
    case 'gold':
      return (
        <>
          <defs>
            <linearGradient id={`g${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#8a6200" /><stop offset=".35" stopColor="#ffe28a" /><stop offset=".6" stopColor="#ffc83d" /><stop offset="1" stopColor="#7a5200" />
            </linearGradient>
          </defs>
          <path d={BODY} fill={`url(#g${uid})`} />
          <text x="50" y="75" textAnchor="middle" fontSize="26" fill="#7a5200" opacity=".55">★</text>
        </>
      )
    case 'carbon':
      return (
        <>
          <defs>
            <pattern id={`c${uid}`} width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="#16191f" />
              <rect width="3" height="3" fill="#2a2f38" />
              <rect x="3" y="3" width="3" height="3" fill="#2a2f38" />
            </pattern>
          </defs>
          <path d={BODY} fill={`url(#c${uid})`} />
          <path d="M80 30 L72 110" stroke="#ff4d6d" strokeWidth="3" />
        </>
      )
    case 'holz':
      return (
        <>
          <defs>
            <linearGradient id={`h${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#6b3e17" /><stop offset=".5" stopColor="#c58a4a" /><stop offset="1" stopColor="#5a3211" />
            </linearGradient>
          </defs>
          <path d={BODY} fill={`url(#h${uid})`} />
          {[40, 58, 76, 94].map((y) => (
            <path key={y} d={`M${18 + y * 0.06} ${y} Q50 ${y + 5} ${82 - y * 0.06} ${y}`} stroke="#4a2a0c" strokeWidth="1" fill="none" opacity=".6" />
          ))}
        </>
      )
    case 'galaxy':
      return (
        <>
          <defs>
            <radialGradient id={`gx${uid}`} cx=".4" cy=".4" r=".8">
              <stop offset="0" stopColor="#8b5cf6" /><stop offset=".5" stopColor="#3b1a8f" /><stop offset="1" stopColor="#0b0424" />
            </radialGradient>
          </defs>
          <path d={BODY} fill={`url(#gx${uid})`} />
          {[[30, 40], [62, 50], [44, 76], [70, 90], [36, 98], [55, 34]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 2 ? 1.2 : 0.8} fill="#fff" />
          ))}
        </>
      )
    case 'eis':
      return (
        <>
          <defs>
            <linearGradient id={`e${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#bfe9ff" stopOpacity=".55" /><stop offset=".5" stopColor="#ffffff" stopOpacity=".8" /><stop offset="1" stopColor="#5bb6e8" stopOpacity=".55" />
            </linearGradient>
          </defs>
          <path d={BODY} fill={`url(#e${uid})`} stroke="#fff" strokeOpacity=".6" />
        </>
      )
    case 'diamant':
      return (
        <>
          <defs>
            <linearGradient id={`d${uid}`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#e8fbff" /><stop offset=".3" stopColor="#7fd8ff" /><stop offset=".55" stopColor="#ffffff" />
              <stop offset=".8" stopColor="#c77dff" /><stop offset="1" stopColor="#4cc9f0" />
            </linearGradient>
          </defs>
          <path d={BODY} fill={`url(#d${uid})`} />
          {[[30, 40, 50, 60], [50, 60, 70, 40], [26, 80, 50, 96], [50, 96, 74, 80], [30, 40, 26, 80], [70, 40, 74, 80]].map(([a, b, c, d], i) => (
            <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke="#fff" strokeOpacity=".7" strokeWidth="1" />
          ))}
          <text x="50" y="72" textAnchor="middle" fontSize="16" fill="#fff">✦</text>
        </>
      )
    default:
      return <path d={BODY} fill="#005ca9" />
  }
}

export function Cup({ id, size = 80, shaking = false }: { id: string; size?: number; shaking?: boolean }) {
  const uid = useId().replace(/:/g, '')
  return (
    <div className={shaking ? 'cup-shaking' : ''} style={{ width: size, height: size * 1.25, transformOrigin: '50% 80%' }}>
      <svg viewBox="0 0 100 125" width="100%" height="100%" aria-hidden>
        <ellipse cx="50" cy="118" rx="30" ry="5" fill="#000" opacity=".35" />
        <Fill id={id} uid={uid} />
        {/* Glanz + Öffnung */}
        <path d="M22 26 L28 108" stroke="#fff" strokeOpacity=".18" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="50" cy="22" rx="36" ry="7" fill="#05080f" />
        <ellipse cx="50" cy="22" rx="36" ry="7" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" />
      </svg>
    </div>
  )
}
