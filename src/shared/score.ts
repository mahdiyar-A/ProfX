/** Marks an answer. Runs in the screen for an instant reply and again on the server, which keeps the record. */
import { near, type Answer, type Question } from './lesson.ts'
import { formula } from './math.ts'
import { plain, powers } from './words.ts'

export type Result = 'right' | 'partly' | 'wrong' | 'ungraded'
export type Mark = { result: Result; mistake?: string; say?: string }

const LETTER = /\p{L}/u

/** The same mixed order every time a question is drawn, so nothing jumps after a reload. */
export function shuffled(count: number, seed: string): number[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619)
  const random = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^= h >>> 16) >>> 0) / 4294967296 }
  const out = Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!] }
  return out
}
export const LETTERS = 'ABCDEFGHIJKL'

/** What they typed in the chat, as the card would have sent it: "B", "option c", "A and D", "line 3" or the words of an option. Undefined when it takes a person to read it. */
export function typed(q: Pick<Question, 'answer' | 'id' | 'ask'>, said: string): unknown {
  const a = q.answer
  const s = said.trim()
  if (a.type === 'number' || a.type === 'blank') return s
  if (a.type === 'spot') { const line = /^(?:line\s*)?(\d+)[.)]?$/i.exec(s)?.[1]; return line && Number(line) <= a.lines.length && Number(line) > 0 ? Number(line) - 1 : undefined }
  if (a.type !== 'choice' && a.type !== 'many') return undefined
  // The letters stand for the order on the card, not the order the teacher wrote them in.
  const order = shuffled(a.options.length, q.id ?? q.ask)
  const words = a.options.findIndex((o) => tidy(o.text) === tidy(s))
  const letters = /^(?:(?:option|answer|it's|its|i think|i say|i pick|i choose)\s+)?(\(?[a-l]\)?(?:(?:\s*(?:,|&|\+|and)\s*)\(?[a-l]\)?)*)(?:[.!)]?$|[.,:;)]\s|\s+(?:because|since)\b)/i.exec(s)?.[1]?.replace(/and|[^a-l]/gi, '').toUpperCase()
  const picked = words >= 0 ? [words] : [...new Set(letters)].map((l) => order[LETTERS.indexOf(l)])
  if (!picked.length || picked.includes(undefined)) return undefined
  return a.type === 'many' ? picked : picked.length === 1 ? picked[0] : undefined
}

/** Forgives case, accents, spacing, articles and end punctuation, but nothing that changes meaning. */
export function tidy(s: string): string {
  return plain(powers(s))
    .replace(/(?<!["`.,;:?])["`.,;:?]+(?=\s|$)|^["'’`]+/g, '')
    // After one letter these are maths: f' and n!
    .replace(/(\p{L}{2}|\p{L}'\p{L})['’!]+(?=\s|$)/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|an?) (?=\S)/, '')
}

/** Forgives a doubled letter or two swapped neighbours in a long word. Any other letter can make a different word: methanol, ethanol. */
function oneSlip(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false
  const single = (w: string) => w.replace(/(.)\1/gu, '$1')
  if (a.length !== b.length) return single(a) === single(b)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  let j = 0
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const restA = a.slice(i, a.length - j)
  const restB = b.slice(i, b.length - j)
  return i > 0 && restA.length === 2 && restA === [...restB].reverse().join('')
}

/** Reads "1,200", "3/4", "2e3", "50%" and "12 ms" the way a person would. */
export function readNumber(raw: string, unit?: string): number {
  let s = plain(powers(raw)).trim().replace(/^[a-z]\w*\s*=\s*/, '').replace(/^\$\s*/, '')
  if (unit && s.endsWith(plain(unit))) s = s.slice(0, -plain(unit).length).trim()
  const mixed = /^(-?)(\d+) (\d+)\/(\d+)$/.exec(s)
  if (mixed) return Number(`${mixed[1]}1`) * (Number(mixed[2]) + Number(mixed[3]) / Number(mixed[4]))
  if (/^-?\d{1,3}([ ']\d{3})+([.,]\d+)?$/.test(s)) s = s.replace(/[ ']/g, '')
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.')
  const percent = s.endsWith('%')
  if (percent) s = s.slice(0, -1).trim()
  // Two numbers side by side would be read as a product.
  if (!s || /\d\s+[\d.]/.test(s)) return NaN
  try {
    const f = formula(s)
    const value = f.names.length ? NaN : f.at({})
    return percent && unit !== '%' && unit !== 'percent' ? value / 100 : value
  } catch {
    return NaN
  }
}

const indexes = (r: unknown, limit: number): number[] | null =>
  Array.isArray(r) && r.every((n) => Number.isInteger(n) && n >= 0 && n < limit) ? (r as number[]) : null

export function score(question: Pick<Question, 'answer'>, response: unknown): Mark {
  const a: Answer = question.answer
  if (typeof response === 'string' && response.length > 500 && a.type !== 'explain') return { result: 'ungraded', say: 'That is too long for this question.' }
  switch (a.type) {
    case 'choice': {
      const picked = Number.isInteger(response) ? a.options[response as number] : undefined
      if (!picked) return { result: 'ungraded' }
      return { result: picked.right ? 'right' : 'wrong', ...(picked.mistake && !picked.right && { mistake: picked.mistake }), ...(picked.say && { say: picked.say }) }
    }
    case 'many': {
      const picked = indexes(response, a.options.length)
      if (!picked) return { result: 'ungraded' }
      const chosen = new Set(picked)
      const wrongPick = a.options.find((o, i) => chosen.has(i) && !o.right)
      const hits = a.options.filter((o, i) => chosen.has(i) && o.right).length
      const needed = a.options.filter((o) => o.right).length
      if (!wrongPick && hits === needed) return { result: 'right' }
      return { result: hits > 0 && !(wrongPick && hits < needed) ? 'partly' : 'wrong', ...(wrongPick?.mistake && { mistake: wrongPick.mistake }), ...(wrongPick?.say && { say: wrongPick.say }) }
    }
    case 'number': {
      const given = typeof response === 'number' ? response : typeof response === 'string' ? readNumber(response, a.unit) : NaN
      if (!Number.isFinite(given)) return { result: 'ungraded', say: 'Type a number, for example 0.75 or 3/4.' }
      const right = formula(a.value).at({})
      // "25%" is right whether the key was written as 25 or as 0.25.
      const asPercent = !/^(%|percent)$/i.test(a.unit?.trim() ?? '') && typeof response === 'string' && response.trim().endsWith('%') && Math.abs(right) > 1 && near(given * 100, right, a.tolerance)
      if (near(given, right, a.tolerance) || asPercent) return { result: 'right' }
      const trap = a.traps.find((t) => near(given, formula(t.value).at({}), a.tolerance))
      return trap ? { result: 'wrong', mistake: trap.mistake, say: trap.say } : { result: 'wrong' }
    }
    case 'blank': {
      if (typeof response !== 'string' || !response.trim()) return { result: 'ungraded' }
      const given = tidy(response)
      const accepted = a.accept.map(tidy)
      if (accepted.includes(given)) return { result: 'right' }
      // "Vagus (X)": both the name and what is in the brackets have to be right.
      const both = /^([^()]+)\(([^()]+)\)[.!]?$/.exec(response.trim())
      if (both && [both[1]!, both[2]!].every((part) => accepted.includes(tidy(part)))) return { result: 'right' }
      const close = accepted.find((w) => LETTER.test(w) && oneSlip(w, given))
      return close ? { result: 'right', say: `Spelling: ${a.accept[accepted.indexOf(close)]}` } : { result: 'wrong' }
    }
    case 'order': {
      const order = indexes(response, a.items.length)
      if (!order || new Set(order).size !== a.items.length) return { result: 'ungraded' }
      const rules = a.before ?? a.items.slice(1).map((_, i) => [i, i + 1] as const)
      const place = order.reduce<number[]>((p, item, at) => { p[item] = at; return p }, [])
      const broken = rules.filter(([x, y]) => place[x]! > place[y]!)
      if (!broken.length) return { result: 'right' }
      const [x, y] = broken[0]!
      return { result: broken.length === 1 && rules.length > 2 ? 'partly' : 'wrong', say: `"${a.items[x]}" has to come before "${a.items[y]}".` }
    }
    case 'sort': {
      const groups = Array.isArray(response) && response.length === a.items.length ? indexes(response, a.groups.length) : null
      if (!groups) return { result: 'ungraded' }
      const wrong = a.items.filter((item, i) => item.group !== groups[i])
      if (!wrong.length) return { result: 'right' }
      return { result: wrong.length === 1 && a.items.length > 2 ? 'partly' : 'wrong', say: `Look again at "${wrong[0]!.text}".` }
    }
    case 'spot':
      if (!Number.isInteger(response) || (response as number) < 0 || (response as number) >= a.lines.length) return { result: 'ungraded' }
      return { result: response === a.wrong ? 'right' : 'wrong' }
    case 'explain':
      return { result: 'ungraded' }
  }
}

/** Could someone get this right without knowing it? One lucky click must not count as knowing. */
export function guessable(a: Answer): boolean {
  return a.type === 'choice' || a.type === 'spot' || (a.type === 'sort' && a.items.length < 4)
}
