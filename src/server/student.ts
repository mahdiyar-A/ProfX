/** What a student has shown, worked out from their answers. The level is never stored, so it can never disagree with the record. */
export type Level = 'new' | 'learning' | 'practised' | 'proven'

export type Attempt = {
  id: string
  at: string
  lesson: string
  question: string
  idea: string
  result: 'right' | 'partly' | 'wrong'
  mistake?: string
  /** 1 guessing, 2 fairly sure, 3 certain */
  confidence?: 1 | 2 | 3
  hints: number
  /** The answer, a worked solution or the teacher's help came first. */
  helped: boolean
  newContext: boolean
  guessable: boolean
  answer?: string
  /** From seeing the question to answering it, when the screen knows. */
  seconds?: number
}

export type IdeaState = { level: Level; due?: string; isDue: boolean; unaided: number; tries: number }

const DAY = 86_400_000
/** Days to wait after each successful day of recall. */
const GAPS = [1, 3, 7, 14, 30, 60]
/** A night's sleep apart, without punishing someone who studies at 11 pm and again at 8 pm. */
const LATER_DAY = 0.75 * DAY

/** Nobody reads a question and its options faster than this, in seconds. */
export const TOO_FAST = 4
/** A quick typed answer still counts: they may just know it. */
const tooFast = (a: Attempt): boolean => a.guessable && a.seconds !== undefined && a.seconds < TOO_FAST
export const alone = (a: Attempt): boolean => a.hints === 0 && !a.helped

export function stateOf(attempts: readonly Attempt[], now: string): IdeaState {
  const sorted = [...attempts].sort((a, b) => a.at.localeCompare(b.at))
  let level: Level = 'new'
  let streak: Attempt[] = []
  let days = 0
  let lastDay = -Infinity
  let practisedAt = Infinity
  let due: number | undefined
  let unaided = 0
  let missed = false
  for (const a of sorted) {
    const at = Date.parse(a.at)
    if (level === 'new') level = 'learning'
    if (a.result === 'wrong') {
      streak = []
      days = 0
      missed = true
      practisedAt = Infinity
      level = 'learning'
      due = at + DAY
      continue
    }
    // Help, half answers and admitted guesses do not count for or against.
    if (a.result === 'partly' || !alone(a) || a.confidence === 1 || tooFast(a)) continue
    unaided++
    if (!streak.some((s) => s.question === a.question && s.lesson === a.lesson)) streak.push(a)
    else if (at - lastDay < LATER_DAY) continue
    if (at - lastDay >= LATER_DAY) {
      days++
      lastDay = at
    }
    // After a miss, two in a row are too often luck.
    const solid = streak.filter((s) => !s.guessable).length
    if (level === 'learning' && (streak.length >= (missed ? 4 : 3) || (streak.length >= (missed ? 3 : 2) && solid >= 1))) {
      level = 'practised'
      practisedAt = at
    }
    if (level === 'practised' && a.newContext && at - Date.parse(streak[0]!.at) >= LATER_DAY && at > practisedAt) level = 'proven'
    due = at + GAPS[Math.min(Math.max(days, 1), GAPS.length) - 1]! * DAY
  }
  return { level, ...(due !== undefined && { due: new Date(due).toISOString() }), isDue: due !== undefined && due <= Date.parse(now), unaided, tries: sorted.length }
}

export type Pattern = { mistake: string; times: number; ideas: string[] }

/** Mistakes that come back, most frequent first. */
export function patterns(attempts: readonly Attempt[]): Pattern[] {
  const found = new Map<string, Pattern>()
  for (const a of attempts) {
    if (a.result === 'right' || !a.mistake) continue
    const key = a.mistake.toLowerCase().trim()
    const p = found.get(key) ?? { mistake: a.mistake, times: 0, ideas: [] }
    p.times++
    if (!p.ideas.includes(a.idea)) p.ideas.push(a.idea)
    found.set(key, p)
  }
  return [...found.values()].sort((a, b) => b.times - a.times)
}

/** How often they were right when they said how sure they were. */
export function calibration(attempts: readonly Attempt[]): Record<1 | 2 | 3, { right: number; of: number }> {
  const out = { 1: { right: 0, of: 0 }, 2: { right: 0, of: 0 }, 3: { right: 0, of: 0 } }
  for (const a of attempts) if (a.confidence) { out[a.confidence].of++; if (a.result === 'right') out[a.confidence].right++ }
  return out
}

/** Things the student was certain about and had wrong, unless they have since got the idea right alone. */
export function falseConfidence(attempts: readonly Attempt[]): Attempt[] {
  const sorted = [...attempts].sort((a, b) => a.at.localeCompare(b.at))
  return sorted.filter((a, i) => a.confidence === 3 && a.result === 'wrong' && !sorted.slice(i + 1).some((b) => b.idea === a.idea && b.result === 'right' && alone(b)))
}
