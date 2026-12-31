/** What a whole sitting shows and no single answer does. Worked out from the record each time, never stored, and every sign carries its evidence. */
import { alone, type Attempt } from './student.ts'

export type Sign = 'help_every_time' | 'up_and_down' | 'fading' | 'racing'
export type Sitting = {
  /** Minutes at work. Long pauses do not count. */
  minutes: number
  asked: number
  /** The same for the idea in hand. */
  here: { asked: number; minutes: number }
  signs: Partial<Record<Sign, string>>
}

const MINUTE = 60_000
/** A longer gap starts a new sitting. */
const BREAK = 30 * MINUTE
/** They were away, not thinking. */
const AWAY = 10 * MINUTE
/** Nobody reads a question and its options this fast. */
const TOO_FAST = 4

const solo = (a: Attempt) => a.result === 'right' && alone(a) && a.confidence !== 1
const worth = (list: Attempt[]) => list.reduce((sum, a) => sum + (a.result === 'wrong' ? 0 : a.result === 'right' && alone(a) ? 1 : 0.5), 0) / list.length

/** Clearly worse at the end than before, on more than one idea, so it is not just one hard topic. */
function faded(list: Attempt[]): boolean {
  const [before, last] = [list.slice(0, -8), list.slice(-8)]
  return before.length >= 12 && worth(before) - worth(last) >= 0.4 && new Set(last.filter((a) => !solo(a)).map((a) => a.idea)).size > 1
}

export function readSitting(attempts: readonly Attempt[], now: string, focus?: string): Sitting {
  const sorted = [...attempts].sort((a, b) => a.at.localeCompare(b.at))
  const time = (a: Attempt) => Date.parse(a.at)
  let start = sorted.length
  let next = Date.parse(now)
  while (start && next - time(sorted[start - 1]!) < BREAK) next = time(sorted[--start]!)

  const here = { asked: 0, minutes: 0 }
  let minutes = 0
  const seen = new Set<string>()
  const list: Attempt[] = []
  for (const [i, a] of sorted.slice(start).entries()) {
    const gap = i ? time(a) - time(sorted[start + i - 1]!) : 0
    const spent = gap > AWAY ? 0 : gap / MINUTE
    minutes += spent
    if (a.idea === focus) here.minutes += spent
    // The board saves a second try as a new answer. It is still one question, and the first try is the honest one.
    const key = `${a.lesson}:${a.question}`
    if (seen.has(key)) continue
    seen.add(key)
    list.push(a)
  }

  const mine = list.filter((a) => a.idea === focus)
  here.asked = mine.length
  const signs: Sitting['signs'] = {}
  const four = mine.slice(-4)
  if (four.length === 4 && four.every((a) => a.result === 'right' && !alone(a))) signs.help_every_time = 'the last 4 on this idea were right, each with help'
  // With fewer answers than this, plain chance looks the same.
  const twelve = mine.slice(-12)
  const good = twelve.filter(solo).length
  if (twelve.length === 12 && good >= 4 && !twelve.some((a, i) => i > 0 && solo(a) && solo(twelve[i - 1]!))) signs.up_and_down = `${good} of the last 12 on this idea were right alone, never two in a row`
  if ((minutes >= 40 || list.length >= 25) && faded(list) && faded(list.slice(0, -3))) signs.fading = `${list.length} questions in about ${Math.round(minutes)} minutes, and the last 8 went clearly worse than before, on more than one idea`
  const three = list.slice(-3)
  if (three.length === 3 && three.every((a) => a.result === 'wrong' && a.seconds !== undefined && a.seconds < TOO_FAST)) signs.racing = `the last 3 were wrong, each answered in under ${TOO_FAST} seconds`
  return { minutes: Math.round(minutes), asked: list.length, here: { asked: here.asked, minutes: Math.round(here.minutes) }, signs }
}
