/** The lesson screen. Fetches the lesson, walks through it one step at a time and reports every answer. */
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Lesson, Source, Step } from '../shared/lesson.ts'
import { place } from '../shared/material.ts'
import type { Result } from '../shared/score.ts'
import { call, canDownload, connect, download, fullscreen, insist, read, say, tell } from './host.ts'
import { Listen } from './listen.tsx'
import { QuestionView, type Known, type Try } from './question.tsx'
import { Language, Text } from './text.tsx'
import { VisualView } from './visuals/index.tsx'
import './theme.css'

type Open = Lesson & { cards?: { id: string; from: string }[]; ideas: { id: string; name: string }[]; cue?: { id: string; step?: string; frame?: number; set?: Record<string, number>; say?: string }; waiting: { question: string; answer?: string }[]; place?: string; hinted?: Record<string, number>; handedIn?: boolean }
/** One of their lessons. The id is only there on their own computer. */
type Line = { id?: string; title: string; course: string; state: 'open' | 'teacher' | 'done'; answered: number; of: number; kept: boolean; sheet: boolean; read: boolean }
type Fetched = { shelf?: Line[]; rev: number; lesson?: Open; done?: { question: string; result: Result; helped: boolean; answer?: string; confidence?: 1 | 2 | 3 }[] }
type Answered = { /** Why the next thing comes next, when something new starts. */ next?: string; mark: { result: Result }; level?: string; due?: string; trace?: Trace }
type Trace = { from: string; to: string; level: 'new' | 'learning' | 'practised' | 'proven' }

/** Hebrew, Arabic, Persian and Urdu lessons are laid out from the right. */
const direction = (l: Lesson) => (/[\u0590-\u08ff]/.test(l.title + (l.steps[0]?.say ?? '')) ? 'rtl' : 'ltr')

const TESTS: Lesson['purpose'][] = ['quiz', 'exam']

/** What this card shows. Each slide has a card of its own, and only the newest one takes answers. A card that cannot tell shows everything and stays open: the server counts an answer once. */
function onCard(l: Open, card: string | undefined): { old: boolean; steps: Step[] } {
  const cards = l.cards ?? []
  if (!card || !cards.length) return { old: false, steps: l.steps }
  const mine = cards.findIndex((c) => c.id === card)
  const old = mine !== cards.length - 1
  // When the lesson is closed, its last card shows how all of it went.
  if (mine < 0 || (!old && l.complete)) return { old, steps: l.steps }
  const place = (from: string) => l.steps.findIndex((s) => s.id === from)
  const start = Math.max(0, place(cards[mine]!.from))
  return { old, steps: l.steps.slice(start, cards.slice(mine + 1).map((c) => place(c.from)).find((p) => p > start)) }
}

const questionsOf = (s: Step) => [s.question, s.rescue?.question].filter((q) => q !== undefined)

/** Asks for the lesson now, soon again while something is expected, and rarely after that. Stops when nobody is looking. */
function useLesson(id: string | undefined, card: string | undefined) {
  const [lesson, setLesson] = useState<Open>()
  const [known, setKnown] = useState<Record<string, Known>>({})
  const [shelf, setShelf] = useState<Line[]>()
  const [problem, setProblem] = useState<string>()
  const rev = useRef<number>(undefined)
  const busyUntil = useRef(0)
  const lastTouch = useRef(Date.now())
  const expectNews = useCallback(() => { busyUntil.current = Date.now() + 90_000; lastTouch.current = Date.now() }, [])

  useEffect(() => {
    if (!id) return
    let timer = 0
    let stopped = false
    let pending = true
    let over = false
    const touch = () => { lastTouch.current = Date.now() }
    const look = async () => {
      try {
        const r = await call<Fetched>('get_lesson', { lesson: id, ...(rev.current !== undefined && { have: rev.current }) })
        if (stopped) return
        setProblem(undefined)
        rev.current = r.rev
        if (r.lesson) {
          pending = (!r.lesson.complete && TESTS.includes(r.lesson.purpose)) || r.lesson.waiting.length > 0
          // Nothing changes on an older card any more.
          over = onCard(r.lesson, card).old
          setLesson(r.lesson)
          setShelf(r.shelf)
          setKnown((old) => merge(old, r.lesson!, r.done ?? []))
        }
      } catch (error) {
        if (!stopped && rev.current === undefined) setProblem(error instanceof Error ? error.message : 'The lesson could not be opened.')
      }
      if (!stopped && !over) timer = window.setTimeout(next, pending || Date.now() < busyUntil.current ? 2000 : 10_000)
    }
    const next = () => { if (document.hidden || Date.now() - lastTouch.current > 600_000) timer = window.setTimeout(next, 5000); else void look() }
    void look()
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, touch, { passive: true })
    // Leaving this screen usually means typing in the chat, and the teacher may answer by changing the lesson.
    window.addEventListener('blur', expectNews)
    return () => { stopped = true; window.removeEventListener('blur', expectNews); clearTimeout(timer); for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, touch) }
  }, [id, card, expectNews])
  return { lesson, shelf, known, setKnown, problem, expectNews }
}

