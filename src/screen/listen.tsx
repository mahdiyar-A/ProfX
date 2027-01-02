/** Reads the card aloud, in ProfX's own English voice or one this computer already has, and marks the words as they are said. */
import { useEffect, useRef, useState } from 'react'
import { powers } from '../shared/words.ts'
import { call } from './host.ts'

/** What is read, in the order it is on the card. Hints, answers and reasons are not on the card before they are shown, so they cannot be read early. */
const READ = 'h1, h2, .say, .line, .line-why, .ask, .ask-small, .option, .sort legend, .frames p, .goal, .compare tr, .timeline li, .hints li, .verdict'
const SKIP = '.hidden, button, input, svg, .root, .sources, .foot'
/** Parts that stand apart on the card and need a short stop between them. */
const APART = '.place, .when, td, th, p, strong:first-child'
const RATES = [0.8, 1, 1.25, 1.5, 1.75, 2]
/** Some computers take a while to wake a voice up. After this, no sound is coming. */
const PATIENCE = 8000

/** A bit of speech and where it stands on the card. `whole`: said in other words than written, as a formula is. */
type Piece = { at: number; said: string; node: Node; start: number; whole: boolean }
type Sentence = { text: string; at: number; pieces: Piece[] }

// ---------------------------------------------------------------- what to say

const inWords = new Map<string, string>()
const xml = (e: Element) => new XMLSerializer().serializeToString(e)

/** Asks the server for the formulas in words. Without an answer the reading goes on. */
async function learn(root: Element): Promise<void> {
  const formulas = [...new Set([...root.querySelectorAll('math')].map(xml))].filter((f) => !inWords.has(f) && f.length <= 4000).slice(0, 30)
  if (!formulas.length) return
  const { words } = await call<{ words: string[] }>('say_formulas', { formulas }).catch(() => ({ words: [] }))
  words.forEach((w, i) => inWords.set(formulas[i]!, w))
}

const power = (n: string) => (n === '2' ? ' squared' : n === '3' ? ' cubed' : ` to the power of ${n.replace(/^[-−]/, 'minus ')}`)

/** Formulas are put into English words only. In another language a simple one is read as written, and one that needs its layout is passed over. */
function formula(e: Element, english: boolean): string {
  if (english) return inWords.get(xml(e)) || 'this formula'
  return e.querySelector('mfrac, msup, msub, msubsup, msqrt, mroot, munder, mover, munderover, mtable') ? '' : e.textContent
}

function sentences(root: Element, language: string): Sentence[] {
  const english = language.startsWith('en')
  const split = new Intl.Segmenter(language, { granularity: 'sentence' })
  return [...root.querySelectorAll(READ)].filter((e) => !e.parentElement!.closest(`${READ}, ${SKIP}, [hidden]`)).flatMap((block) => {
    const pieces: Piece[] = []
    let all = ''
    const add = (said: string, node: Node, start = 0, whole = true) => { if (said) pieces.push({ at: all.length, said, node, start, whole }); all += said }
    const walk = (node: Node) => {
      if (node instanceof Text) {
        let start = 0
        for (const part of node.data.split(/([⁻⁰¹²³⁴-⁹]+)/)) {
          if (english && /^[⁻⁰¹²³⁴-⁹]/.test(part)) add(power(powers(part).slice(1)), node, start)
          else add(part.replace(/\s/g, ' ').replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)), node, start, false)
          start += part.length
        }
      } else if (node instanceof Element && (node === block || !node.matches(SKIP))) {
        if (node.matches('math')) return add(formula(node, english), node)
        if (node.matches('.slot-line')) return add(english ? 'blank' : '…', node)
        if (english && node.matches('sup')) return add(power(node.textContent), node)
        node.childNodes.forEach(walk)
        if (node !== block && node.matches(APART)) add(/[.!?:,]\s*$/.test(all) ? ' ' : ', ', node)
      }
    }
    walk(block)
    return [...split.segment(all)].filter((s) => /[\p{L}\p{N}]/u.test(s.segment)).map((s) => ({ text: s.segment.trimEnd(), at: s.index, pieces }))
  })
}

/** Marks a part of a sentence without touching the page itself. */
function mark(s?: Sentence, from = 0, length = 0): void {
  if (!('highlights' in CSS)) return
  if (!s) return void CSS.highlights.delete('listening')
  const [a, b] = [s.at + from, s.at + from + length]
  CSS.highlights.set('listening', new Highlight(...s.pieces.filter((p) => p.at < b && p.at + p.said.length > a && p.node.isConnected).map((p) => {
    const range = new Range()
    if (p.whole && p.node instanceof Element) range.selectNode(p.node)
    else {
      const end = (p.node as Text).data.length
      range.setStart(p.node, Math.min(end, p.start + (p.whole ? 0 : Math.max(0, a - p.at))))
      range.setEnd(p.node, Math.min(end, p.start + (p.whole ? 1 : Math.min(p.said.length, b - p.at))))
    }
    return range
  })))
}

