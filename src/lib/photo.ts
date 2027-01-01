/** Foto laden und auf handliche Größe bringen (dabei fallen auch Ort und Aufnahmedaten weg) */
export async function openPhoto(f: File, max = 1400): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(f)
  try {
    const i = new Image(); i.src = url; await i.decode()
    return shrink(i, i.naturalWidth, i.naturalHeight, max)
  } finally { URL.revokeObjectURL(url) }
}
function shrink(i: CanvasImageSource, w: number, h: number, max: number): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'
  g.fillStyle = '#004d9e'; g.fillRect(0, 0, c.width, c.height) // durchsichtige PNGs
  g.drawImage(i, 0, 0, c.width, c.height)
  return c
}
export interface ChatPhoto { img: string; thumb: string; w: number; h: number }
const LIMIT = 400_000
/** Fürs Verschicken: höchstens 1280 Pixel und etwa 300 KB, dazu eine winzige Vorschau */
export function packPhoto(src: HTMLCanvasElement): ChatPhoto {
  let c = shrink(src, src.width, src.height, 1280), img = ''
  for (const [size, q] of [[1280, 0.82], [1280, 0.68], [1024, 0.68], [800, 0.6], [640, 0.5]] as const) {
    if (Math.max(c.width, c.height) > size) c = shrink(src, src.width, src.height, size)
    img = c.toDataURL('image/jpeg', q)
    if (img.length <= LIMIT) break
  }
  return { img, thumb: shrink(src, src.width, src.height, 24).toDataURL('image/jpeg', 0.5), w: c.width, h: c.height }
}