/** Joins the saved answers with what this screen already knows. Several tries at one question count as one that needed help. */
function merge(old: Record<string, Known>, lesson: Open, done: NonNullable<Fetched['done']>): Record<string, Known> {
  const out = { ...old }
  const saved = Map.groupBy(done, (d) => d.question)
  for (const [question, tries] of saved) {
    if (out[question] && !out[question].waiting) continue
    const last = tries.at(-1)!
    const step = lesson.steps.find((s) => questionsOf(s).some((q) => q.id === question))
    const own = step?.question?.id === question && step.question.answer.type === 'explain'
    out[question] = { given: own ? last.answer : parsed(last.answer), result: last.result, helped: tries.length > 1 || last.helped, ...(tries[0]!.confidence && { confidence: tries[0]!.confidence }), over: last.result === 'right' || step?.kind !== 'try' || step.rescue?.question?.id === question || step.question?.answer.type === 'explain' }
  }
  for (const w of lesson.waiting) out[w.question] = { ...(out[w.question]?.unsent && { unsent: true }), result: 'ungraded', helped: false, over: false, waiting: true, given: w.answer }
  return out
}
/** A very long answer is saved shortened, and then it cannot be shown again. */
const parsed = (s = '') => { try { return JSON.parse(s) as unknown } catch { return undefined } }

/** A lesson opened from the list replaces it, and Back returns to a fresh list. */
function App({ id, card, big }: { id: string | undefined; card: string | undefined; big: boolean }) {
  const [inside, setInside] = useState<string>()
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (inside) back.current?.focus() }, [inside])
  return <>
    {inside && <button ref={back} className="quiet" onClick={() => setInside(undefined)}>Back to my lessons</button>}
    <Board key={inside ?? id} id={inside ?? id} card={inside ? undefined : card} big={big} onOpen={setInside} />
  </>
}

const standing = (l: Line) => l.sheet ? 'Cheat sheet' : l.state === 'teacher' ? 'With your teacher' : l.state === 'done' ? (l.kept ? 'Done, kept' : 'Done') : l.answered ? `${l.answered} of ${l.of} ${l.read ? 'read' : 'answered'}` : 'Not started'

function Shelf({ lines, onOpen }: { lines: Line[]; onOpen: (id: string) => void }) {
  const [told, setTold] = useState<string>()
  const open = async (l: Line) => {
    if (l.id) { tell(`The student opened "${l.title}" from their lessons (lesson ${l.id}).`); return onOpen(l.id) }
    const words = `Open my lesson "${l.title}" in ${l.course}.`
    setTold((await say(words)) ? 'Asked. It opens in the chat.' : `Say this in the chat: ${words}`)
  }
  return (
    <main className="shelf">
      <h1>My lessons</h1>
      {told && <p className="quiet-text" role="status">{told}</p>}
      {[...Map.groupBy(lines, (l) => l.course)].map(([course, list]) => (
        <section key={course}>
          <h2 dir="auto">{course}</h2>
          <ul>{[...list].sort((a, b) => Number(a.state === 'done') - Number(b.state === 'done')).map((l, i) => <li key={l.id ?? i}><button className="option" onClick={() => open(l)}><Text as="span">{l.title}</Text><span className="standing">{standing(l)}</span></button></li>)}</ul>
        </section>
      ))}
    </main>
  )
}

