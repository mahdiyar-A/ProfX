import { useEffect, useId, useMemo, useState } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { formula } from '../../shared/math.ts'
import { tell } from '../host.ts'
import { Goal, niceStep, Slider, useGoal, useWidth, type VisualProps } from '../parts.tsx'
import { Formula, number, place, rich, Text } from '../text.tsx'
import { Hand, useHand } from './hand.tsx'
import { freeSpot, type Rect } from './labels.ts'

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
  const hand = useHand()
  const hidden = !!v.draw && !hand.shown
  const reached = useGoal(!!v.goal && !hidden && formula(v.goal.when).at(now) === 1, onDone)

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
  const real = (x: number) => curves[0]!.f.at({ ...start, [v.x.name]: x })
  /** Where the hand-drawn curve is furthest from the real one. */
  const furthest = () => hand.drawn.map((y, i) => { const x = v.x.min + ((v.x.max - v.x.min) * i) / (hand.drawn.length - 1); return { x, y, is: real(x), off: Math.abs(y - real(x)) / (high - low) } }).filter((p) => Number.isFinite(p.off)).reduce((a, b) => (b.off > a.off ? b : a))
  const verdict = () => { const f = furthest(); return f.off < 0.08 ? <b>Very close.</b> : <>{place(v.x.label, f.x)} <span className="mine">you drew {number(f.y)}</span>. It is <b className="truth">{number(f.is)}</b>.</> }
  const reveal = () => {
    const f = furthest()
    hand.show()
    if (!v.goal) onDone()
    tell(`On the ProfX screen the student drew the curve they expected for "${v.draw!.ask}": from ${number(hand.drawn[0]!)} through ${number(hand.drawn[Math.floor(hand.drawn.length / 2)]!)} to ${number(hand.drawn.at(-1)!)}. The real one goes from ${number(real(v.x.min))} through ${number(real((v.x.min + v.x.max) / 2))} to ${number(real(v.x.max))}. ${f.off < 0.08 ? 'Very close.' : `Furthest apart: ${place(v.x.label, f.x)} they drew ${number(f.y)}, it is ${number(f.is)}.`}`)
  }
  const moves = (names: string[]) => names.some((n) => n !== v.x.name)
  const shade = v.shade && (() => {
    const from = Math.max(v.x.min, Math.min(at(v.shade.from), at(v.shade.to)))
    const to = Math.min(v.x.max, Math.max(at(v.shade.from), at(v.shade.to)))
    return to > from ? `${line(curves[0]!.f, now, from, to)}L${px(to)} ${py(Math.max(low, 0))}L${px(from)} ${py(Math.max(low, 0))}Z` : undefined
  })()
  // Each label sits where its curve is high enough to leave room, and labels never share a line.
  const labels = curves.map((c) => ({ c, y: py(clamp(c.f.at({ ...now, [v.x.name]: v.x.max }), low, high)) })).sort((a, b) => a.y - b.y)
  labels.forEach((l, i) => { l.y = Math.max(l.y - 8, i ? labels[i - 1]!.y + 17 : 13) })
  // Over a hand-drawn curve every name looks for a free place, since that curve can run anywhere.
  const names: { name: string; kind: string; spot: Rect }[] = []
  if (v.draw && !hidden) {
    const value = (x: number) => v.x.min + ((x - box.l) / (box.r - box.l)) * (v.x.max - v.x.min)
    const mine = (x: number) => { const at = clamp(((x - box.l) / (box.r - box.l)) * (hand.drawn.length - 1), 0, hand.drawn.length - 1); const i = Math.min(Math.floor(at), hand.drawn.length - 2); return py(hand.drawn[i]! + (hand.drawn[i + 1]! - hand.drawn[i]!) * (at - i)) }
    const all = [...curves.map((c, i) => ({ name: c.label, kind: i ? '' : 'real', y: (x: number) => py(c.f.at({ ...now, [v.x.name]: value(x) })) })), { name: 'You', kind: 'mine', y: mine }]
    for (const l of all) names.push({ name: l.name, kind: l.kind, spot: freeSpot(l.name.length * 7.5 + 6, l.y, all.map((o) => o.y), box, names.map((n) => n.spot)) })
  }
  const spill = Math.max(0, (labels.at(-1)?.y ?? 0) - (box.b - 4))
  const summary = `${v.y.label} against ${v.x.label}. ${curves.map((c) => `${c.label}: from ${number(c.f.at({ ...now, [v.x.name]: v.x.min }))} to ${number(c.f.at({ ...now, [v.x.name]: v.x.max }))}`).join('. ')}.`

  return (
    <div ref={ref} className="plot">
      {v.equation && <Formula tex={v.equation} block typed />}
      {v.draw && <Text className="ask-small">{v.draw.ask}</Text>}
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role={hidden ? 'group' : 'img'} aria-label={hidden ? `Empty graph of ${v.y.label} against ${v.x.label}` : summary}>
        <clipPath id={clip}><rect x={box.l} y={box.t - 4} width={box.r - box.l} height={box.b - box.t + 4} /></clipPath>
        {yTicks.map((t) => <g key={t}><line className="grid" x1={box.l} x2={box.r} y1={py(t)} y2={py(t)} /><text className="tick" x={box.l - 6} y={py(t) + 4} textAnchor="end">{number(t)}</text></g>)}
        {ticks(v.x.min, v.x.max, width < 420 ? 4 : 6).map((t) => <text key={t} className="tick" x={px(t)} y={box.b + 16} textAnchor="middle">{number(t)}</text>)}
        <line className="axis" x1={box.l} x2={box.r} y1={py(clamp(0, low, high))} y2={py(clamp(0, low, high))} />
        <text className="axis-name" x={(box.l + box.r) / 2} y={height - 6} textAnchor="middle">{v.x.label}</text>
        <text className="axis-name" x={2} y={12}>{v.y.label}</text>
        <g clipPath={`url(#${clip})`}>
          {!hidden && shade && <path className="shade" d={shade} />}
          {before && curves.filter((c) => moves(c.f.names)).map((c, i) => <path key={i} className="curve was" d={line(c.f, before)} />)}
          {!hidden && curves.map((c, i) => <path key={i} className={v.draw ? (i ? 'curve' : 'curve real') : moves(c.f.names) ? 'curve mine' : 'curve'} {...(v.draw && !i && { pathLength: 1 })} strokeDasharray={DASHES[i]} d={line(c.f, now)} />)}
        </g>
        {v.draw && <Hand hand={hand} box={box} low={low} high={high} x={v.x} yLabel={v.y.label} ask={v.draw.ask} start={curves[0]!.f.at({ ...start, [v.x.name]: v.x.min })} />}
        {!v.draw && labels.map((l, i) => <text key={i} className={moves(l.c.f.names) ? 'curve-name mine' : 'curve-name'} x={box.r} y={l.y - spill} textAnchor="end">{l.c.label}</text>)}
        {names.map((n, i) => <text key={i} className={`curve-name ${n.kind}`} x={(n.spot.l + n.spot.r) / 2} y={n.spot.b - 4} textAnchor="middle">{n.name}</text>)}
        {!hidden && v.points.map((p, i) => {
          const [x, y] = [px(at(p.x)), py(at(p.y))]
          if (!(x >= box.l - 1 && x <= box.r + 1 && y >= box.t - 6 && y <= box.b + 1)) return null
          return <g key={i}><circle className="point" cx={x} cy={y} r={5} /><text className="point-name" x={x > width * 0.65 ? x - 9 : x + 9} y={y + (y < 60 ? 18 : -9)} textAnchor={x > width * 0.65 ? 'end' : 'start'}>{p.label}</text></g>
        })}
      </svg>
      {v.draw && <div className="frames">{hidden
        ? <div className="stepper"><button className="quiet" onClick={hand.clear} disabled={!hand.drawn.length}>Start over</button><button className="main" disabled={!hand.whole} onClick={reveal}>Show the real one</button></div>
        : <p className="told" aria-live="polite">{verdict()} {rich(v.draw.because)}</p>}</div>}
      {hidden ? null : <>
      {v.shade && <p className="key"><i className="swatch" />{v.shade.label}</p>}
      <Readouts items={v.readouts.map((r) => ({ label: r.label, value: number(at(r.expr), r.unit), was: before && number(formula(r.expr).at(before), r.unit) }))} />
      {v.controls.map((c) => <Slider key={c.name} {...c} value={now[c.name]!} onStart={() => setBefore(now)} onChange={(n) => setNow((s) => ({ ...s, [c.name]: n }))} />)}
      {v.goal && <Goal {...v.goal} reached={reached} />}
      </>}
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
