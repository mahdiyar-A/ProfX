/** The three visuals that move step by step: a journey, a list being worked on, and running code. */
import { useMemo } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { edgePath, layout, type Placed } from '../layout.ts'
import { useFrames, useWidth, type VisualProps } from '../parts.tsx'
import { fit, Label } from './system.tsx'

type Journey = VisualOf<'steps'>
const BOX = { w: 128, h: 60 }
const TOKEN = 24

/** Straight lines from box edge to box edge, for the layouts dagre does not draw. */
function joined(centres: Record<string, { x: number; y: number }>, links: { from: string; to: string }[], w: number, h: number): Placed['edges'] {
  return links.map((l) => {
    const [a, b] = [centres[l.from]!, centres[l.to]!]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const edge = Math.min(dx ? (w / 2 + 3) / Math.abs(dx) : 9, dy ? (h / 2 + 3) / Math.abs(dy) : 9, 0.45)
    const points = [{ x: a.x + dx * edge, y: a.y + dy * edge }, { x: b.x - dx * edge, y: b.y - dy * edge }]
    return { ...l, points, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  })
}

function place(v: Journey, width: number, tokens: boolean): Placed & { w: number } {
  const n = v.parts.length
  const above = tokens ? TOKEN + 10 : 4
  const inOrder = v.parts.slice(1).map((p, i) => ({ from: v.parts[i]!.id, to: p.id }))
  if (v.layout === 'layers') {
    const w = Math.min(width - 4, 340)
    const h = BOX.h + 6
    return { w, width: w + 4, height: n * h + 6, nodes: Object.fromEntries(v.parts.map((p, i) => [p.id, { x: w / 2 + 2, y: BOX.h / 2 + 4 + i * h }])), edges: [] }
  }
  if (v.layout === 'ring') {
    const w = Math.min(BOX.w, width / 3 - 6)
    const rx = Math.min(width / 2 - w / 2 - 4, 40 + n * 26)
    const ry = Math.max(96, Math.min(150, 40 + n * 20))
    const nodes = Object.fromEntries(v.parts.map((p, i) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [p.id, { x: rx + w / 2 + 2 + rx * Math.cos(a), y: ry + BOX.h / 2 + above + ry * Math.sin(a) }] }))
    const links = v.arrows.length ? v.arrows : [...inOrder, { from: v.parts[n - 1]!.id, to: v.parts[0]!.id }]
    return { w, width: 2 * rx + w + 4, height: 2 * ry + BOX.h + above + 4, nodes, edges: joined(nodes, links, w, BOX.h) }
  }
  const links = v.arrows.length ? v.arrows : inOrder
  // Side by side only when every box stays readable. Otherwise the same story runs downwards.
  const across = v.layout === 'flow' && n * (BOX.w + 40) <= width + 40
  const named = v.arrows.some((a) => a.label)
  const at = layout(v.parts.map((p) => ({ id: p.id, w: BOX.w, h: BOX.h + above })), links, across ? 'LR' : 'TB', { ranks: named ? (across ? 74 : 40) : across ? 40 : 22, nodes: 18 })
  for (const p of Object.values(at.nodes)) p.y += above / 2
  return { ...at, w: BOX.w }
}

