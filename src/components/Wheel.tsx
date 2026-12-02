import { motion } from 'framer-motion'

export interface WheelSeg { label: string; color: string; text?: string }

/** Glücksrad: dreht so, dass Segment `target` unter dem Zeiger oben landet. */
export function Wheel({ segs, rotation, size = 300, spinning, duration = 4.2, center = 'BLN' }: { segs: WheelSeg[]; rotation: number; size?: number; spinning?: boolean; duration?: number; center?: string }) {
  const n = segs.length
  const r = 100
  const a = (i: number) => ((i * 360) / n - 90) * (Math.PI / 180)
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <div className="absolute left-1/2 -top-2 -translate-x-1/2 z-10 w-0 h-0 border-l-[14px] border-r-[14px] border-t-[26px] border-l-transparent border-r-transparent border-t-gold drop-shadow-[0_3px_6px_rgba(0,0,0,.6)]" />
      <motion.svg
        viewBox="-110 -110 220 220"
        width={size}
        height={size}
        animate={{ rotate: rotation }}
        transition={spinning ? { duration, ease: [0.12, 0.8, 0.18, 1] } : { duration: 0 }}
        className="drop-shadow-[0_20px_40px_rgba(0,0,0,.5)]"
      >
        <circle r="108" fill="#001127" stroke="#ffc83d" strokeWidth="4" />
        {segs.map((s, i) => {
          const x1 = Math.cos(a(i)) * r, y1 = Math.sin(a(i)) * r
          const x2 = Math.cos(a(i + 1)) * r, y2 = Math.sin(a(i + 1)) * r
          const mid = ((i + 0.5) * 360) / n
          return (
            <g key={i}>
              <path d={`M0 0 L${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2} Z`} fill={s.color} stroke="#001127" strokeWidth="1.5" />
              <text
                transform={`rotate(${mid}) translate(0 -${n > 30 ? r * 0.87 : n > 16 ? r * 0.78 : r * 0.68})`}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={n > 30 ? 8.5 : n > 16 ? 10.5 : n > 12 ? 11 : 14}
                fontWeight="900"
                fill={s.text ?? '#fff'}
                fontFamily="Outfit"
              >
                {s.label}
              </text>
            </g>
          )
        })}
        {segs.map((_, i) => (
          <circle key={i} cx={Math.cos(a(i)) * 104} cy={Math.sin(a(i)) * 104} r="2.6" fill="#fff" />
        ))}
        {n > 30 && <circle r="72" fill="#0b2a14" stroke="#ffc83d" strokeWidth="2" />}
        {n > 30 && Array.from({ length: 8 }, (_, i) => <path key={i} d="M0 0 L0 -68" stroke="#ffc83d" strokeWidth="3" transform={`rotate(${i * 45})`} />)}
        <circle r="18" fill="#005ca9" stroke="#fff" strokeWidth="3" />
        <text textAnchor="middle" dominantBaseline="middle" fontSize="12" fontWeight="900" fill="#fff" fontFamily="Outfit">{center}</text>
      </motion.svg>
    </div>
  )
}

export function nextRotation(prev: number, target: number, n: number) {
  const seg = 360 / n
  const want = (360 - (target + 0.5) * seg + 360) % 360
  const delta = (want - (((prev % 360) + 360) % 360) + 360) % 360
  return prev + 5 * 360 + delta
}
