/** The student draws the curve they expect. Mouse, finger or arrow keys. */
import { useRef, useState } from 'react'
import { number } from '../text.tsx'

/** Columns from left to right. Enough for a real shape, few enough to draw with the keyboard. */
const COLUMNS = 24

export function useHand() {
  const [drawn, setDrawn] = useState<number[]>([])
  const [shown, setShown] = useState(false)
  return { drawn, setDrawn, shown, show: () => setShown(true), clear: () => setDrawn([]), whole: drawn.length > COLUMNS }
}

type Box = { l: number; r: number; t: number; b: number }
export function Hand({ hand, box, low, high, x, yLabel, ask, start }: { hand: ReturnType<typeof useHand>; box: Box; low: number; high: number; x: { label: string; min: number; max: number }; yLabel: string; ask: string; start: number }) {
  const last = useRef<number>(undefined)
  const [key, setKey] = useState(0)
  const { drawn, setDrawn, shown } = hand
  const first = Number.isFinite(start) ? Math.max(low, Math.min(high, start)) : (low + high) / 2
  const px = (i: number) => box.l + (i / COLUMNS) * (box.r - box.l)
  const py = (y: number) => box.b - ((y - low) / (high - low)) * (box.b - box.t)
  const xAt = (i: number) => x.min + ((x.max - x.min) * i) / COLUMNS

  /** Sets one column and joins it to the column before, so a fast stroke leaves no holes. */
  const put = (i: number, y: number, from = last.current) => setDrawn((old) => {
    const out = old.length ? [...old] : [first]
    const a = Math.min(from ?? out.length - 1, out.length - 1)
    const ya = out[a]!
    const step = i > a ? 1 : -1
    for (let c = a; c !== i; c += step) out[c + step] = ya + ((y - ya) * (c + step - a)) / (i - a)
    out[i] = y
    // The dot is given, so every curve starts there.
    out[0] = first
    return out
  })
  const point = (e: React.PointerEvent<SVGRectElement>) => {
    const svg = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const i = Math.round(((e.clientX - svg.left - box.l) / (box.r - box.l)) * COLUMNS)
    const y = low + ((box.b - (e.clientY - svg.top)) / (box.b - box.t)) * (high - low)
    const column = Math.max(0, Math.min(COLUMNS, i))
    put(column, Math.max(low, Math.min(high, y)))
    last.current = column
    setKey(column)
  }
  const keys = (e: React.KeyboardEvent) => {
    const now = drawn[key] ?? drawn.at(-1) ?? first
    const [side, up] = [{ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0, { ArrowUp: 1, ArrowDown: -1 }[e.key] ?? 0]
    if (!side && !up) return
    e.preventDefault()
    const column = Math.max(0, Math.min(COLUMNS, key + side))
    put(column, up ? Math.max(low, Math.min(high, now + (up * (high - low)) / 20)) : (drawn[column] ?? now), key)
    setKey(column)
  }
  const here = drawn[key] ?? first
  return (
    <g className="hand">
      {drawn.length > 1 && <path className="curve mine" d={drawn.map((y, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(y).toFixed(1)}`).join('')} />}
      {shown ? <text className="curve-name mine" x={px(COLUMNS * 0.5)} y={py(drawn[COLUMNS / 2]!) - 10} textAnchor="middle">You</text> : <>
        <circle className="point" cx={px(0)} cy={py(first)} r={5} />
        {!drawn.length && <text className="hand-hint" x={(box.l + box.r) / 2} y={(box.t + box.b) / 2} textAnchor="middle">Draw your curve from the dot</text>}
        {drawn.length > 0 && <circle className="hand-tip" cx={px(key)} cy={py(here)} r={6} />}
        <rect className="hand-pad" x={box.l - 8} y={box.t} width={box.r - box.l + 16} height={box.b - box.t} role="slider" tabIndex={0} aria-label={`${ask} Left and right move along, up and down draw.`} aria-valuemin={low} aria-valuemax={high} aria-valuenow={here} aria-valuetext={`${yLabel} ${number(here)} at ${x.label} ${number(xAt(key))}`}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = undefined; point(e) }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }} onPointerUp={() => setDrawn((d) => (d.length > COLUMNS * 0.8 ? [...d, ...Array<number>(COLUMNS + 1 - d.length).fill(d.at(-1)!)] : d))} onKeyDown={keys} />
      </>}
    </g>
  )
}