function Board({ id, card, big, onOpen }: { id: string | undefined; card: string | undefined; big: boolean; onOpen: (id: string) => void }) {
  const { lesson, shelf, known, setKnown, problem, expectNews } = useLesson(id, card)
  if (problem) return <Message text={`${problem} Ask your teacher in the chat to show the lesson again.`} />
  if (!lesson) return <Message text="Your lesson is on its way." wait />
  if (shelf) return <Shelf lines={shelf} onOpen={onOpen} />
  if (lesson.purpose === 'sheet' || (lesson.steps.length > 1 && lesson.steps.every((s) => s.kind === 'recap'))) return <Sheet lesson={lesson} big={big} />
  const code = /^[a-z]{2,3}(-[a-z0-9]+)*$/i.exec(lesson.language ?? '')?.[0]
  return <Language value={code}><Walk key={lesson.id} lesson={lesson} card={card} known={known} setKnown={setKnown} expectNews={expectNews} big={big} /></Language>
}

function Message({ text, wait = false }: { text: string; wait?: boolean }) {
  return <main className="message" aria-busy={wait}><p>{text}</p></main>
}

/** Things to keep, all on one page. */
function Sheet({ lesson, big }: { lesson: Open; big: boolean }) {
  return (
    <main className="sheet" dir={direction(lesson)}>
      <Listen lesson={lesson.id} language={lesson.language} />
      <Text as="h1">{lesson.title}</Text>
      {lesson.steps.map((s) => (
        <section key={s.id}>
          {s.title && <Text as="h2">{s.title}</Text>}
          <Text className="say">{s.say}</Text>
          <Lines step={s} all onDone={() => undefined} />
          {s.visual && <VisualView visual={s.visual} onDone={() => undefined} lesson={lesson.id} big={big} saved={false} />}
          <Sources list={s.sources} lesson={lesson.id} />
        </section>
      ))}
      <div className="foot"><span /><Download lesson={lesson} /></div>
    </main>
  )
}

/** The same page to keep: it prints cleanly, also to a PDF. Only where the chat can save a file. */
function Download({ lesson }: { lesson: Open }) {
  const [told, setTold] = useState<string>()
  if (!canDownload()) return null
  const get = async () => {
    const page = await call<{ name: string; html: string }>('get_print', { lesson: lesson.id }).catch(() => undefined)
    setTold(page && (await download(page.name, page.html)) ? 'Saved. Open it and print it, or print it to a PDF.' : 'That could not be saved. Ask for it in the chat.')
  }
  return told ? <p className="quiet-text" role="status">{told}</p> : <button className="soft" onClick={get}>Download</button>
}

