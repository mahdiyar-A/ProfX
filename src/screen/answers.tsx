/** The eight ways to answer. Each one hands up a response that `score` understands, or undefined while it is unfinished. */
import { useId, useMemo, useRef } from 'react'
import type { Answer, Question } from '../shared/lesson.ts'
import { formula } from '../shared/math.ts'
import { number, Text } from './text.tsx'

export type AnswerProps<T extends Answer['type'] = Answer['type']> = {
  q: Question
  a: Extract<Answer, { type: T }>
  value: unknown
  set: (value: unknown) => void
  /** Checked: the answer is locked and shown beside the result. */
  locked: boolean
  /** Only once the right answer may be seen. */
  reveal: boolean
  enter: () => void
}

/** The same mixed order every time a question is drawn, so nothing jumps after a reload. */
export function shuffled(count: number, seed: string): number[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619)
  const random = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^= h >>> 16) >>> 0) / 4294967296 }
  const out = Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!] }
  return out
}
/** Never shows the finished order by accident. */
export function mixed(count: number, seed: string): number[] {
  const s = shuffled(count, seed)
  return s.every((n, i) => n === i) ? [...s.slice(1), s[0]!] : s
}

/** The right answer in words, for the result line and for screen readers. */
export function answerText(q: Question): string {
  const a = q.answer
  switch (a.type) {
    case 'choice':
    case 'many': return a.options.filter((o) => o.right).map((o) => o.text).join('; ')
    case 'number': return number(formula(a.value).at({}), a.unit)
    case 'blank': return a.accept[0]!
    case 'order': return a.items.join(' → ')
    case 'sort': return a.groups.map((g, i) => `${g}: ${a.items.filter((x) => x.group === i).map((x) => x.text).join(', ')}`).join('. ')
    case 'spot': return `"${a.lines[a.wrong]}" should be "${a.fix}"`
    case 'explain': return a.points.join(' ')
  }
}

function Pick({ q, a, value, set, locked, reveal }: AnswerProps<'choice' | 'many'>) {
  const name = useId()
  const order = useMemo(() => shuffled(a.options.length, q.id ?? q.ask), [a, q])
  const chosen = (i: number) => (Array.isArray(value) ? value.includes(i) : value === i)
  const toggle = (i: number) => {
    if (a.type === 'choice') return set(i)
    const now = (value as number[] | undefined) ?? []
    const next = now.includes(i) ? now.filter((n) => n !== i) : [...now, i]
    set(next.length ? next : undefined)
  }
  return (
    <fieldset className="options" disabled={locked}>
      <legend className="hidden">{a.type === 'many' ? 'Choose all that apply' : 'Choose one'}</legend>
      {order.map((i) => {
        const o = a.options[i]!
        const truth = reveal && o.right
        return (
          <label key={i} className={`option${chosen(i) ? ' mine' : ''}${truth ? ' truth' : ''}`}>
            <input type={a.type === 'many' ? 'checkbox' : 'radio'} name={name} checked={chosen(i)} onChange={() => toggle(i)} />
            <Text as="span">{o.text}</Text>
            {truth && <span className="tag">Answer</span>}
          </label>
        )
      })}
    </fieldset>
  )
}

/** The unknown is an empty slot marked x. It fills with what the student writes, and later with the result beside it. */
export function Slot({ q, value, set, locked, reveal, enter, numeric }: { q: Question; value: unknown; set: (v: unknown) => void; locked: boolean; reveal: boolean; enter: () => void; numeric: boolean }) {
  const text = (value as string | undefined) ?? ''
  const unit = q.answer.type === 'number' ? q.answer.unit : undefined
  return (
    <span className="slot-line">
      <input className="slot" dir="auto" value={text} disabled={locked} placeholder="x" aria-label="Your answer" autoComplete="off" autoCapitalize="off" spellCheck={false}
        {...(numeric && { inputMode: 'text' as const })} size={Math.max(numeric ? 6 : 10, Math.min(28, text.length + 1))}
        onChange={(e) => set(e.target.value || undefined)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) enter() }} />
      {unit && <span className="unit">{unit}</span>}
      {reveal && <span className="slot truth"><span className="hidden">The answer is </span>{answerText(q)}</span>}
    </span>
  )
}

