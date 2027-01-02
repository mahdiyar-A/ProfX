/** One question from first look to the reason behind the answer. Holds the rules for hints, second tries and the way out. */
import { useEffect, useRef, useState } from 'react'
import type { Question, Step } from '../shared/lesson.ts'
import { score, type Result } from '../shared/score.ts'
import { AnswerView, answerText, finished, Slot } from './answers.tsx'
import { rich, Text } from './text.tsx'

export type Confidence = 1 | 2 | 3
export type Try = { attempt: string; question: string; response: unknown; confidence?: Confidence; hints: number; helped: boolean; /** From seeing it to answering it. */ seconds: number; result: Result }
/** What is known about a question, from this visit or an earlier one. */
export type Known = { result: Result; helped: boolean; over: boolean; waiting?: boolean; unsent?: boolean; confidence?: Confidence; /** What they answered last. */ given?: unknown }

const SURE: [Confidence, string][] = [[1, 'Guessing'], [2, 'Fairly sure'], [3, 'Certain']]
const TITLE = { right: 'Right.', partly: 'Partly right.', wrong: 'Not yet.', ungraded: '' }

type Props = {
  q: Question
  kind: Step['kind']
  known: Known | undefined
  /** In an exam nothing is given away until the end. */
  exam: boolean
  helped: boolean
  onTry: (t: Try) => void
  /** The question is finished here, also when the student gave up on it. */
  onOver: () => void
  onStuck?: (() => void) | undefined
  /** Hints opened on an earlier visit. They stay open and stay counted. */
  used?: number | undefined
  onHint?: ((count: number) => void) | undefined
  /** An older card: it can be read, and answers go on the newest one. */
  closed?: boolean | undefined
}

/** Answers not sent yet, so a look at another step does not lose what was typed. */
const drafts = new Map<string, unknown>()
const opened = new Map<string, number>()