function Walk({ lesson, card, known, setKnown, expectNews, big }: { lesson: Open; card: string | undefined; known: Record<string, Known>; setKnown: React.Dispatch<React.SetStateAction<Record<string, Known>>>; expectNews: () => void; big: boolean }) {
  const { old, steps } = onCard(lesson, card)
  const test = TESTS.includes(lesson.purpose)
  // More slides come, each on a card of its own, so this one ends with its last step and not with a result.
  const goesOn = !lesson.complete && !test && lesson.purpose !== 'read'
  const [begun, setBegun] = useState(false)
  const [played, setPlayed] = useState(false)
  const [next, setNext] = useState<string>()
  // Coming back opens the first question that is still open.
  const [here, setHere] = useState(() => { if (lesson.purpose === 'read') return steps.find((s) => s.id === lesson.place)?.id ?? steps[0]?.id; const last = steps.findLastIndex((s) => !!s.question && !!known[s.question.id!]); const open = steps.findIndex((s) => !!s.question && !known[s.question.id!]); return last < 0 ? steps[0]?.id : steps[open >= 0 && open < last ? open : last + 1]?.id ?? (old || goesOn ? steps.at(-1)?.id : undefined) })
  // Kept by id, so a step the teacher adds earlier does not push the student off the one they are on.
  const found = steps.findIndex((s) => s.id === here)
  const at = found < 0 ? steps.length : found
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [unsaved, setUnsaved] = useState(0)
  const [traces, setTraces] = useState<Record<string, Trace>>({})
  const top = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  // Coming back to answers already given matters more than an old pointer from the teacher.
  const oldCue = useRef(Object.keys(known).length ? lesson.cue?.id : undefined)
  const cue = lesson.cue && lesson.cue.id !== oldCue.current ? lesson.cue : undefined
  useEffect(() => { const i = cue?.step ? steps.findIndex((s) => s.id === cue.step) : -1; if (i >= 0) setHere(steps[i]!.id) }, [cue?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (moved.current) top.current?.focus({ preventScroll: false }) }, [at])
  // In something they read there are no answers to show how far they got, so the place itself is saved.
  const place = lesson.purpose !== 'read' ? undefined : found >= 0 ? here : lesson.complete ? 'end' : undefined
  useEffect(() => { if (place) insist(() => call('keep_place', { lesson: lesson.id, step: place })).catch(() => undefined) }, [place, lesson.id])
  const go = (i: number) => { moved.current = true; setHere(steps[i]?.id) }

  const save = (t: Try, step: Step) => {
    const own = questionsOf(step).find((q) => q.id === t.question)?.answer.type === 'explain'
    const over = !own && (t.result === 'right' || step.kind !== 'try' || t.question === step.rescue?.question?.id)
    setKnown((k) => ({ ...k, [t.question]: { result: t.result, helped: t.helped || t.hints > 0, over, given: t.response, ...(t.confidence && { confidence: t.confidence }), ...(own && { waiting: true }) } }))
    const { result, ...sent } = t
    setUnsaved((n) => n + 1)
    setPlayed(true)
    insist(() => call<Answered>('answer', { lesson: lesson.id, ...sent })).then((r) => { setUnsaved((n) => n - 1); setNext(r.next); if (r.trace) setTraces((all) => ({ ...all, [t.question]: r.trace! })) }, () => undefined)
    if (own) {
      void say(`I answered "${lesson.title}" in my own words: ${String(t.response)}\n\n(ProfX lesson ${lesson.id}, question ${t.question})`).then((ok) => { if (!ok) setKnown((k) => ({ ...k, [t.question]: { ...k[t.question]!, unsent: true } })) })
      expectNews()
    } else if (lesson.purpose !== 'exam') tell(`ProfX lesson ${lesson.id}: the student got question ${t.question} ${result}${t.confidence === 3 ? ', and was certain' : ''}.`)
  }

  const step = steps[at]
  const open = steps.filter((s) => s.question && !known[s.question.id!]).length
  if (test && !old && !begun && open > 0 && !lesson.handedIn) return <Start lesson={lesson} open={open} onStart={() => { setBegun(true); void fullscreen(true) }} />
  const single = steps.length === 1 && !steps[0]!.question && lesson.purpose !== 'read'
  return (
    <main className={`lesson ${lesson.purpose}`} dir={direction(lesson)}>
      <div ref={top} tabIndex={-1} className="top">
        {at === 0 && !single && steps[0] === lesson.steps[0] && <header><Text as="h1">{lesson.title}</Text>{lesson.why && <Text className="why">{lesson.why}</Text>}</header>}
        <div role="status">{cue?.say && (!cue.step || cue.step === step?.id) && <Text className="cue">{cue.say}</Text>}</div>
      </div>
      {step
        ? <StepView key={JSON.stringify(step)} step={step} lesson={lesson} known={known} closed={old} trace={step.question && traces[step.question.id!]} big={big} cue={cue && (!cue.step || cue.step === step.id) ? cue : undefined} onTry={(t) => save(t, step)}
            onOver={(q) => setKnown((k) => ({ ...k, [q]: { result: k[q]?.result ?? 'wrong', helped: true, ...k[q], over: true } }))} expectNews={expectNews}
            onNext={!old && goesOn && at === steps.length - 1} onContinue={single || ((old || goesOn) && at === steps.length - 1) ? undefined : () => { setSeen((s) => new Set(s).add(step.id!)); go(at + 1) }} />
        : lesson.complete ? <End lesson={lesson} known={known} expectNews={expectNews} onGo={go} next={next} big={big} send={test && played && !unsaved} /> : <Message text="The next part is on its way." wait />}
      {steps.length > 1 && <Progress steps={steps} at={at} known={known} seen={seen} exam={lesson.purpose === 'exam'} onGo={go} />}
      {old && <p className="quiet-text">This is an earlier card. You can read it here. Answers go on the newest card below.</p>}
      {unsaved > 0 && <Unsaved count={unsaved} />}
    </main>
  )
}

/** A test opens large, which a chat only allows after a real press. Where it cannot, it runs in the card. */
function Start({ lesson, open, onStart }: { lesson: Open; open: number; onStart: () => void }) {
  const name = lesson.purpose === 'exam' ? 'exam' : 'quiz'
  const asked = lesson.steps.filter((s) => s.question).length
  return (
    <main className="lesson" dir={direction(lesson)}>
      <header><Text as="h1">{lesson.title}</Text>{lesson.why && <Text className="why">{lesson.why}</Text>}</header>
      <div className="foot"><p className="quiet-text">{open < asked ? `${open} of ${asked} questions left` : `${asked} question${asked === 1 ? '' : 's'}`}{lesson.minutes ? `, about ${lesson.minutes} minutes` : ''}</p><button className="main" onClick={onStart}>{open < asked ? `Go on with the ${name}` : `Start ${name}`}</button></div>
    </main>
  )
}