// ---------------------------------------------------------------- the voice that comes with ProfX

type Voice = Pick<SpeechSynthesisVoice, 'name' | 'voiceURI' | 'lang' | 'localService' | 'default'>
const HEART: Voice = { name: 'Heart', voiceURI: 'profx-heart', lang: 'en-US', localService: true, default: true }
/** What a browser's own speech has too, so the reading below does not care who speaks. */
type Speech = { text: string; rate: number; onstart: ((e: object) => void) | null; onend: ((e: object) => void) | null; onerror: ((e: { error: string }) => void) | null; onboundary: ((e: { name: string; charIndex: number; charLength: number }) => void) | null }
/** Longer than this, a sentence is made in parts: a chat may refuse a large answer. */
const PART = 200
type Clip = { sound: string; rate: number; marks: [number, number][] }
let clips: { key: string; clip: Promise<Clip> }[] = []
let out: AudioContext | undefined
let singing: { u: Speech; end?: () => void } | undefined

/** The part that is made at once: to a comma or a space if there is one. */
const part = (text: string) => { if (text.length <= PART) return text; const t = text.slice(0, PART); const at = Math.max(t.lastIndexOf(', '), t.lastIndexOf('; ')); return t.slice(0, (at > PART / 3 ? at : t.lastIndexOf(' ')) + 1 || PART) }

/** Asked once for each sentence and speed. The last few stay, for a step back. */
function clipOf(lesson: string, text: string, rate: number): Promise<Clip> {
  const key = `${rate} ${text}`
  const have = clips.find((c) => c.key === key)
  if (have) return have.clip
  const clip = call<Clip>('say', { lesson, text, rate })
  clip.catch(() => { clips = clips.filter((c) => c.clip !== clip) })
  clips = [...clips.slice(-7), { key, clip }]
  return clip
}

/** Browsers allow sound only from a press, so this runs in the press itself. */
const wake = () => { out ??= new AudioContext(); void out.resume() }

const quiet = () => { const s = singing; singing = undefined; s?.end?.() }

async function sing(u: Speech, lesson: string): Promise<void> {
  quiet()
  const mine: NonNullable<typeof singing> = (singing = { u })
  try {
    const { sound, rate, marks } = await clipOf(lesson, u.text, u.rate)
    await out!.resume()
    if (singing !== mine) return
    u.onstart?.({})
    if (!sound) { singing = undefined; return u.onend?.({}) }
    const bytes = atob(sound)
    const buffer = out!.createBuffer(1, bytes.length, rate)
    const wave = buffer.getChannelData(0)
    for (let i = 0; i < bytes.length; i++) { const v = bytes.charCodeAt(i) / 127.5 - 1; wave[i] = (Math.sign(v) * (256 ** Math.abs(v) - 1)) / 255 }
    const source = out!.createBufferSource()
    source.buffer = buffer
    source.connect(out!.destination)
    const began = out!.currentTime
    let next = 0
    const tick = setInterval(() => {
      let now: number | undefined
      while (next < marks.length && marks[next]![1] <= out!.currentTime - began) now = marks[next++]![0]
      if (now !== undefined) u.onboundary?.({ name: 'word', charIndex: now, charLength: 0 })
    }, 40)
    mine.end = () => { clearInterval(tick); source.onended = null; source.stop() }
    source.onended = () => { clearInterval(tick); if (singing === mine) { singing = undefined; u.onend?.({}) } }
    source.start()
  } catch { if (singing === mine) { singing = undefined; u.onerror?.({ error: 'no-sound' }) } }
}

// ---------------------------------------------------------------- who says it

const main = (code: string) => code.toLowerCase().split(/[-_]/)[0]!
/** "fr" is French in English and français in its own words. */
const named = (code: string, tongue = 'en') => { try { return new Intl.DisplayNames(tongue, { type: 'language' }).of(main(code)) ?? code } catch { return code } }

/** The teacher writes "fr" or "French", or nothing at all. Then the letters tell. */
function languageOf(written: string | undefined, text: string): string {
  if (written) return /^farsi/i.test(written) ? 'fa' : written.trim()
  const letters: [RegExp, string][] = [[/[پچژگکی]/, 'fa'], [/[\u0600-\u06ff]/, 'ar'], [/[\u0590-\u05ff]/, 'he'], [/[\u3040-\u30ff]/, 'ja'], [/[\uac00-\ud7af]/, 'ko'], [/[\u4e00-\u9fff]/, 'zh'], [/[\u0400-\u04ff]{3}/, 'ru'], [/[\u0900-\u097f]/, 'hi'], [/[\u0370-\u03ff]{3}/, 'el']]
  return letters.find(([l]) => l.test(text))?.[1] ?? 'en'
}

