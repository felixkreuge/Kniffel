import { useId } from 'react'

// Becher als SVG: oben breit, unten schmal, Öffnung als Ellipse
const BODY = 'M14 22 L86 22 L76 112 Q50 120 24 112 Z'

function Fill({ id, uid }: { id: string; uid: string }) {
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