function Unsaved({ count }: { count: number }) {
  const [late, setLate] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLate(true), 6000); return () => clearTimeout(t) }, [count])
  return late ? <p className="quiet-text" role="status">Your last answer is not saved yet. You can keep going.</p> : null
}

function StepView({ step, lesson, known, closed, trace, big, cue, onTry, onOver, onNext, onContinue, expectNews }: { closed: boolean; /** The next slide opens on a new card, and the teacher makes it. */ onNext: boolean; step: Step; lesson: Open; known: Record<string, Known>; trace: Trace | undefined; big: boolean; cue: Open['cue']; onTry: (t: Try) => void; onOver: (question: string) => void; onContinue: (() => void) | undefined; expectNews: () => void }) {
  const [looked, setLooked] = useState(!step.visual)
  const [read, setRead] = useState(!step.lines.length)
  const [rescued, setRescued] = useState(false)
  const [asked, setAsked] = useState<string>()
  const done = useCallback(() => setLooked(true), [])
  const q = step.question
  const k = q && known[q.id!]
  const exam = lesson.purpose === 'exam'
  const settled = closed || !q || !!k?.over || !!k?.waiting || (exam && !!k)
  const rescue = rescued ? step.rescue : undefined
  // One question at a time: the first one waits while the easier one is open.
  const other = rescue?.question && known[rescue.question.id!]
  const easier = !!rescue?.question && !other?.over && !other?.waiting
  const main = settled && looked && read
  const next = async () => {
    setAsked((await say(`Next, please.\n\n(ProfX lesson ${lesson.id})`)) ? 'The next one comes on a new card below.' : 'Say this in the chat: next, please.')
    expectNews()
  }
  const wide = step.visual && q && !['compare', 'timeline', 'map', 'page'].includes(step.visual.type)

  return (
    <article className={wide ? 'step wide' : 'step'}>
      <Listen lesson={lesson.id} language={lesson.language} until={[closed, k, other]} />
      {step.from !== 'teacher' && <p className="speaker">{step.from === 'classmate' ? 'A classmate says' : 'The assistant adds'}</p>}
      {step.title && <Text as="h2">{step.title}</Text>}
      <Text className="say">{step.say}</Text>
      <Lines step={step} all={false} onDone={() => setRead(true)} />
      {step.visual && <VisualView visual={step.visual} cue={cue} onDone={done} lesson={lesson.id} big={big} saved={lesson.purpose === 'show' && step.visual.type === 'map' && step.visual.ideas.some((i) => i.state)} />}
      {rescue && (
        <section className="rescue">
          <Text className="say">{rescue.say}</Text>
          {rescue.visual && <VisualView visual={rescue.visual} onDone={() => undefined} lesson={lesson.id} big={big} saved={false} />}
          {rescue.question && <QuestionView q={rescue.question} kind="predict" known={known[rescue.question.id!]} exam={false} helped onTry={onTry} onOver={() => onOver(rescue.question!.id!)} />}
          {!easier && <p className="back-to">Now the first question again.</p>}
        </section>
      )}
      {q && <div hidden={easier}><QuestionView q={q} kind={step.kind} known={k} exam={exam} closed={closed} helped={rescued} onTry={onTry} onOver={() => onOver(q.id!)} used={lesson.hinted?.[q.id!]} onHint={(count) => void insist(() => call('keep_place', { lesson: lesson.id, hint: { question: q.id!, count } })).catch(() => undefined)} onStuck={step.rescue && !rescued ? () => setRescued(true) : undefined} /></div>}
      {trace && settled && !closed && <Root trace={trace} lesson={lesson} expectNews={expectNews} />}
      <Sources list={[...step.sources, ...(settled ? (q?.sources ?? []) : [])].filter((s) => step.visual?.type !== 'page' || s.file !== step.visual.file || s.page !== step.visual.page)} lesson={lesson.id} />
      <div className="foot">
        {!exam && !closed && step.visual?.type !== 'map' && <More key={step.question?.id ?? step.say} step={step} lesson={lesson} expectNews={expectNews} />}
        {onContinue && settled && <button className={main ? 'main' : 'soft'} onClick={onContinue}>Continue</button>}
        {onNext && settled && !k?.waiting && (asked ? <p className="quiet-text" role="status">{asked}</p> : <button className={main ? 'main' : 'soft'} onClick={next}>Next</button>)}
      </div>
    </article>
  )
}