/** Voices for a language, the best first. One on the computer itself comes before one that sends the words away. */
function voicesFor(all: Voice[], language: string): Voice[] {
  const worth = (v: Voice) => (v === HEART ? 8 : 0) + (v.localService ? 4 : 0) + ([language, navigator.language].includes(v.lang.replace('_', '-')) ? 2 : 0) + (v.default ? 1 : 0)
  const fits = (code: string) => main(code) === main(language) || [named(code), named(code, main(code))].some((n) => language.toLowerCase().startsWith(n.toLowerCase()))
  return all.filter((v) => fits(v.lang)).sort((a, b) => worth(b) - worth(a))
}

/** Speed, and one voice for each language. A chat may not let a card keep anything: then it lasts as long as the card. */
type Choice = { rate: number; voices: Record<string, string> }
const KEY = 'profx-listening'
let choice: Choice = { rate: 1, voices: {} }
try {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choice>
  choice = { rate: RATES.includes(kept.rate!) ? kept.rate! : 1, voices: { ...kept.voices } }
} catch { /* not allowed here */ }

// ---------------------------------------------------------------- the button

const ICON = {
  off: <><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>,
  on: <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />,
  paused: <path d="M7 5v14l12-7z" fill="currentColor" />,
  back: <path d="M6 6h2.2v12H6zM19 6v12l-9-6z" fill="currentColor" />,
}
const Icon = ({ name }: { name: keyof typeof ICON }) => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{ICON[name]}</svg>
const LABEL = { off: 'Listen', on: 'Pause', paused: 'Keep listening' }