export function QuestionView({ q, kind, known, exam, helped, onTry, onOver, onStuck, used = 0, onHint, closed = false }: Props) {
  const [draft, setDraft] = useState<unknown>(() => drafts.get(q.id!))
  const setValue = (v: unknown) => { drafts.set(q.id!, v); setDraft(v) }
  const [hints, setShownHints] = useState(() => Math.min(q.hints.length, Math.max(used, opened.get(q.id!) ?? 0)))
  const setHints = (n: number) => { opened.set(q.id!, n); setShownHints(n); onHint?.(n) }
  const [tries, setTries] = useState<Try[]>([])
  const [checked, setChecked] = useState(false)
  const [note, setNote] = useState('')
  const [shown, setShown] = useState(false)
  const [model, setModel] = useState(false)
  const seen = useRef(Date.now())
  const last = tries.at(-1)
  // Answered on an earlier visit, or typed in the chat while this card was open.
  const value = !last && (known?.over || known?.waiting) ? known.given : draft
  const a = q.answer
  const own = a.type === 'explain'
  // One honest attempt when it is a check or a prediction. While practising, wrong is a reason to go again.
  const again = kind === 'try' && !exam
  const over = shown || known?.over || (!!last && (last.result === 'right' || !again || tries.length >= 3))
  const locked = checked || over || closed
  useEffect(() => { if (over && !known?.over && !own) onOver() }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  const feedback = useRef<HTMLDivElement>(null)
  // The pressed button is gone after checking, so a keyboard user continues from the answer.
  useEffect(() => { if (tries.length) feedback.current?.focus({ preventScroll: true }) }, [tries.length])
  const reveal = over && !exam && !own
  const mark = last && !own ? score(q, last.response) : undefined
  // Next to a right answer in a slot, the answer again is noise.
  const corrected = reveal && mark?.result !== 'right'
  const ready = finished(a, value)

  const check = (confidence?: Confidence) => {
    const m = own ? { result: 'ungraded' as const, say: undefined } : score(q, value)
    if (!own && m.result === 'ungraded') return setNote(m.say ?? 'Finish your answer first.')
    setNote('')
    const t: Try = { attempt: crypto.randomUUID(), question: q.id!, response: value, hints, helped: helped || tries.length > 0 || !!known, seconds: Math.min(86_400, Math.max(0, Math.round((Date.now() - seen.current) / 1000))), result: m.result, ...(confidence && { confidence }) }
    setTries((all) => [...all, t])
    setChecked(true)
    onTry(t)
  }
  const asksSure = kind === 'check' && !own
  const inline = a.type === 'blank' && q.ask.includes('___')
  const [head, ...tail] = q.ask.split('___')

  return (
    <section className="question">
      <div className="ask" dir="auto">
        {inline ? <>{rich(head!)}<Slot q={q} value={value} set={setValue} locked={locked} reveal={corrected} enter={() => (asksSure ? undefined : check())} numeric={false} />{rich(tail.join('…'))}</> : rich(q.ask)}
      </div>
      <AnswerView q={q} a={a} value={value} set={(v) => { setValue(v); setNote('') }} locked={locked} reveal={a.type === 'number' || a.type === 'blank' ? corrected : reveal} enter={() => { if (!asksSure) check() }} />
      {hints > 0 && !over && <ol className="hints" aria-live="polite">{q.hints.slice(0, hints).map((h, i) => <Text key={i} as="li">{h}</Text>)}</ol>}
      {note && <p className="note" role="alert">{note}</p>}

      <div ref={feedback} tabIndex={-1} className="feedback" aria-live="polite">
        {exam && (last || known) && <p className="quiet-text">Saved. You see how it went at the end.</p>}
        {!exam && own && (last || known?.waiting) && !known?.over && <p>{known?.unsent ? 'Now say in the chat: check my answer.' : 'Sent. Your teacher reads it in the chat and replies there.'}</p>}
        {!exam && own && known?.over && <Verdict result={known.result}>{known.result === 'right' || model ? <Text>{q.because}</Text> : <><p>Your teacher says in the chat what is still missing. Try it once more in your own words first.</p>{!closed && <button className="quiet" onClick={() => setModel(true)}>Show a model answer</button>}</>}</Verdict>}
        {!exam && !own && over && (
          <Verdict result={shown ? 'ungraded' : (mark?.result ?? known!.result)}>
            {mark?.say && <Text>{mark.say}</Text>}
            {mark?.result !== 'right' && !['choice', 'many', 'spot', 'number', 'blank'].includes(a.type) && <Text className="truth-line">{`Answer: ${answerText(q)}`}</Text>}
            <Text>{q.because}</Text>
            {last?.confidence === 3 && mark?.result === 'wrong' && <p className="quiet-text">You were certain, so this one is worth remembering. It comes back soon.</p>}
            {last?.confidence === 1 && mark?.result === 'right' && <p className="quiet-text">You called it a guess, so it will be asked once more.</p>}
          </Verdict>
        )}
        {!exam && !own && !over && checked && mark && <Verdict result={mark.result}>{mark.say ? <Text>{mark.say}</Text> : <p>{q.hints[hints] ? 'Take a hint, or look at it again.' : 'Look at it again.'}</p>}</Verdict>}
      </div>

      {!closed && !over && !(own && (last || known?.waiting)) && !(exam && known) && (
        <div className="actions">
          {checked ? (
            <>
              <button className="quiet" onClick={() => { if (onStuck) onStuck(); else setShown(true) }}>{onStuck ? 'Show it another way' : 'Show the answer'}</button>
              <button className="main" onClick={() => { setChecked(false); seen.current = Date.now(); if (hints < q.hints.length) setHints(hints + 1) }}>{hints < q.hints.length ? 'Hint and try again' : 'Try again'}</button>
            </>
          ) : asksSure ? (
            <div className="sure" role="group" aria-label="How sure are you? This also checks your answer">
              <span>How sure are you?</span>
              {SURE.map(([n, label]) => <button key={n} className="main" disabled={!ready} onClick={() => check(n)}>{label}</button>)}
            </div>
          ) : (
            <>
              {again && hints < q.hints.length && <button className="quiet" onClick={() => setHints(hints + 1)}>Hint</button>}
              <button className="main" disabled={!ready} onClick={() => check()}>{own ? 'Send to my teacher' : 'Check'}</button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

function Verdict({ result, children }: { result: Result; children: React.ReactNode }) {
  return <div className={`verdict ${result}`}>{TITLE[result] && <strong>{TITLE[result]}</strong>}{children}</div>
}