const SHOWN = { new: 'not shown yet', learning: 'still shaky', practised: 'due again', proven: 'due again' }
/** Two misses in a row usually start earlier. This shows where, and offers to go there. */
function Root({ trace, lesson, expectNews }: { trace: Trace; lesson: Open; expectNews: () => void }) {
  const [told, setTold] = useState<string>()
  const go = async () => {
    const words = `Check me on ${trace.to} first.`
    setTold((await say(`${words}\n\n(ProfX lesson ${lesson.id})`)) ? 'Asked. The answer comes in the chat, or right here.' : `Say this in the chat: ${words}`)
    expectNews()
  }
  return (
    <section className="root" aria-label="Where this comes from">
      <h2>This may start earlier</h2>
      <div className="root-line"><span className="root-idea missed"><Text as="span">{trace.from}</Text><small>missed twice</small></span><span className="root-link">rests on</span><span className="root-idea"><Text as="span">{trace.to}</Text><small>{SHOWN[trace.level]}</small></span></div>
      {told ? <p className="quiet-text" role="status">{told}</p> : <button className="soft" onClick={go}>Go there first</button>}
    </section>
  )
}

const SURE = { 3: 'Certain', 2: 'Fairly sure', 1: 'Guessing' } as const
/** Knowing what you know is half of studying. This sets how sure they were against how it went. */
function Sure({ known }: { known: Known[] }) {
  const said = known.filter((k) => k.confidence && k.result !== 'ungraded')
  if (said.length < 2) return null
  const count = (c: 1 | 3, right: boolean) => said.filter((k) => k.confidence === c && (k.result === 'right') === right).length
  const [over, under] = [count(3, false), count(1, true)]
  return (
    <section className="sureness">
      <h2>How sure you were</h2>
      <dl>{([3, 2, 1] as const).map((c) => { const row = said.filter((k) => k.confidence === c).sort((a, b) => Number(b.result === 'right') - Number(a.result === 'right')); return row.length > 0 && <div key={c}><dt>{SURE[c]}</dt><dd>{row.map((k, i) => <i key={i} className={k.result === 'right' ? 'hit' : 'miss'} />)}<span>{row.filter((k) => k.result === 'right').length} of {row.length} right</span></dd></div> })}</dl>
      <p>{over ? `You were certain about ${over === 1 ? 'one' : over} that ${over === 1 ? 'was' : 'were'} not right. Look at ${over === 1 ? 'that one' : 'those'} first.` : under ? `You know more than you think: ${under === 1 ? 'one' : under} you called a guess ${under === 1 ? 'was' : 'were'} right.` : 'You judged yourself well.'}</p>
    </section>
  )
}

