import { useEffect, useMemo, useState } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { formula } from '../../shared/math.ts'
import { edgePath, layout } from '../layout.ts'
import { Goal, Slider, useGoal, useWidth, type VisualProps } from '../parts.tsx'
import { number } from '../text.tsx'
import { pickKnown } from './plot.tsx'

type Values = Record<string, number>
type System = VisualOf<'system'>

/** Works out every part from the ones the student sets. The server already made sure there are no circles. */
export function solve(parts: System['parts'], set: Values): { values: Values; depth: Values } {
  const values: Values = {}
  const depth: Values = {}
  const left = new Set(parts)
  while (left.size) {
    const before = left.size
    for (const p of left) {
      const needs = p.expr ? formula(p.expr).names : []
      if (needs.some((n) => !(n in values))) continue
      values[p.id] = p.expr ? Math.max(p.min, Math.min(p.max, formula(p.expr).at(values))) : (set[p.id] ?? p.start!)
      depth[p.id] = needs.length ? 1 + Math.max(...needs.map((n) => depth[n]!)) : 0
      left.delete(p)
    }
    if (left.size === before) break
  }
  return { values, depth }
}

const NODE = { w: 152, h: 62 }
const EFFECT = { raises: 'raises', lowers: 'lowers', changes: 'changes' }

const isOn = (p: { min: number; max: number }, value: number) => value >= (p.min + p.max) / 2

export function SystemView({ v, cue, onDone }: VisualProps<System>) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const start = useMemo(() => Object.fromEntries(v.parts.filter((p) => p.start !== undefined).map((p) => [p.id, p.start!])), [v])
  const [set, setSet] = useState<Values>(start)
  const [before, setBefore] = useState<Values>()
  useEffect(() => {
    if (cue?.set) { setBefore(solve(v.parts, set).values); setSet((s) => ({ ...s, ...pickKnown(cue.set!, start) })) }
  }, [cue?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { values, depth } = solve(v.parts, set)
  const reached = useGoal(!!v.goal && formula(v.goal.when).at(values) === 1, onDone)
  const drawn = useMemo(() => layout(v.parts.map((p) => ({ id: p.id, ...NODE })), v.links, width < 520 ? 'TB' : 'LR', { ranks: width < 520 ? 34 : 46, nodes: 18 }), [v, width < 520]) // eslint-disable-line react-hooks/exhaustive-deps
  const scale = Math.min(1, width / drawn.width)
  const says = v.says.find((s) => formula(s.when).at(values) === 1)?.say

  return (
    <div ref={ref} className="system">
      <svg viewBox={`0 0 ${drawn.width} ${drawn.height}`} width={drawn.width * scale} height={drawn.height * scale} role="img"
        aria-label={[...v.links.map((l) => `${label(v, l.from)} ${EFFECT[l.effect]} ${label(v, l.to)}`), ...v.parts.map((p) => `${p.label} is ${number(values[p.id]!, p.unit)}`)].join('. ')}>
        <defs><marker id="sys-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path className="tip" d="M0 0L8 4L0 8z" /></marker></defs>
        {drawn.edges.map((e, i) => {
          const effect = v.links[i]!.effect
          return <g key={i}><path className="link" d={edgePath(e.points)} markerEnd="url(#sys-tip)" />{effect !== 'changes' && <><circle className="sign-back" cx={e.middle.x} cy={e.middle.y} r={9} /><text className="sign" x={e.middle.x} y={e.middle.y + 5} textAnchor="middle">{effect === 'raises' ? '+' : '−'}</text></>}</g>
        })}
        {v.parts.map((p) => {
          const n = drawn.nodes[p.id]!
          const at = (x: number) => Math.max(0, Math.min(1, (x - p.min) / (p.max - p.min))) * (NODE.w - 20)
          const mine = p.start !== undefined
          return (
            <g key={p.id} transform={`translate(${n.x - NODE.w / 2} ${n.y - NODE.h / 2})`} className={mine ? 'part mine' : 'part'}>
              <rect className="part-box" width={NODE.w} height={NODE.h} rx={8} />
              <text className="part-name" x={10} y={19}>{fit(p.label, 21)}<title>{p.label}</title></text>
              <text className="part-value" x={10} y={39}>{p.switch ? (isOn(p, values[p.id]!) ? 'On' : 'Off') : number(values[p.id]!, p.unit)}</text>
              <rect className="level-back" x={10} y={48} width={NODE.w - 20} height={5} rx={2.5} />
              {/* The delay lets the eye follow the cause from part to part. */}
              <rect className="level" x={10} y={48} height={5} rx={2.5} width={at(values[p.id]!)} style={{ transitionDelay: `${(depth[p.id] ?? 0) * 140}ms` }} />
              {before && before[p.id] !== values[p.id] && <line className="level-was" x1={10 + at(before[p.id]!)} x2={10 + at(before[p.id]!)} y1={45} y2={56} />}
            </g>
          )
        })}
      </svg>
      {v.links.some((l) => l.effect !== 'changes') && <p className="key">+ raises, − lowers</p>}
      <p className="says" aria-live="polite">{says}</p>
      {v.parts.filter((p) => p.start !== undefined).map((p) => p.switch
        ? <label key={p.id} className="switch"><input type="checkbox" role="switch" checked={isOn(p, values[p.id]!)} onChange={(e) => { setBefore(values); setSet((s) => ({ ...s, [p.id]: e.target.checked ? p.max : p.min })) }} /><span>{p.label}</span></label>
        : <Slider key={p.id} label={p.label} unit={p.unit} min={p.min} max={p.max} value={set[p.id]!} onStart={() => setBefore(values)} onChange={(n) => setSet((s) => ({ ...s, [p.id]: n }))} />)}
      {v.goal && <Goal say={v.goal.say} reached={reached} />}
    </div>
  )
}

const label = (v: System, id: string) => v.parts.find((p) => p.id === id)!.label
/** A label on one or two lines inside a box. Only a very long word is ever cut. */
export function Label({ text, max, x, y, anchor = 'start' }: { text: string; max: number; x: number; y: number; anchor?: 'start' | 'middle' }) {
  const lines: string[] = ['']
  for (const word of text.split(/\s+/)) {
    const joined = `${lines.at(-1)} ${word}`.trim()
    if (joined.length <= max || !lines.at(-1)) lines[lines.length - 1] = joined
    else lines.push(word)
  }
  const shown = lines.length > 2 ? [lines[0]!, lines.slice(1).join(' ')] : lines
  return <text className="part-name" textAnchor={anchor}>{shown.map((l, i) => <tspan key={i} x={x} y={y + (i - (shown.length - 1) / 2) * 16}>{fit(l, max) + (i < shown.length - 1 ? ' ' : '')}</tspan>)}</text>
}
export const fit = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)
