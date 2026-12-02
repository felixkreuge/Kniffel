// Spiegel von public.level_for: Level l braucht insgesamt 100·l·(l−1) XP
export const xpForLevel = (l: number) => 100 * l * (l - 1)
export const levelFor = (xp: number) => Math.max(1, Math.floor((1 + Math.sqrt(1 + Math.max(0, xp) / 25)) / 2))
export function levelProgress(xp: number) {
  const level = levelFor(xp)
  const from = xpForLevel(level)
  const to = xpForLevel(level + 1)
  return { level, into: xp - from, need: to - from, pct: (xp - from) / (to - from) }
}
export const fmt = (n: number) => n.toLocaleString('de-DE')