export function Steps({ v, cue, onDone }: VisualProps<Journey>) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { frame, at, controls } = useFrames(v.frames, cue, onDone)
  const travels = v.frames.some((f) => f.at)
  const drawn = useMemo(() => place(v, width, travels), [v, width, travels])
  const scale = Math.min(1, width / drawn.width)
  // Before the first move the traveller already stands somewhere, so it never appears from nowhere.
  const where = v.frames.slice(0, at + 1).findLast((f) => f.at)?.at
  const load = frame.carry ?? (v.token ? [v.token] : [])
  const spot = where ? drawn.nodes[where]! : undefined
  const chars = load.reduce((n, c) => n + Math.max(2, Math.min(14, c.length)), 0)
  const tokenWidth = Math.max(30, chars * 7 + load.length * 12)
  const lines = v.layout === 'layers'

  return (
    <div ref={ref} className="journey">
      <svg viewBox={`0 0 ${drawn.width} ${drawn.height}`} width={drawn.width * scale} height={drawn.height * scale} role="img"
        aria-label={`${v.parts.map((p) => p.label).join(', ')}. ${where ? `${v.token ?? 'It'} is at ${v.parts.find((p) => p.id === where)!.label}` : ''}${frame.carry ? `, holding ${frame.carry.join(', then ')}` : ''}.`}>
        <defs><marker id="step-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path className="tip" d="M0 0L8 4L0 8z" /></marker></defs>
        {drawn.edges.map((e, i) => {
          const name = v.arrows[i]?.label
          // Two arrows between the same parts keep their names on the outside.
          const under = v.arrows.some((a) => a.from === e.to && a.to === e.from) && drawn.nodes[e.from]!.x < drawn.nodes[e.to]!.x
          return <g key={i}><path className="link" d={edgePath(e.points)} markerEnd="url(#step-tip)" />{name && <text className="link-name" x={e.middle.x} y={e.middle.y + (under ? 15 : -6)} textAnchor="middle">{fit(name, 14)}</text>}</g>
        })}
        {v.parts.map((p) => {
          const n = drawn.nodes[p.id]!
          const value = frame.values?.[p.id]
          const x = lines ? 12 : drawn.w / 2
          return (
            <g key={p.id} transform={`translate(${n.x - drawn.w / 2} ${n.y - BOX.h / 2})`} className={frame.light.includes(p.id) || (where === p.id && !frame.light.length) ? 'part lit' : 'part'}>
              {p.note && <title>{p.note}</title>}
              <rect className="part-box" width={drawn.w} height={BOX.h} rx={8} />
              {value ? <text className="part-name" x={x} y={26} textAnchor={lines ? 'start' : 'middle'}>{fit(p.label, Math.floor(drawn.w / 7.2))}</text> : <Label text={p.label} max={lines ? 24 : Math.floor(drawn.w / 7.2)} x={x} y={35} anchor={lines ? 'start' : 'middle'} />}
              {value && <text className="part-value" x={x} y={46} textAnchor={lines ? 'start' : 'middle'}>{fit(value, Math.floor(drawn.w / 8))}</text>}
            </g>
          )
        })}
        {spot && load.length > 0 && (
          <g className="token" style={{ transform: `translate(${lines ? drawn.w - tokenWidth - 8 : Math.max(2, Math.min(drawn.width - tokenWidth - 2, spot.x - tokenWidth / 2))}px, ${lines ? spot.y - TOKEN / 2 : spot.y - BOX.h / 2 - TOKEN - 4}px)` }}>
            <rect width={tokenWidth} height={TOKEN} rx={6} />
            {load.map((c, i) => {
              const from = load.slice(0, i).reduce((n, d) => n + Math.max(2, Math.min(14, d.length)) * 7 + 12, 0)
              return <g key={`${i}-${c}`}>{i > 0 && <line x1={from} x2={from} y1={4} y2={TOKEN - 4} />}<text x={from + (Math.max(2, Math.min(14, c.length)) * 7 + 12) / 2} y={16.5} textAnchor="middle">{fit(c, 14)}</text></g>
            })}
          </g>
        )}
      </svg>
      {controls}
    </div>
  )
}

export function Cells({ v, cue, onDone }: VisualProps<VisualOf<'cells'>>) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { frame, before, controls } = useFrames(v.frames, cue, onDone)
  const most = Math.max(...v.frames.map((f) => f.cells.length))
  const size = Math.max(30, Math.min(56, Math.floor(width / most) - 2))
  const names = Object.entries(frame.pointers)
  return (
    <div ref={ref} className="cells-wrap">
      {v.label && <p className="caption">{v.label}</p>}
      <div className="cells" role="img" style={{ '--cell': `${size}px` } as React.CSSProperties}
        aria-label={`${v.label ?? 'List'}: ${frame.cells.join(', ')}. ${names.map(([k, i]) => `${k} is at position ${i}`).join('. ')}`}>
        {frame.cells.map((c, i) => (
          <div key={i} className="cell-column">
            <span className="pointer">{names.filter(([, n]) => n === i).map(([k]) => k).join(' ')}</span>
            <span className={`cell${frame.light.includes(i) ? ' lit' : ''}${frame.done.includes(i) ? ' done' : ''}${before && before.cells[i] !== c ? ' new' : ''}`} style={{ fontSize: Math.min(16, (size * 1.5) / Math.max(2, c.length)) }}>{c}</span>
            <span className="index">{i}</span>
          </div>
        ))}
      </div>
      {controls}
    </div>
  )
}

export function Code({ v, cue, onDone }: VisualProps<VisualOf<'code'>>) {
  const { frame, before, controls } = useFrames(v.frames, cue, onDone)
  const vars = Object.entries(frame.vars)
  return (
    <div className="code-run">
      <div className="code-both">
        <ol className="code" aria-label={`${v.language} code`} tabIndex={0}>
          {v.lines.map((l, i) => <li key={i} className={frame.line === i + 1 ? 'lit' : undefined} aria-current={frame.line === i + 1 ? 'step' : undefined}><code>{l || ' '}</code></li>)}
        </ol>
        <div className="memory" aria-live="polite">
          <p className="caption">After line {frame.line}</p>
          {vars.length ? <dl>{vars.map(([k, value]) => <div key={k} className={before?.vars[k] !== value ? 'new' : undefined}><dt>{k}</dt><dd>{value}</dd></div>)}</dl> : <p className="quiet-text">No variables yet</p>}
          {frame.output !== undefined && <><p className="caption">Output</p><pre>{frame.output}</pre></>}
        </div>
      </div>
      {controls}
    </div>
  )
}
