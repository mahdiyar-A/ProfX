/** Small pieces shared by the visuals. */
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { Guess } from '../shared/lesson.ts'
import { tell } from './host.ts'
import { number, rich, Text } from './text.tsx'

/** What the teacher asked the visual to do from the chat. */
export type Cue = { id: string; frame?: number | undefined; set?: Record<string, number> | undefined }
export type VisualProps<T> = { v: T; cue?: Cue | undefined; onDone: () => void }

/** Drawings are laid out for the real width, so labels keep their size on every screen. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(560)
  useEffect(() => {
    if (!ref.current) return
    const watch = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e!.contentRect.width))))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [])
  return [ref, width]
}

export function Slider(p: { label: string; unit?: string | undefined; min: number; max: number; step?: number | undefined; value: number; onStart: () => void; onChange: (n: number) => void }) {
  const id = useId()
  const step = p.step ?? niceStep((p.max - p.min) / 100)
  return (
    <div className="slider">
      <label htmlFor={id}>{p.label}</label>
      <output htmlFor={id}>{number(p.value, p.unit)}</output>
      <input id={id} type="range" dir="ltr" min={p.min} max={p.max} step={step} value={p.value} aria-valuetext={number(p.value, p.unit)}
        style={{ '--at': `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as React.CSSProperties}
        onPointerDown={p.onStart} onKeyDown={(e) => !e.repeat && p.onStart()} onChange={(e) => p.onChange(e.target.valueAsNumber)} />
    </div>
  )
}
export const niceStep = (rough: number) => {
  const power = 10 ** Math.floor(Math.log10(rough))
  const lead = rough / power
  return Number(((lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power).toPrecision(1))
}

/** A target the student reaches by moving things. Once reached it stays reached. */
export function useGoal(met: boolean, onDone: () => void): boolean {
  const [reached, setReached] = useState(false)
  useEffect(() => {
    if (met && !reached) { setReached(true); onDone(); tell('On the ProfX screen the student reached the goal of the visual by moving it.') }
  }, [met, reached, onDone])
  return reached
}
export function Goal({ say, found, reached }: { say: string; found?: string | undefined; reached: boolean }) {
  return <p className={reached ? 'goal reached' : 'goal'} aria-live="polite"><b>{reached ? 'You found it: ' : 'Try this: '}</b>{rich((reached && found) || say)}</p>
}

/** Options for a prediction or a choice. Real radio buttons, so arrows and screen readers work. */
export function GuessPanel({ guess, onPick }: { guess: Guess; onPick: (i: number) => void }) {
  return (
    <div className="guess" role="group" aria-label="Your prediction">
      <Text className="ask-small">{guess.ask}</Text>
      <div className="options row">
        {guess.options.map((o, i) => <button key={i} className="option" onClick={() => onPick(i)}><Text as="span">{o}</Text></button>)}
      </div>
    </div>
  )
}

type Frame = { say: string; guess?: Guess | undefined }
/** Moves through the frames of a visual. Before a frame with a prediction, the student commits first. */
export function useFrames<F extends Frame>(frames: F[], cue: Cue | undefined, onDone: () => void) {
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<Record<number, number>>({})
  const go = useCallback((i: number) => {
    const to = Math.max(0, Math.min(frames.length - 1, i))
    setAt(to)
    if (to === frames.length - 1) onDone()
  }, [frames.length, onDone])
  useEffect(() => { if (cue?.frame !== undefined) go(cue.frame) }, [cue?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (frames.length === 1) onDone() }, [frames.length, onDone])

  // A guess on the very first frame is asked before that frame is explained.
  const waiting = at === 0 && frames[0]!.guess && picked[0] === undefined ? 0 : at + 1 < frames.length && frames[at + 1]!.guess && picked[at + 1] === undefined ? at + 1 : undefined
  const guess = waiting === undefined ? undefined : frames[waiting]!.guess
  const frame = frames[at]!
  const mine = frame.guess && picked[at] !== undefined ? { right: picked[at] === frame.guess.right, text: frame.guess.options[picked[at]!]!, because: frame.guess.because } : undefined

  const controls = (
    <div className="frames">
      <div aria-live="polite">
        {mine && <p className="told"><span className="mine">You said {mine.text}.</span> {mine.right ? 'Yes.' : <>It is <b className="truth">{frame.guess!.options[frame.guess!.right]}</b>.</>} {mine.because}</p>}
        {!(waiting === 0) && <Text>{frame.say}</Text>}
      </div>
      {guess ? (
        <GuessPanel guess={guess} onPick={(i) => { tell(`On the ProfX screen the student predicted "${guess.options[i]}", which is ${i === guess.right ? 'right' : `wrong. It is "${guess.options[guess.right]}"`}. The question was: ${guess.ask}`); setPicked((p) => ({ ...p, [waiting!]: i })); go(waiting!) }} />
      ) : null}
      {frames.length > 1 && (
        <div className="stepper">
          <button className="quiet" onClick={() => go(at - 1)} disabled={at === 0}>Back</button>
          <span className="count">{at + 1} of {frames.length}</span>
          <button className="soft" onClick={() => go(at + 1)} disabled={at === frames.length - 1 || !!guess}>Next</button>
        </div>
      )}
    </div>
  )
  return { at, frame, before: at > 0 ? frames[at - 1] : undefined, controls }
}