/** A worked example opens one line at a time, so each line gets a thought. */
function Lines({ step, all, onDone }: { step: Step; all: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(1)
  if (!step.lines.length) return null
  const shown = all ? step.lines.length : open
  return (
    <div className="worked">
      <ol aria-live="polite">{step.lines.slice(0, shown).map((l, i) => <li key={i}><Text className="line">{l.text}</Text>{l.why && <Text className="line-why">{l.why}</Text>}</li>)}</ol>
      {shown < step.lines.length && <button className="soft" onClick={() => { setOpen(open + 1); if (open + 1 === step.lines.length) onDone() }}>Next line</button>}
    </div>
  )
}

const MATCH = { exact: '', close: ' (wording slightly different)', relayed: ' (as read in the chat)' }
function Sources({ list, lesson }: { list: Source[]; lesson: string }) {
  const [open, setOpen] = useState<number>()
  if (!list.length) return null
  const s = open === undefined ? undefined : list[open]
  return (
    <div className="sources">
      {list.map((x, i) => <button key={i} className="quiet" aria-expanded={open === i} onClick={() => setOpen(open === i ? undefined : i)}>{x.file}, {place(x)}{MATCH[x.match ?? 'exact']}</button>)}
      {s && <VisualView key={open} visual={{ type: 'page', file: s.file, page: s.page, marks: [s.text] }} onDone={() => undefined} lesson={lesson} big={false} saved={false} />}
    </div>
  )
}

/** Ways to steer the teacher without typing a prompt. */
function More({ step, lesson, expectNews }: { step: Step; lesson: Open; expectNews: () => void }) {
  const [open, setOpen] = useState(false)
  const [ask, setAsk] = useState('')
  const [told, setTold] = useState<string>()
  const send = async (words: string, then = 'Asked. It will appear here in a moment.') => {
    const message = `${words}\n\n(ProfX lesson ${lesson.id}, step ${step.id}: "${(step.question?.ask ?? step.say).slice(0, 120)}")`
    setTold((await say(message)) ? then : `Say this in the chat: ${words}`)
    setOpen(false)
    setAsk('')
    expectNews()
  }
  const keep = async () => {
    setOpen(false)
    try {
      await call('keep_note', { lesson: lesson.id, text: [step.say, step.question?.because].filter(Boolean).join(' ').slice(0, 1000), ...(step.idea && { idea: step.idea }) })
      setTold('Saved in your notes.')
    } catch { setTold('That could not be saved. Try again in a moment.') }
  }
  return (
    <div className="more">
      <button className="quiet" aria-expanded={open} onClick={() => { setOpen(!open); setTold(undefined) }}>Not clear?</button>
      {told && <p className="quiet-text" role="status">{told}</p>}
      {open && (
        <div className="more-open">
          <button className="soft" onClick={() => send('Explain this step more simply.')}>Simpler</button>
          <button className="soft" onClick={() => send('Show me another example of this.', 'Asked. It comes on a new card below.')}>Another example</button>
          <button className="soft" onClick={keep}>Save to notes</button>
          <form onSubmit={(e) => { e.preventDefault(); if (ask.trim()) void send(ask.trim(), 'Asked. The answer comes in the chat, or right here.') }}>
            <input dir="auto" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask about this step" aria-label="Ask about this step" maxLength={500} />
            <button className="soft" disabled={!ask.trim()}>Ask</button>
          </form>
        </div>
      )}
    </div>
  )
}

type Mark = 'open' | 'alone' | 'helped' | 'missed' | 'seen' | 'saved'
const MARK = { open: 'not done', alone: 'right on your own', helped: 'right with help', missed: 'to look at again', seen: 'read', saved: 'answered' }
function markOf(s: Step, known: Record<string, Known>, seen: Set<string>, exam: boolean): Mark {
  const k = s.question && known[s.question.id!]
  if (!s.question) return seen.has(s.id!) ? 'seen' : 'open'
  if (!k) return 'open'
  if (exam || k.waiting) return 'saved'
  return k.result === 'right' ? (k.helped ? 'helped' : 'alone') : k.result === 'partly' ? 'helped' : 'missed'
}

function Progress({ steps, at, known, seen, exam, onGo }: { steps: Step[]; at: number; known: Record<string, Known>; seen: Set<string>; exam: boolean; onGo: (i: number) => void }) {
  return (
    <nav className="progress" aria-label="Steps">
      <span className="count">{at < steps.length ? `${at + 1} of ${steps.length}` : 'Finished'}</span>
      <ol>{steps.map((s, i) => { const m = markOf(s, known, seen, exam); return <li key={s.id}><button className={`mark ${m}`} aria-current={i === at ? 'step' : undefined} aria-label={`Step ${i + 1}, ${MARK[m]}`} title={MARK[m]} onClick={() => onGo(i)} /></li> })}</ol>
    </nav>
  )
}

/** Says plainly what was shown and what was not, and hands over to the teacher. */
function End({ lesson, known, expectNews, onGo, next: reason, big, send }: { next: string | undefined; big: boolean; /** A test that was just finished and saved: its result goes into the chat by itself. */ send: boolean; lesson: Open; known: Record<string, Known>; expectNews: () => void; onGo: (i: number) => void }) {
  const [copy, setCopy] = useState<string>()
  // A first guess is there to wake up the topic. It is not counted.
  const asked = lesson.steps.filter((s) => s.question && s.kind !== 'predict')
  const of = (...m: Mark[]) => asked.filter((s) => m.includes(markOf(s, known, new Set(), false)))
  const [alone, again, sent, open] = [of('alone'), of('helped', 'missed'), of('saved'), of('open')]
  const next = async (words = `I finished "${lesson.title}". What should I do next?`) => {
    if (!(await say(`${words}\n\n(ProfX lesson ${lesson.id})`))) setCopy(words)
    expectNews()
  }
  const told = useRef(false)
  const ready = send && !open.length && !lesson.handedIn
  useEffect(() => {
    if (!ready || told.current) return
    told.current = true
    const missed = again.map((s) => `"${s.question!.ask.replaceAll('___', '…').slice(0, 100)}"`)
    void next([`I finished "${lesson.title}": ${alone.length} of ${asked.length} right on my own.`, missed.length && `To work on: ${missed.join('; ')}.`, sent.length && `${sent.length} in my own words still to mark.`].filter(Boolean).join(' '))
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const part = (title: string, list: Step[]) => list.length > 0 && <section><h2>{title}</h2><ul>{list.map((s) => <Text key={s.id} as="li">{s.question!.ask.replaceAll('___', '…')}</Text>)}</ul></section>
  const back = open.length > 0 && <button className="main" onClick={() => onGo(lesson.steps.indexOf(open[0]!))}>{open.length === 1 ? 'Go to the open question' : 'Go to the first open question'}</button>
  // The answers wait until the exam is handed in, or the blanks could be filled from them.
  if (lesson.purpose === 'exam' && open.length && !lesson.handedIn) return (
    <article className="end" aria-live="polite">
      <h1>{open.length === 1 ? 'One question is still open' : `${open.length} questions are still open`}</h1>
      <p>You see how it went when everything is answered or handed in.</p>
      {copy ? <p className="copy">Say this in the chat: {copy}</p> : <div className="foot"><button className="quiet" onClick={() => next(`I hand in "${lesson.title}" and leave the rest blank.`)}>Hand in with blanks</button>{back}</div>}
    </article>
  )
  return (
    <article className="end" aria-live="polite">
      <h1>{asked.length > 2 || (asked.length && TESTS.includes(lesson.purpose)) ? <><span className="score">{alone.length} of {asked.length}</span> on your own</> : 'That is the whole lesson'}</h1>
      <Sure known={asked.flatMap((s) => { const k = known[s.question!.id!]; return k ? [k] : [] })} />
      {lesson.purpose === 'exam' && <ol className="review">{asked.map((s) => { const k = known[s.question!.id!]; return <li key={s.id}><Text>{s.question!.ask}</Text><p className="quiet-text">{k ? { right: 'Right', partly: 'Partly right', wrong: 'Wrong', ungraded: 'With your teacher' }[k.result] : 'Not answered'}</p>{k?.result !== 'right' && <Text className="truth-line">{s.question!.because}</Text>}</li> })}</ol>}
      {lesson.purpose !== 'exam' && <>{part('You can do this alone', alone)}{part('Comes back soon', again)}{part('Still open', open)}{part('With your teacher', sent)}</>}
      {reason && !open.length && <p>{reason}</p>}
      {copy ? <p className="copy">Say this in the chat: {copy}</p> : ready ? <div className="foot"><Download lesson={lesson} /><p className="quiet-text" role="status">Your result is in the chat.</p></div> : <div className="foot">{back && !lesson.handedIn ? <><button className="quiet" onClick={() => next()}>What next?</button>{back}</> : <><Download lesson={lesson} /><button className="main" onClick={() => next()}>What next?</button></>}</div>}
      {big && <button className="main" onClick={() => void fullscreen(false)}>Back to the chat</button>}
    </article>
  )
}

const root = createRoot(document.getElementById('root')!)
let id: string | undefined
let card: string | undefined
let big = false
const draw = () => root.render(<StrictMode><App key={id} id={id} card={card} big={big} /></StrictMode>)
draw()
connect(
  (r) => { const found = read(r, 'lesson'); if (found) { id = found; card = read(r, 'card'); draw() } else if (r.isError) root.render(<Message text="Nothing to show yet. Your teacher answers in the chat." />) },
  (c) => { if (c.displayMode) { big = c.displayMode === 'fullscreen'; draw() } },
).catch(() => root.render(<Message text="This screen could not connect to the chat. The lesson continues in the chat." />))
// Some phones never pass the lesson on. Say so instead of waiting for ever.
setTimeout(() => { if (!id) root.render(<Message text="The lesson did not arrive. Ask in the chat: show my lesson again." />) }, 45_000)