function Order({ q, a, value, set, locked }: AnswerProps<'order'>) {
  const pool = useMemo(() => mixed(a.items.length, q.id ?? q.ask), [a, q])
  const placed = (value as number[] | undefined) ?? []
  const box = useRef<HTMLDivElement>(null)
  const change = (next: number[]) => {
    set(next.length ? next : undefined)
    // The pressed button moves away, so focus goes to the next one still to place.
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('.options button, .placed li:last-child button')?.focus())
  }
  return (
    <div ref={box} className="order">
      <ol className="placed" aria-label="Your order">
        {a.items.map((_, at) => placed[at] === undefined
          ? <li key={at} className="empty"><span className="place">{at + 1}</span></li>
          : <li key={at}><button className="option mine" disabled={locked} aria-label={`${at + 1}: ${a.items[placed[at]!]}. Take back`} onClick={() => change(placed.filter((n) => n !== placed[at]))}><span className="place">{at + 1}</span><Text as="span">{a.items[placed[at]!]!}</Text></button></li>)}
      </ol>
      {placed.length < a.items.length && (
        <div className="options" role="group" aria-label="Tap in order">
          {pool.filter((i) => !placed.includes(i)).map((i) => <button key={i} className="option" disabled={locked} onClick={() => change([...placed, i])}><Text as="span">{a.items[i]!}</Text></button>)}
        </div>
      )}
    </div>
  )
}

function Sort({ q, a, value, set, locked, reveal }: AnswerProps<'sort'>) {
  const name = useId()
  const order = useMemo(() => shuffled(a.items.length, q.id ?? q.ask), [a, q])
  const mine = (value as (number | undefined)[] | undefined) ?? []
  return (
    <div className="sort">
      {order.map((i) => (
        <fieldset key={i} disabled={locked}>
          <legend><Text as="span">{a.items[i]!.text}</Text></legend>
          <div>
            {a.groups.map((g, k) => (
              <label key={k} className={`option${mine[i] === k ? ' mine' : ''}${reveal && a.items[i]!.group === k ? ' truth' : ''}`}>
                <input type="radio" name={`${name}-${i}`} checked={mine[i] === k} onChange={() => set(Array.from({ length: a.items.length }, (_, n) => (n === i ? k : mine[n])))} />
                <Text as="span">{g}</Text>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

function Spot({ a, value, set, locked, reveal }: AnswerProps<'spot'>) {
  const name = useId()
  return (
    <fieldset className="options lines" disabled={locked}>
      <legend className="hidden">Choose the line that is wrong</legend>
      {a.lines.map((l, i) => (
        <label key={i} className={`option${value === i ? ' mine' : ''}${reveal && i === a.wrong ? ' truth' : ''}`}>
          <input type="radio" name={name} checked={value === i} onChange={() => set(i)} />
          <span className="place">{i + 1}</span><Text as="span">{l}</Text>
          {reveal && i === a.wrong && <Text as="span" className="tag">{`Should be ${a.fix}`}</Text>}
        </label>
      ))}
    </fieldset>
  )
}

export function AnswerView(p: AnswerProps) {
  const a = p.a
  switch (a.type) {
    case 'choice':
    case 'many': return <Pick {...p} a={a} />
    case 'number': return <Slot {...p} numeric />
    case 'blank': return p.q.ask.includes('___') ? null : <Slot {...p} numeric={false} />
    case 'order': return <Order {...p} a={a} />
    case 'sort': return <Sort {...p} a={a} />
    case 'spot': return <Spot {...p} a={a} />
    case 'explain': return <textarea dir="auto" rows={4} value={(p.value as string | undefined) ?? ''} disabled={p.locked} maxLength={4000} placeholder="Say it the way you would to a friend" aria-label="Your answer" onChange={(e) => p.set(e.target.value || undefined)} />
  }
}

export function finished(a: Answer, value: unknown): boolean {
  if (value === undefined) return false
  if (a.type === 'order') return (value as number[]).length === a.items.length
  if (a.type === 'sort') return a.items.every((_, i) => (value as (number | undefined)[])[i] !== undefined)
  return typeof value !== 'string' || !!value.trim()
}
