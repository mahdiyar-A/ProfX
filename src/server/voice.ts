/** Says a sentence in a natural voice, on the machine ProfX runs on. English only. The voice and its words are in vendor/heart. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error It ships without types.
import { createV5Engine } from '../../vendor/heart/pdn_v5.mjs'
// @ts-expect-error It ships without types.
import { parsePlx3 } from '../../vendor/heart/plx3.mjs'
// @ts-expect-error It ships without types.
import { g2p, useFullLexicon } from '../../vendor/heart/misaki_lite.mjs'
// @ts-expect-error It ships without types.
import { loadTokenizer, tokenize } from '../../vendor/heart/tokenizer.mjs'
import { KNOWN, PHRASES } from './terms.ts'

export const RATE = 24_000
/** Words with the sounds the teacher gave for them, in IPA. */
export type Sounds = Record<string, string>
type Lexicon = { get(word: string): unknown; has(word: string): boolean }
type Engine = { synth(ids: Int32Array, speed: number): Float32Array }

// ---------------------------------------------------------------- sounds

const VOWEL = /[AIOQWYaiuæɑɐɔəɛɜɪʊʌᵊᵻ]/
/** IPA as dictionaries write it, in the letters this voice learned. Longer ones first. */
const LETTERS: [RegExp, string][] = [
  [/[/[\]().‿|ːˑ:\s-]/g, ''], [/['’]/g, 'ˈ'], [/,/g, 'ˌ'],
  [/[ɛæɑaœɔ]\u0303/g, 'ɑn'], [/\u0303/g, ''], [/([nlm])\u0329/g, 'ᵊ$1'], [/[\u0300-\u036f]/g, ''], [/[ʔʰʲˠ]/g, ''],
  [/t͡?ʃ/g, 'ʧ'], [/d͡?ʒ/g, 'ʤ'], [/[oə]ʊ/g, 'O'], [/eɪ/g, 'A'], [/a[ɪi]/g, 'I'], [/a[ʊu]/g, 'W'], [/[ɔo][ɪi]/g, 'Y'],
  [/[rʁʀɾ]/g, 'ɹ'], [/ɚ/g, 'əɹ'], [/[ɝøœɜ]ɹ?/g, 'ɜɹ'], [/oɹ/g, 'ɔɹ'], [/o/g, 'O'], [/e/g, 'A'], [/[aɒ]/g, 'ɑ'],
  [/[yʉ]/g, 'u'], [/ɨ/g, 'ɪ'], [/[xχ]/g, 'k'], [/ç/g, 'ʃ'], [/ɲ/g, 'nj'], [/ʎ/g, 'lj'], [/ɣ|g/g, 'ɡ'], [/β/g, 'b'], [/ɫ/g, 'l'], [/ʍ/g, 'w'],
]
/** Nothing when it is not IPA. */
export function sound(ipa: string): string | undefined {
  // Composed letters such as ç stay whole, marks such as the nasal one come apart.
  let s = LETTERS.reduce((t, [from, to]) => t.replace(from, to), ipa.normalize('NFD').replace(/c\u0327/g, 'ç'))
  // Dictionaries put the stress before the syllable, this voice right before the vowel.
  s = s.replace(/([ˈˌ])([^ˈˌAIOQWYaiuæɑɐɔəɛɜɪʊʌᵊᵻ]*)/g, '$2$1')
  if (!/^[ˈˌAIOWYiuæɑɔəɛɜɪʊʌᵊbdfhjklmnpstvwzðŋɡɹʃʒʤʧθ]+$/.test(s) || !VOWEL.test(s)) return undefined
  return s.includes('ˈ') ? s : s.replace(VOWEL, 'ˈ$&')
}

// ---------------------------------------------------------------- words that are written short

const UNITS: Record<string, string> = {
  mg: 'milligrams', kg: 'kilograms', g: 'grams', µg: 'micrograms', μg: 'micrograms', mcg: 'micrograms', km: 'kilometres', cm: 'centimetres', mm: 'millimetres', nm: 'nanometres', µm: 'micrometres', μm: 'micrometres', m: 'metres',
  mL: 'millilitres', ml: 'millilitres', L: 'litres', dL: 'decilitres', s: 'seconds', ms: 'milliseconds', min: 'minutes', h: 'hours', Hz: 'hertz', kHz: 'kilohertz', MHz: 'megahertz', GHz: 'gigahertz',
  J: 'joules', kJ: 'kilojoules', kcal: 'kilocalories', eV: 'electron volts', N: 'newtons', Pa: 'pascals', kPa: 'kilopascals', atm: 'atmospheres', mmHg: 'millimetres of mercury', K: 'kelvin', mol: 'moles', M: 'molar', mM: 'millimolar',
  V: 'volts', mV: 'millivolts', A: 'amps', mA: 'milliamps', W: 'watts', kW: 'kilowatts', T: 'tesla', Ω: 'ohms', bpm: 'beats per minute', KB: 'kilobytes', MB: 'megabytes', GB: 'gigabytes', kB: 'kilobytes', Mbps: 'megabits per second',
}
const PER: Record<string, string> = { s: 'second', min: 'minute', h: 'hour', L: 'litre', mL: 'millilitre', dL: 'decilitre', kg: 'kilogram', g: 'gram', mol: 'mole', m: 'metre', cm: 'centimetre', day: 'day', K: 'kelvin' }
const SIGNS: Record<string, string> = {
  '≤': 'is at most', '≥': 'is at least', '≠': 'is not equal to', '≈': 'is about', '±': 'plus or minus', '×': 'times', '·': 'times', '÷': 'divided by', '−': 'minus', '∞': 'infinity', '→': 'gives', '⇌': 'is in balance with', '⇒': 'so', '∈': 'in', '∝': 'is proportional to', '∂': 'partial', '∇': 'del', '∑': 'the sum of', '∫': 'the integral of', '√': 'the square root of', '°': 'degrees',
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', Δ: 'delta', ε: 'epsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda', μ: 'mu', µ: 'mu', ν: 'nu', ξ: 'ksai', π: 'pie', ρ: 'row', σ: 'sigma', Σ: 'sigma', τ: 'taw', φ: 'fie', ϕ: 'fie', χ: 'kai', ψ: 'sigh', ω: 'omega', Ω: 'omega',
}
/** Capitals that are said as a word, and plain words someone wrote in capitals. Any others are said letter by letter. */
const WORDS = new Set('NASA NATO NAFTA OPEC UNESCO UNICEF AIDS SARS COVID ANOVA ANCOVA MANOVA RAM ROM LASER RADAR STEM GIF SAT MCAT LSAT PIN ZIP FIFA ACK FEMA DARPA CERN OSHA SOAP SMART REST CRUD ACID BASE BASIC COBOL MATLAB NASDAQ FOIL GABA GERD SIDS LASIK SCUBA NOT AND OR ALL ONE TWO THE IS ARE NO YES IF BUT ONLY EVERY MUST NEVER FIRST LAST NEXT BOTH SAME LESS MORE WHY HOW WHAT WHEN WHERE WHO THIS THAT TRUE FALSE READ NOTE STOP'.split(' '))
const COURSES: Record<string, string> = { BIO: 'bio', BIOL: 'biology', CHEM: 'chemistry', PHYS: 'physics', MATH: 'math', CALC: 'calc', STAT: 'stats', ECON: 'econ', HIST: 'history', GEOG: 'geography', SOCI: 'sociology', PSYC: 'psychology', PSYCH: 'psych', PHIL: 'philosophy', POLI: 'poli', ANTH: 'anthropology', ENGL: 'English', NURS: 'nursing', COMP: 'comp', ACCT: 'accounting', MUSC: 'music' }
const NUMERALS: Record<string, string> = { II: 'two', III: 'three', IV: 'four', VI: 'six', VII: 'seven', VIII: 'eight', IX: 'nine', XI: 'eleven', XII: 'twelve', XIII: 'thirteen', XIV: 'fourteen', XV: 'fifteen', XVI: 'sixteen', XVII: 'seventeen', XVIII: 'eighteen', XIX: 'nineteen', XX: 'twenty' }
const longest = (o: object) => Object.keys(o).sort((a, b) => b.length - a.length).join('|')
/** "10s" may be a decade, so seconds need the space. */
const MEASURE = new RegExp(`(?<![\\p{L}\\d.])(\\d[\\d.,]*)(?: (${longest(UNITS)})|(?!s(?![/\\p{L}]))(${longest(UNITS)}))(?:/(${longest(PER)})(²|\\^2)?)?(?![\\p{L}\\d/])`, 'gu')
const RATIO = new RegExp(`(?<![\\p{L}\\d/])(${longest(UNITS)})/(${longest(PER)})(²|\\^2)?(?![\\p{L}\\d/])`, 'gu')
const per = (unit?: string, square?: string) => (unit ? ` per ${PER[unit]}${square ? ' squared' : ''}` : '')
const letters = (w: string) => `${[...w.toUpperCase()].join('.')}.`
const substance = (f: string) => f.replace(/([A-Z][a-z]?)(\d*)/g, (_, e: string, n: string) => `${letters(e)} ${n} `).trim()

/** As a teacher would say it. `own`: words that have their sounds already, and stay as they are. */
export function spelled(text: string, own: (word: string) => boolean = () => false): string {
  return text.normalize('NFC')
    .replace(/\be\.g\.,?/g, 'for example,').replace(/\bi\.e\.,?/g, 'that is,').replace(/\bSt\. (?=\p{Lu})/gu, 'Saint ')
    .replace(/°\s?C\b/g, ' degrees Celsius').replace(/°\s?F\b/g, ' degrees Fahrenheit')
    .replace(/\bq(\d+)h\b/g, 'every $1 hours')
    .replace(MEASURE, (all, n: string, spaced: string, close: string, by?: string, square?: string) => (/[.,]$/.test(n) ? all : `${n} ${UNITS[spaced ?? close]}${per(by, square)}`))
    .replace(RATIO, (_, unit: string, by: string, square?: string) => UNITS[unit] + per(by, square))
    .replace(/(?<![\d.,])1 (\p{L}+)s\b/gu, (all, unit: string) => (Object.values(UNITS).includes(`${unit}s`) ? `1 ${unit}` : all))
    // Maths that is written in plain letters.
    .replace(/\b(\p{L})(['′]{1,2})\(/gu, (_, f: string, p: string) => `${f}${p.length > 1 ? ' double' : ''} prime of (`)
    .replace(/\b(\p{L})\(([^()]*)\)/gu, (_, f: string, x: string) => `${f} of ${x.replace('|', ' given ')}`)
    .replace(/(\p{L}{2,}|of )\(([^()]*)\)/gu, '$1 $2')
    .replace(/\^\{?2\}?(?!\d)/g, ' squared').replace(/\^\{?3\}?(?!\d)/g, ' cubed').replace(/\^\{?([-−]?[\p{L}\d]+)\}?/gu, ' to the power of $1')
    .replace(/ ?(?<![<>!=])==? ?(?!=)/g, ' equals ').replace(/ \+ /g, ' plus ').replace(/ < /g, ' is less than ').replace(/ > /g, ' is greater than ')
    .replace(/(?<=\d|\)|(?<!\p{L})\p{L}) - (?=\d|\p{L}(?!\p{L}))/gu, ' minus ').replace(/(?<=^|[\s(])[-−](?=\d)/g, 'minus ')
    .replace(/(?<![\d/])(?!24\/7|9\/11)(\d+)\/(\d+)(?![\d/])/g, '$1 over $2').replace(/\b([a-vx-z])\/([a-z])\b/g, '$1 over $2')
    .replace(/(?<![\p{L}\d])(\d+)([a-rt-zA-RT-Z])(?!\p{L}|\d)/gu, '$1 $2')
    .replace(/(\d)\((\w{1,4})\)/g, '$1, $2').replace(/\b([CF])#/g, '$1 sharp').replace(/\bHbA1c\b/g, 'H.B. ay 1 C.')
    .replace(/(?<![\d.:])\d+(?::\d+)+(?![\d:])/g, (r) => (/^\d+:\d\d$/.test(r) ? r.replace(':00', " o'clock").replace(':0', ' oh ').replace(':', ' ') : r.replaceAll(':', ' to ')))
    .replace(/\b(World War|Type|Act|Phase|Stage|Part|Class|Level|Chapter|Volume|Unit|Book|Title) I\b(?!['’])/g, '$1 one')
    .replace(/(?<![\p{L}\d])(\d+)(?=(?:[A-Z][a-z]?\d*){1,6}(?![\p{L}\d]))/gu, '$1 ')
    // Substances, such as CO2, NaCl and Ca2+. A course code has a space or more digits.
    .replace(/\b([A-Z][a-z]?)(\d?)([⁺⁻+])(?=[\s.,;:)]|$)/g, (_, e: string, n: string, sign: string) => `${letters(e)} ${n} ${sign === '⁻' ? 'minus' : 'plus'}`)
    .replace(/\b(?:[A-Z][a-z]?\d{0,2}){2,}\b/g, (f) => (own(f) || !/[a-z\d]/.test(f) || /^[A-Z]{2,}\d{2,}$/.test(f) ? f : substance(f)))
    .replace(/\bp(H|K[ab]?|OH|I)\b/g, (_, x: string) => `p.${letters(x)}`)
    .replace(/\b([A-Z]{3,5})(?= ?\d{2,4}\b)/g, (code) => COURSES[code] ?? code)
    .replace(/\b([A-Z]\p{L}+ )(II|III|IV|VI{1,3}|IX|XI{1,3}|XIV|XVI{0,3}|XIX|XX)\b/gu, (all, before: string, n: string) => (/^(The|An?|This|Each|Start|Give|Hang|Check|Use|No|New|Peripheral) $/.test(before) ? all : before + NUMERALS[n]))
    .replace(/\b([a-z]?)([A-Z]{2,6})(s?)\b(?!\.\p{L})/gu, (all, small: string, caps: string, many: string) => (own(all) || own(caps) || (!small && WORDS.has(caps)) ? all : `${letters(small + caps)}${many && "'s"}`))
    // Letters that are no word are names in a formula, such as mx and dy. The voice would pass over them.
    .replace(/(?<![\p{L}\d.'’-])(?!(?:vs|mr|mrs|ms|dr|st|hmm|shh|nth|pm)\b)(?:[bcdfghjklmnpqrstvwxz]{2,3}|xyz?|yx|dy|yz)(?![\p{L}'’])/gu, (w) => letters(w))
    .replace(/\bK(a|b|w|p|c|sp|eq|m|d)\b/g, (w) => letters(w))
    // The letter A, as a name or a mark. The word would be said "uh".
    .replace(/\b[aA](?= (?:equals|plus|minus|times|over|squared|cubed|sub|divided|and|or|is|to)\b|[,):])/g, 'ay').replace(/(?<=[\p{Ll}\d,] )A\b(?![.'’])/gu, 'ay')
    .replace(/[\u0370-\u03ff≤≥≠≈±×·÷−∞→⇌⇒∈∝∂∇∑∫√°µ]/g, (c) => (SIGNS[c] ? ` ${SIGNS[c]} ` : c))
    .replace(/[^\s]+/g, (w) => (own(w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, '')) ? w : w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))
    .replace(/ {2,}/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim()
}

// ---------------------------------------------------------------- the voice

const here = dirname(fileURLToPath(import.meta.url))
let ready: Promise<{ engine: Engine; lexicon: Lexicon }> | undefined
/** About 2 MB of files and a tenth of a second, so it waits for the first press. */
function load() {
  return ready ??= (async () => {
    const dir = [join(here, 'voice'), join(here, '../../vendor/heart/data')].find(existsSync)
    if (!dir) throw new Error('The voice is not in this copy of ProfX.')
    const file = (name: string) => new Uint8Array(readFileSync(join(dir, name)))
    await loadTokenizer(JSON.parse(new TextDecoder().decode(file('tokenizer.json'))))
    const lexicon: Lexicon = parsePlx3(file('us_neon.plx3'), { wasmBytes: await WebAssembly.compile(file('plx3_nn.wasm')) })
    return { lexicon, engine: await createV5Engine(file('v59_hq.pdn5'), { wasm: file('pdn_v5.wasm'), relaxed: false }) as Engine }
  })()
}

/** One sentence at a time: the words of one student may not reach another's. */
let line: Promise<unknown> = Promise.resolve()
const inTurn = <T,>(run: () => Promise<T>): Promise<T> => { const mine = line.then(run); line = mine.catch(() => undefined); return mine }

const weight = (sounds: string) => [...sounds].reduce((sum, c) => sum + (VOWEL.test(c) ? 1.6 : 'ˈˌ'.includes(c) ? 0.3 : /[,.;:!?]/.test(c) ? 3 : 1), 0)
const QUIET = 0.02

/** `marks`: where each word starts in the text, and the second it is said. */
export type Said = { sound: Float32Array; marks: [at: number, second: number][]; sounds: string }
export function speak(text: string, { rate = 1, sounds = {} }: { rate?: number; sounds?: Sounds } = {}): Promise<Said> {
  return inTurn(async () => {
    const { engine, lexicon } = await load()
    const own = new Map<string, string>()
    // `spelled` writes the letter A as ay, which would be said as I.
    const here = new Map([['ay', 'ˈA']])
    const put = (to: Map<string, string>, words: Iterable<[string, string]>) => { for (const [word, ipa] of words) { const s = sound(ipa); if (s) to.set(word.replaceAll('’', "'"), s) } }
    put(own, KNOWN)
    put(own, Object.entries(sounds))
    for (const [phrase, words] of PHRASES) if (phrase.test(text)) put(here, Object.entries(words))
    // A name may also be an ordinary word: Said, He. In its phrase only the one with the capital counts.
    const exact = (w: string) => here.get(w) ?? here.get(w.toLowerCase()) ?? own.get(w) ?? own.get(w.toLowerCase()) ?? own.get(w[0]?.toUpperCase() + w.slice(1).toLowerCase())
    // Euler's, alkenes: the sounds of the word with its ending.
    const find = (w: string) => { const base = /^(.{2,}?)'?s$/.exec(w)?.[1]; const s = exact(w); const b = s || !base ? undefined : exact(base); return s ?? (b && b + (/[ptkfθ]$/.test(b) ? 's' : /[szʃʒʧʤ]$/.test(b) ? 'ᵻz' : 'z')) }
    useFullLexicon({ get: (w: string) => find(w) ?? lexicon.get(w), has: (w: string) => find(w) !== undefined || lexicon.has(w) }, { get: () => undefined, has: () => false })
    const says = async (t: string) => (await g2p(spelled(t, (w) => find(w.replaceAll('’', "'")) !== undefined))) as string
    const all = await says(text)
    if (!weight(all)) return { sound: new Float32Array(0), marks: [], sounds: all }
    const raw = engine.synth(tokenize(all), rate)
    let from = raw.findIndex((v) => Math.abs(v) > QUIET)
    let to = raw.findLastIndex((v) => Math.abs(v) > QUIET)
    if (from < 0) [from, to] = [0, raw.length]
    const marks: Said['marks'] = []
    for (const w of text.matchAll(/[\p{L}\p{N}]\S*/gu)) marks.push([w.index, Math.round((0.05 + (Math.min(1, weight(await says(text.slice(0, w.index))) / weight(all)) * (to - from)) / RATE) * 100) / 100])
    // The voice leaves about a second of silence around a sentence, which makes a lesson drag.
    return { sound: raw.slice(Math.max(0, from - 0.05 * RATE), to + 0.3 * RATE), marks, sounds: all }
  })
}

/** Eight bits for each moment, half the size, as telephones do it. */
export function packed(sound: Float32Array): string {
  return Buffer.from(Uint8Array.from(sound, (v) => { const x = Math.max(-1, Math.min(1, v)); return Math.round((Math.sign(x) * Math.log1p(255 * Math.abs(x)) / Math.log(256) + 1) * 127.5) })).toString('base64')
}
