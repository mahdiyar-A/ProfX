import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { fullscreen, say } from '../host.ts'
import { edgePath, layout } from '../layout.ts'
import { useWidth, type VisualProps } from '../parts.tsx'
import { Text } from '../text.tsx'
import { Label } from './system.tsx'

type MapVisual = VisualOf<'map'>
type Idea = MapVisual['ideas'][number]
const LEVEL = { new: 'not started', learning: 'learning', practised: 'practised', proven: 'solid' }

/** Filled like a glass: empty, some, most, full. Readable without colour. */
function Level({ state, x, y }: { state: Idea['state']; x: number; y: number }) {
  const full = { new: 0, learning: 0.35, practised: 0.7, proven: 1 }[state ?? 'new']
  return <g transform={`translate(${x} ${y})`}><rect className="glass" width={10} height={14} rx={2} /><rect className="glass-fill" y={14 * (1 - full)} width={10} height={14 * full} rx={full === 1 ? 2 : 1} /></g>
}

/** The chosen idea with what it needs and what it opens. Small enough to read on a phone. */
function around(v: MapVisual, id: string): MapVisual {
  const weight = (x: string) => v.ideas.find((i) => i.id === x)?.weight ?? 0
  const pick = (ids: string[]) => [...new Set(ids)].sort((a, b) => weight(b) - weight(a)).slice(0, 3)
  const keep = new Set([id, ...pick(v.links.filter((l) => l.to === id).map((l) => l.from)), ...pick(v.links.filter((l) => l.from === id).map((l) => l.to))])
  return { ...v, ideas: v.ideas.filter((i) => keep.has(i.id)), links: v.links.filter((l) => keep.has(l.from) && keep.has(l.to) && (l.from === id || l.to === id)) }
}

export function MapView({ v: given, onDone, big, saved }: VisualProps<MapVisual> & { big: boolean; saved: boolean }) {
  const v = useMemo(() => ({ ...given, links: given.links.filter((l, i, all) => l.from !== l.to && all.findIndex((m) => m.from === l.from && m.to === l.to) === i) }), [given])
  const [ref, width] = useWidth<HTMLDivElement>()
  const first = v.path?.[0] ?? v.ideas.toSorted((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]!.id
  const [chosen, setChosen] = useState(first)
  // Three narrow boxes fit side by side on a phone without shrinking the words.
  const small = width < 540
  const NODE = useMemo(() => (small ? { w: 104, h: 52 } : { w: 164, h: 48 }), [small])
  const [zoom, setZoom] = useState(1)
  const [sent, setSent] = useState<string>()
  const pane = useRef<HTMLDivElement>(null)
  useEffect(onDone, [onDone])

  const all = useMemo(() => layout(v.ideas.map((i) => ({ id: i.id, ...NODE })), v.links, 'TB', { ranks: 40, nodes: 16 }), [v, NODE])
  // The whole map when it fits at a readable size. Otherwise one neighbourhood at a time.
  const whole = big || width / all.width >= 0.9
  const part = useMemo(() => (whole ? v : around(v, chosen)), [v, whole, chosen])
  const drawn = useMemo(() => (whole ? all : layout(part.ideas.map((i) => ({ id: i.id, ...NODE })), part.links, 'TB', { ranks: 40, nodes: small ? 6 : 12 })), [whole, all, part, NODE, small])
  const scale = big ? Math.max(0.9, Math.min(1, width / drawn.width)) * zoom : Math.min(1, width / drawn.width)
  // The full map is bigger than the window, so the chosen idea is brought to the middle.
  useLayoutEffect(() => {
    const [box, n] = [pane.current, drawn.nodes[chosen]]
    if (big && box && n) box.scrollTo({ left: n.x * scale - box.clientWidth / 2, top: n.y * scale - box.clientHeight / 2 })
  }, [big, chosen, scale, drawn])
  const idea = v.ideas.find((i) => i.id === chosen)!
  const next = (step: number) => { const i = v.path?.indexOf(chosen) ?? -1; return v.path?.[i + step] }
  const linked = (l: { from: string; to: string }) => l.from === chosen || l.to === chosen

  return (
    <div ref={ref} className={big ? 'map big' : 'map'}>
      <div ref={pane} className="map-window" onPointerMove={(e) => { if (big && e.buttons && e.pointerType === 'mouse') e.currentTarget.scrollBy(-e.movementX, -e.movementY) }}>
        <svg viewBox={`0 0 ${drawn.width} ${drawn.height}`} width={drawn.width * scale} height={drawn.height * scale} role="group" aria-label="Map of ideas. Arrows go from an idea to what builds on it.">
          <defs><marker id="map-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path className="tip" d="M0 0L8 4L0 8z" /></marker></defs>
          {drawn.edges.map((e, i) => <path key={i} className={linked(e) ? 'link near' : 'link'} d={edgePath(e.points)} markerEnd="url(#map-tip)" />)}
          {part.ideas.map((i) => {
            const n = drawn.nodes[i.id]!
            const place = v.path?.indexOf(i.id) ?? -1
            return (
              <g key={i.id} transform={`translate(${n.x - NODE.w / 2} ${n.y - NODE.h / 2})`} className={`idea${i.id === chosen ? ' chosen' : ''}`} role="button" tabIndex={0} aria-pressed={i.id === chosen}
                aria-label={`${i.label}, ${LEVEL[i.state ?? 'new']}${i.due ? ', due for a check' : ''}${place >= 0 ? `, number ${place + 1} on your path` : ''}`}
                onClick={() => setChosen(i.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(i.id) } }}>
                <title>{i.label}</title>
                <rect className="part-box" width={NODE.w} height={NODE.h} rx={8} />
                {i.state && <Level state={i.state} x={small ? 6 : 10} y={small ? 19 : 17} />}
                <Label text={i.label} max={small ? (i.state ? 11 : 13) : i.state ? 18 : 20} x={small ? (i.state ? 21 : 8) : i.state ? 30 : 12} y={small ? 31 : 29} />
              </g>
            )
          })}
        </svg>
      </div>
      {v.ideas.some((i) => i.state) && <p className="key levels">{(['new', 'learning', 'practised', 'proven'] as const).map((s) => <span key={s}><svg width="12" height="16" aria-hidden="true"><Level state={s} x={1} y={1} /></svg>{LEVEL[s]}</span>)}</p>}
      <div className={v.ideas.some((i) => i.note) || saved ? 'about' : 'about short'} aria-live="polite">
        <Text as="h2">{idea.label}</Text>
        {idea.note && <Text>{idea.note}</Text>}
        {idea.due && <p className="truth">Due for a quick check</p>}
        {sent && <p className="copy">{sent}</p>}
        <div className="row-buttons">
          {saved && <button className="soft" onClick={async () => { const words = `Teach me ${idea.label}.`; if (!(await say(words))) setSent(`Say this in the chat: ${words}`) }}>Teach me this</button>}
          {next(-1) && <button className="quiet" onClick={() => setChosen(next(-1)!)}>Previous on path</button>}
          {next(1) && <button className="quiet" onClick={() => setChosen(next(1)!)}>Next on path</button>}
          {big ? <>
            <button className="quiet" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z * 1.25))}>+</button>
            <button className="quiet" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, z / 1.25))}>−</button>
            <button className="quiet" onClick={() => { setZoom(1); void fullscreen(false) }}>Close map</button>
          </> : !whole && <button className="quiet" onClick={() => void fullscreen(true)}>Whole map</button>}
        </div>
      </div>
    </div>
  )
}