/** One small button until it is playing. It stops when anything in `until` changes: an answer, or a card that locks. */
export function Listen({ lesson, language: written, until = [] }: { lesson: string; language: string | undefined; until?: unknown[] }) {
  const [own, setOwn] = useState<Voice[]>([])
  const [heart, setHeart] = useState(false)
  const all = heart ? [HEART, ...own] : own
  const [state, setState] = useState<'off' | 'on' | 'paused'>('off')
  const [told, setTold] = useState<string>()
  const [, setChosen] = useState(choice)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  /** Where the reading is. `at` is the last word that began, so a pause or a new speed goes on from there. */
  const now = useRef<{ list: Sentence[]; i: number; at: number; said?: Speech | undefined; run?: object | undefined }>({ list: [], i: 0, at: 0 })
  const timer = useRef(0)
  const words = useRef(false)
  const heard = useRef(new Set<string>())

  const card = () => box.current!.parentElement!
  const language = () => languageOf(written, card().textContent)

  useEffect(() => { setHeart('AudioContext' in window && voicesFor([HEART], language()).length > 0) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const synth = window.speechSynthesis
    if (!synth) return
    const look = () => setOwn(synth.getVoices())
    look()
    synth.addEventListener?.('voiceschanged', look)
    return () => synth.removeEventListener?.('voiceschanged', look)
  }, [])

  const hush = () => {
    const { said } = now.current
    now.current.said = now.current.run = undefined
    clearTimeout(timer.current)
    mark()
    // Another card may be speaking, and this would silence it.
    if (said && singing?.u === said) quiet()
    else if (said) window.speechSynthesis?.cancel()
  }
  const stop = (why?: string) => {
    if (box.current?.contains(document.activeElement)) button.current?.focus()
    hush()
    setState('off')
    setTold(why)
  }
  const speak = (voices = all) => {
    const n = now.current
    const s = n.list[n.i]
    if (!s) return stop()
    const list = voicesFor(voices, language())
    const voice = list.find((v) => v.name === choice.voices[main(v.lang)]) ?? list[0]!
    const from = n.at
    const rest = s.text.slice(from)
    const ours = voice === HEART
    const text = ours ? part(rest) : rest
    const u: Speech = (n.said = ours ? { text, rate: 1, onstart: null, onend: null, onerror: null, onboundary: null } : Object.assign(new SpeechSynthesisUtterance(text), { voice, lang: voice.lang }) as Speech)
    u.rate = choice.rate
    const fail = () => {
      // Then one of the computer's own voices goes on from the same word.
      if (ours) setHeart(false)
      if (!ours || !voicesFor(own, language()).length) return stop('No sound came from the voice. You can still read it here.')
      hush()
      speak(own)
    }
    timer.current = window.setTimeout(fail, PATIENCE)
    let began = false
    u.onstart = () => { if (n.said === u) { began = true; clearTimeout(timer.current); if (!words.current) mark(s, 0, s.text.length) } }
    u.onboundary = (e) => {
      if (n.said !== u || e.name === 'sentence') return
      began = true
      clearTimeout(timer.current)
      words.current = true
      n.at = from + e.charIndex
      mark(s, n.at, e.charLength || /^[\p{L}\p{N}'’-]*/u.exec(s.text.slice(n.at))![0].length || 1)
    }
    const asked = performance.now()
    // A muted page, or an app that cannot speak, reports the end at once without ever starting.
    u.onend = () => { if (n.said === u) { if (!began && performance.now() - asked < 100) return fail(); clearTimeout(timer.current); if (text.length < rest.length) n.at = from + text.length; else { heard.current.add(s.text); n.i++; n.at = 0 } speak(voices) } }
    // Another card began to speak. That is not a fault.
    u.onerror = (e) => { if (n.said === u) { n.said = undefined; if (e.error === 'interrupted' || e.error === 'canceled') stop(); else fail() } }
    if (!ours) return speechSynthesis.speak(u as unknown as SpeechSynthesisUtterance)
    void sing(u, lesson)
    // Made while this one is said, so there is no gap.
    const next = text.length < rest.length ? rest.slice(text.length) : n.list[n.i + 1]?.text
    if (next) clipOf(lesson, part(next), choice.rate).catch(() => undefined)
  }
  const start = () => {
    setState('on')
    // One voice at a time, also when it is another card that speaks.
    window.speechSynthesis?.cancel()
    if (heart) wake()
    speak()
  }
  const press = async () => {
    if (state === 'on') { hush(); return setState('paused') }
    if (state === 'paused' && now.current.list.length) return start()
    setTold(undefined)
    const lang = language()
    const voice = voicesFor(all, lang)[0]
    if (!voice) return setTold(`This computer has no voice for ${named(lang)}. You can add one in its settings.`)
    if (heart) wake()
    setState('on')
    const run = {}
    now.current = { list: [], i: 0, at: 0, run }
    if (main(voice.lang) === 'en') await Promise.race([learn(card()), new Promise((r) => setTimeout(r, 4000))])
    if (now.current.run !== run) return
    const list = sentences(card(), voice.lang.replace('_', '-'))
    // After a next line or an answer, only what is new is read. When all of it was heard, it starts again.
    const fresh = list.findIndex((s) => !heard.current.has(s.text))
    if (fresh < 0) heard.current.clear()
    now.current = { list, i: Math.max(0, fresh), at: 0, run }
    start()
  }
  const back = () => {
    const n = now.current
    hush()
    n.i = Math.max(0, n.i - 1)
    n.at = 0
    if (state === 'on') start()
    else mark(n.list[n.i], 0, n.list[n.i]?.text.length)
  }
  const choose = (next: Partial<Choice>) => {
    choice = { ...choice, ...next }
    setChosen(choice)
    try { localStorage.setItem(KEY, JSON.stringify(choice)) } catch { /* not allowed here */ }
    if (state === 'on') { hush(); start() }
  }

  useEffect(() => { stop() }, until) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') stop() }
    window.addEventListener('keydown', escape)
    window.addEventListener('pagehide', hush)
    return () => { window.removeEventListener('keydown', escape); window.removeEventListener('pagehide', hush); hush() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Asked for early, so the voice starts right at the press. Some browsers allow sound only then.
  const ready = all.length > 0
  useEffect(() => { if (ready && main(voicesFor(all, language())[0]?.lang ?? '') === 'en') void learn(card()) }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = state === 'off' ? [] : voicesFor(all, language())
  return (
    <div ref={box} className={state !== 'off' || told ? 'listen open' : ready ? 'listen' : 'listen none'}>
      {ready && <button ref={button} className="icon" aria-label={LABEL[state]} title={LABEL[state]} onClick={() => void press()}><Icon name={state} /></button>}
      {state !== 'off' && <>
        <button className="icon" aria-label="Back one sentence" title="Back one sentence" onClick={back}><Icon name="back" /></button>
        <select aria-label="Speed" value={choice.rate} onChange={(e) => choose({ rate: Number(e.target.value) })}>{RATES.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
        {list.length > 1 && <select aria-label="Voice" value={(list.find((v) => v.name === choice.voices[main(v.lang)]) ?? list[0]!).name} onChange={(e) => choose({ voices: { ...choice.voices, [main(list[0]!.lang)]: e.target.value } })}>{list.map((v) => <option key={v.voiceURI} value={v.name}>{v.name.replace(/^Microsoft | - .*$/g, '')}</option>)}</select>}
      </>}
      {told && <p className="quiet-text" role="status">{told}</p>}
    </div>
  )
}
