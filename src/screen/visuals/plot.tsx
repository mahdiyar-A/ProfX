import { useEffect, useId, useMemo, useState } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { formula } from '../../shared/math.ts'
import { Goal, niceStep, Slider, useGoal, useWidth, type VisualProps } from '../parts.tsx'
import { Formula, number } from '../text.tsx'

type Values = Record<string, number>
const SAMPLES = 160
const DASHES = [undefined, '7 4', '2 4', '10 3 2 3']

export function Plot({ v, cue, onDone }: VisualProps<VisualOf<'plot'>>) {
  const clip = useId()
  const [ref, width] = useWidth<HTMLDivElement>()
  const start = useMemo(() => Object.fromEntries(v.controls.map((c) => [c.name, c.start])), [v])
  const [now, setNow] = useState<Values>(start)
  const [before, setBefore] = useState<Values>()
  useEffect(() => {
    if (cue?.set) { setBefore(now); setNow((n) => ({ ...n, ...pickKnown(cue.set!, start) })) }
  }, [cue?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const curves = useMemo(() => v.curves.map((c) => ({ ...c, f: formula(c.expr) })), [v])
  const [low, high] = useMemo(() => yRange(v, curves.map((c) => c.f)), [v, curves])
  const reached = useGoal(!!v.goal && formula(v.goal.when).at(now) === 1, onDone)

  const height = Math.round(Math.min(300, Math.max(200, width * 0.52)))
  const yTicks = ticks(low, high, 4)
  const left = 14 + Math.max(...yTicks.map((t) => number(t).length)) * 7
  const box = { l: left, r: width - 12, t: 24, b: height - 38 }
  const px = (x: number) => box.l + ((x - v.x.min) / (v.x.max - v.x.min)) * (box.r - box.l)
  const py = (y: number) => box.b - ((y - low) / (high - low)) * (box.b - box.t)
  const line = (f: (typeof curves)[number]['f'], values: Values, from = v.x.min, to = v.x.max) => {
    let d = ''
    let on = false
    for (let i = 0; i <= SAMPLES; i++) {
      const x = from + ((to - from) * i) / SAMPLES
      const y = f.at({ ...values, [v.x.name]: x })
      if (!Number.isFinite(y)) { on = false; continue }
      // Far outside the box is drawn just outside, which keeps steep curves steep.
      d += `${on ? 'L' : 'M'}${px(x).toFixed(1)} ${py(Math.max(low - (high - low), Math.min(high + (high - low), y))).toFixed(1)}`
      on = true
    }
    return d
  }
  const at = (e: string) => formula(e).at(now)
  const moves = (names: string[]) => names.some((n) => n !== v.x.name)
  const shade = v.shade && (() => {
    const from = Math.max(v.x.min, Math.min(at(v.shade.from), at(v.shade.to)))
    const to = Math.min(v.x.max, Math.max(at(v.shade.from), at(v.shade.to)))
    return to > from ? `${line(curves[0]!.f, now, from, to)}L${px(to)} ${py(Math.max(low, 0))}L${px(from)} ${py(Math.max(low, 0))}Z` : undefined
  })()
  // Each label sits where its curve is high enough to leave room, and labels never share a line.
  const labels = curves.map((c) => ({ c, y: py(clamp(c.f.at({ ...now, [v.x.name]: v.x.max }), low, high)) })).sort((a, b) => a.y - b.y)
  labels.forEach((l, i) => { l.y = Math.max(l.y - 8, i ? labels[i - 1]!.y + 17 : 13) })
  const spill = Math.max(0, (labels.at(-1)?.y ?? 0) - (box.b - 4))
  const summary = `${v.y.label} against ${v.x.label}. ${curves.map((c) => `${c.label}: from ${number(c.f.at({ ...now, [v.x.name]: v.x.min }))} to ${number(c.f.at({ ...now, [v.x.name]: v.x.max }))}`).join('. ')}.`

  return (
    <div ref={ref} className="plot">
      {v.equation && <Formula tex={v.equation} block />}
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={summary}>
        <clipPath id={clip}><rect x={box.l} y={box.t - 4} width={box.r - box.l} height={box.b - box.t + 4} /></clipPath>
        {yTicks.map((t) => <g key={t}><line className="grid" x1={box.l} x2={box.r} y1={py(t)} y2={py(t)} /><text className="tick" x={box.l - 6} y={py(t) + 4} textAnchor="end">{number(t)}</text></g>)}
        {ticks(v.x.min, v.x.max, width < 420 ? 4 : 6).map((t) => <text key={t} className="tick" x={px(t)} y={box.b + 16} textAnchor="middle">{number(t)}</text>)}
        <line className="axis" x1={box.l} x2={box.r} y1={py(clamp(0, low, high))} y2={py(clamp(0, low, high))} />
        <text className="axis-name" x={(box.l + box.r) / 2} y={height - 6} textAnchor="middle">{v.x.label}</text>
        <text className="axis-name" x={2} y={12}>{v.y.label}</text>
        <g clipPath={`url(#${clip})`}>
          {shade && <path className="shade" d={shade} />}
          {before && curves.filter((c) => moves(c.f.names)).map((c, i) => <path key={i} className="curve was" d={line(c.f, before)} />)}
          {curves.map((c, i) => <path key={i} className={moves(c.f.names) ? 'curve mine' : 'curve'} strokeDasharray={DASHES[i]} d={line(c.f, now)} />)}
        </g>
        {labels.map((l, i) => <text key={i} className={moves(l.c.f.names) ? 'curve-name mine' : 'curve-name'} x={box.r} y={l.y - spill} textAnchor="end">{l.c.label}</text>)}
        {v.points.map((p, i) => {
          const [x, y] = [px(at(p.x)), py(at(p.y))]
          if (!(x >= box.l - 1 && x <= box.r + 1 && y >= box.t - 6 && y <= box.b + 1)) return null
          return <g key={i}><circle className="point" cx={x} cy={y} r={5} /><text className="point-name" x={x > width * 0.65 ? x - 9 : x + 9} y={y + (y < 60 ? 18 : -9)} textAnchor={x > width * 0.65 ? 'end' : 'start'}>{p.label}</text></g>
        })}
      </svg>
      {v.shade && <p className="key"><i className="swatch" />{v.shade.label}</p>}
      <Readouts items={v.readouts.map((r) => ({ label: r.label, value: number(at(r.expr), r.unit), was: before && number(formula(r.expr).at(before), r.unit) }))} />
      {v.controls.map((c) => <Slider key={c.name} {...c} value={now[c.name]!} onStart={() => setBefore(now)} onChange={(n) => setNow((s) => ({ ...s, [c.name]: n }))} />)}
      {v.goal && <Goal say={v.goal.say} reached={reached} />}
    </div>
  )
}

export function Readouts({ items }: { items: { label: string; value: string; was?: string | undefined }[] }) {
  if (!items.length) return null
  return <dl className="readouts" aria-live="polite">{items.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}{r.was && r.was !== r.value && <span className="was"> was {r.was}</span>}</dd></div>)}</dl>
}

