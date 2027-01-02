/** Visuals that hold still: a comparison, a timeline and a page from the student's own file. */
import { useEffect, useState } from 'react'
import type { VisualOf } from '../../shared/lesson.ts'
import { place, type Line } from '../../shared/material.ts'
import { plain } from '../../shared/words.ts'
import { call } from '../host.ts'
import { type VisualProps } from '../parts.tsx'
import { Text } from '../text.tsx'

export function Compare({ v, onDone }: VisualProps<VisualOf<'compare'>>) {
  const [open, setOpen] = useState<Set<number>>(new Set())
  const hidden = v.rows.flatMap((r, i) => (r.hide && !open.has(i) ? [i] : []))
  useEffect(() => { if (!hidden.length) onDone() }, [hidden.length, onDone])
  return (
    <>
      <table className="compare">
        <thead><tr><td />{v.columns.map((c) => <th key={c} scope="col"><Text as="span">{c}</Text></th>)}</tr></thead>
        <tbody>
          {v.rows.map((r, i) => (
            <tr key={i}>
              <th scope="row"><Text as="span">{r.label}</Text></th>
              {hidden.includes(i)
                ? <td colSpan={v.columns.length} className="covered"><button className="soft" onClick={() => setOpen((o) => new Set(o).add(i))}>Say it first, then open</button></td>
                : r.cells.map((c, k) => <td key={k} data-column={v.columns[k]} className={r.hide ? 'truth-cell' : undefined}><Text as="span">{c}</Text></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** Reads a year out of "1929", "March 1933" or "44 BC", so the gaps can be true to time. */
export function year(when: string): number | undefined {
  const bc = /(\d+)\s*(BCE?|v\. ?Chr)/i.exec(when)
  if (bc) return -Number(bc[1])
  const found = /\b(\d{3,4})\b/.exec(when)
  return found ? Number(found[1]) : undefined
}

export function Timeline({ v, onDone }: VisualProps<VisualOf<'timeline'>>) {
  useEffect(onDone, [onDone])
  const years = v.events.map((e) => year(e.when))
  const gaps = years.slice(1).map((y, i) => (y !== undefined && years[i] !== undefined ? Math.max(0, y - years[i]!) : undefined))
  const real = gaps.every((g) => g !== undefined) && Math.max(...(gaps as number[])) > 0
  const largest = Math.max(1, ...gaps.map((g) => g ?? 0))
  return (
    <ol className="timeline">
      {v.events.map((e, i) => (
        <li key={i} style={{ marginTop: i ? (real ? 10 + (gaps[i - 1]! / largest) * 54 : 16) : 0 }}>
          <span className="when">{e.when}</span>
          <div><Text className="event">{e.label}</Text>{e.note && <Text className="note">{e.note}</Text>}</div>
        </li>
      ))}
    </ol>
  )
}

type Loaded = { n: number; lines: Line[]; image?: string }
const squash = (s: string) => plain(s).replace(/[^\p{L}\p{N}]+/gu, '')

/** Which lines hold the marked words. A quote often runs over several lines. */
export function markedLines(lines: Line[], marks: string[]): Set<number> {
  const out = new Set<number>()
  let all = ''
  const owner: number[] = []
  lines.forEach((l, i) => { for (const ch of squash(l.text)) { all += ch; owner.push(i) } })
  for (const m of marks) {
    const want = squash(m)
    const at = want ? all.indexOf(want) : -1
    if (at >= 0) for (let i = at; i < at + want.length; i++) out.add(owner[i]!)
  }
  return out
}

export function PageView({ v, lesson, onDone }: VisualProps<VisualOf<'page'>> & { lesson: string }) {
  const [page, setPage] = useState<Loaded | string>()
  const [whole, setWhole] = useState(false)
  useEffect(onDone, [onDone])
  useEffect(() => {
    let live = true
    call<Loaded>('get_page', { lesson, file: v.file, page: v.page }).then((p) => live && setPage(p), () => live && setPage('This page could not be opened.'))
    return () => { live = false }
  }, [lesson, v.file, v.page])

  const first = typeof page === 'object' ? [...markedLines(page.lines, v.marks)][0] ?? 0 : undefined
  const caption = <p className="caption">{v.file}, {place({ page: v.page, at: first === undefined ? undefined : (page as Loaded).lines[first]?.at })}</p>
  if (typeof page === 'string') return <>{caption}<p>{page}</p>{v.marks.map((m) => <blockquote key={m}>{m}</blockquote>)}</>
  if (!page) return <>{caption}<div className="page-wait" aria-busy="true" /></>
  const marked = markedLines(page.lines, v.marks)
  const boxes = [...marked].flatMap((i) => (page.lines[i]!.box ? [page.lines[i]!.box!] : []))
  if (page.image && (boxes.length || !v.marks.length)) {
    // The words and what is around them, large enough to read. The whole page is one tap away.
    const top = boxes.length ? Math.max(0, Math.min(...boxes.map((b) => b[1])) - 0.1) : 0
    const bottom = boxes.length ? Math.min(1, Math.max(...boxes.map((b) => b[1] + b[3])) + 0.1) : 1
    return (
      <>
        {caption}
        <PageImage src={page.image} boxes={boxes} top={whole ? 0 : top} bottom={whole ? 1 : bottom} alt={page.lines.map((l) => l.text).join(' ').slice(0, 1500)} />
        {(top > 0 || bottom < 1) && <button className="quiet" onClick={() => setWhole(!whole)}>{whole ? 'Show only this part' : 'Show the whole page'}</button>}
      </>
    )
  }
  const near = whole || !marked.size ? page.lines.map((_, i) => i) : page.lines.map((_, i) => i).filter((i) => [...marked].some((m) => Math.abs(m - i) <= 3))
  return (
    <>
      {caption}
      <div className="page-text" dir="auto" tabIndex={0}>{near.slice(0, whole ? 400 : 24).map((i) => <p key={i}>{marked.has(i) ? <mark>{page.lines[i]!.text}</mark> : page.lines[i]!.text}</p>)}</div>
      {(near.length < page.lines.length || page.lines.length > 24) && <button className="quiet" onClick={() => setWhole(!whole)}>{whole ? 'Show less' : 'Show the whole page'}</button>}
    </>
  )
}

function PageImage(p: { src: string; boxes: [number, number, number, number][]; top: number; bottom: number; alt: string }) {
  const [ratio, setRatio] = useState(1.3)
  const share = p.bottom - p.top
  return (
    <div className="page-image" style={{ aspectRatio: `1 / ${ratio * share}` }}>
      <div style={{ transform: `translateY(${-p.top * 100}%)`, aspectRatio: `1 / ${ratio}` }}>
        <img src={p.src} alt={p.alt} onLoad={(e) => setRatio(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)} />
        {p.boxes.map((b, i) => <i key={i} style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} />)}
      </div>
    </div>
  )
}
