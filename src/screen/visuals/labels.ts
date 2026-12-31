/** Puts the names of curves where no line runs through them. */
export type Rect = { l: number; r: number; t: number; b: number }
type Line = (x: number) => number

const HEIGHT = 16
const GAP = 5

/** The free place nearest to a third of the way along, just above or below its own line. If every place is crossed, the one crossed least. */
export function freeSpot(width: number, own: Line, lines: Line[], box: Rect, taken: Rect[]): Rect {
  const half = width / 2
  const wish = box.l + (box.r - box.l) / 3
  const middles: number[] = []
  for (let x = box.l + half; x <= box.r - half; x += 6) middles.push(x)
  middles.sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish))
  let best = { hits: Infinity, rect: { l: box.l, r: box.l + width, t: box.t, b: box.t + HEIGHT } }
  for (const x of middles) {
    const across = Array.from({ length: Math.ceil(width / 2) + 1 }, (_, i) => x - half + Math.min(i * 2, width))
    const mine = across.map(own).filter(Number.isFinite)
    if (!mine.length) continue
    for (const t of [Math.min(...mine) - GAP - HEIGHT, Math.max(...mine) + GAP]) {
      const rect = { l: x - half, r: x + half, t, b: t + HEIGHT }
      if (rect.t < box.t || rect.b > box.b) continue
      const hits = lines.reduce((n, f) => n + across.filter((at, i) => { const [a, b] = [f(at), f(across[Math.max(0, i - 1)]!)]; return Math.max(a, b) > rect.t - 2 && Math.min(a, b) < rect.b + 2 }).length, 0)
        + taken.filter((o) => o.l < rect.r + 4 && o.r > rect.l - 4 && o.t < rect.b && o.b > rect.t).length * width
      if (!hits) return rect
      if (hits < best.hits) best = { hits, rect }
    }
  }
  return best.rect
}