const clamp = (n: number, low: number, high: number) => (Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : low)
export const pickKnown = (set: Values, known: Values) => Object.fromEntries(Object.entries(set).filter(([k, n]) => k in known && Number.isFinite(n)))

function ticks(low: number, high: number, about: number): number[] {
  const step = niceStep((high - low) / about)
  const out: number[] = []
  for (let t = Math.ceil(low / step - 1e-9) * step; t <= high + step * 1e-6; t += step) out.push(Number(t.toPrecision(12)))
  return out
}

/** One fixed range for every slider position, so a moving curve really moves and the axis does not. */
function yRange(v: VisualOf<'plot'>, fs: { at(values: Values): number }[]): [number, number] {
  let sets: Values[] = [{}]
  for (const c of v.controls) sets = sets.flatMap((s) => [c.min, c.start, c.max].map((n) => ({ ...s, [c.name]: n })))
  const ys = sets.slice(0, 81).flatMap((s) => fs.flatMap((f) => Array.from({ length: 41 }, (_, i) => f.at({ ...s, [v.x.name]: v.x.min + ((v.x.max - v.x.min) * i) / 40 })))).filter(Number.isFinite).sort((a, b) => a - b)
  const trim = Math.floor(ys.length * 0.03)
  let low = v.y.min ?? ys[trim] ?? 0
  let high = v.y.max ?? ys.at(-1 - trim) ?? 1
  if (v.y.min === undefined && low > 0 && low < high * 0.4) low = 0
  if (!(high > low)) { low -= 1; high = low + 2 }
  const pad = (high - low) * 0.06
  return [v.y.min ?? (low === 0 ? 0 : low - pad), v.y.max ?? high + pad]
}
