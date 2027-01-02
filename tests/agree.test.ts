/** The record, the teacher, the exam plan and the mark must all pull the same way. Each case here once pulled two ways. */
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Intent } from '../src/server/brain.ts'
import { startHttp } from '../src/server/http.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { stateOf, type Attempt } from '../src/server/student.ts'
import { choice } from './helpers.ts'

const START = Date.parse('2027-01-10T12:00:00Z')
const HOUR = 3_600_000
const idea = (name: string, needs: string[] = []) => ({ name, also: [], kind: 'concept' as const, gist: 'g', needs, quotes: [], mistakes: [] })
const check = (about: string, n = 1) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ...choice(`${about} ${i}?`), idea: about } }))
const typed = (about: string, n = 1) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ask: `${about} ${i}?`, because: 'b', idea: about, answer: { type: 'number', value: 1 } } }))
const told = (about: string, n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ask: `${about} ${i}?`, because: 'b', idea: about, answer: { type: 'explain', points: ['p'] } } }))

async function person(ideas = [idea('Base'), idea('Top', ['Base']), idea('Other')]) {
  const store = sqliteStore(':memory:')
  let time = START
  let sent = 0
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const room = () => { time += 60_000; return Room.open(store, code, now) }
  const save = async (course: string, some: ReturnType<typeof idea>[]) => { await (await room()).saveIdeas(some, course) }
  if (ideas.length) await save('C', ideas)
  const open = async (steps: unknown[], course = 'C') => (await (await room()).teach({ title: 'L', purpose: 'teach', course, ideas: [], steps, complete: true })).lesson.id
  const answer = async (lesson: string, i: number, right: boolean, more: { hints?: number; seconds?: number } = {}) => {
    const r = await room()
    const q = (await r.lesson(lesson)).lesson.steps[i]!.question!
    return r.answer(lesson, { attempt: `attempt-${++sent}`, question: q.id!, response: q.answer.type === 'number' ? (right ? '1' : '5') : right ? 0 : 1, hints: 0, helped: false, ...more })
  }
  const next = async (intent: Intent, more: object = {}) => (await room()).next({ intent, course: 'C', graded: 'no', ...more })
  /** Shown alone, twice, without a miss. */
  const knows = async (name: string, course = 'C') => { const l = await open(typed(name, 2), course); await answer(l, 0, true); await answer(l, 1, true); return l }
  return { room, save, open, answer, next, knows, wait: (hours: number) => { time += hours * HOUR }, at: (hours: number) => new Date(time + hours * HOUR).toISOString() }
}

describe('what counts as knowing', () => {
  let n = 0
  const level = (...list: [Attempt['result'], Partial<Attempt>?][]) => stateOf(list.map(([result, more], i) => ({ id: `${++n}`, at: new Date(START + i * 60_000).toISOString(), lesson: 'l', question: `q${n}`, idea: 'a', result, hints: 0, helped: false, newContext: false, guessable: false, ...more })), new Date(START + HOUR).toISOString()).level
  it('asks for one more in a row after a miss', () => {
    expect(level(['right'], ['right'])).toBe('practised')
    expect(level(['wrong'], ['right'], ['right'])).toBe('learning')
    expect(level(['wrong'], ['right'], ['right'], ['right'])).toBe('practised')
  })
  it('does not count a pick faster than anyone reads, but counts a quick typed answer', () => {
    const pick = (seconds: number): [Attempt['result'], Partial<Attempt>] => ['right', { guessable: true, seconds }]
    expect(level(pick(2), pick(2), pick(2))).toBe('learning')
    expect(level(pick(9), pick(9), pick(9))).toBe('practised')
    expect(level(['right', { seconds: 2 }], ['right', { seconds: 2 }])).toBe('practised')
  })
})

describe('what the teacher notices changes the move', () => {
  it('tired again: something easy, then a stop, never a new idea', async () => {
    const s = await person()
    await s.knows('Base')
    expect((await s.next('teach', { noticed: ['tired'] })).kind).toBe('take_a_break')
    expect(await s.next('teach', { noticed: ['tired'] })).toMatchObject({ kind: 'review', idea: 'base' })
    expect(await s.next('teach', { noticed: ['tired'] })).toMatchObject({ kind: 'wrap_up', steps: [] })
    expect((await s.next('cheatsheet', { noticed: ['tired'] })).kind).toBe('cheat_sheet')
  })
  it('tired twice with nothing known yet: no question, just a stop', async () => {
    const s = await person()
    await s.next('teach', { noticed: ['tired'] })
    expect((await s.next('teach', { noticed: ['tired'] })).kind).toBe('wrap_up')
  })
  it('too much at once: joins up, then stops, and a quiz they ask for still comes first', async () => {
    const s = await person()
    expect((await s.next('teach', { idea: 'Top', noticed: ['overloaded'] })).kind).toBe('brief')
    expect((await s.next('teach', { idea: 'Top', noticed: ['overloaded'] })).kind).toBe('wrap_up')
    expect((await s.next('quiz', { noticed: ['overloaded'] })).kind).toBe('quiz')
  })
  it('lost the thread gets the same in fewer words, trouble with the form gets one exam question, each once', async () => {
    const s = await person()
    for (const [what, kind] of [['lost_thread', 'brief'], ['exam_form', 'practise']] as const) {
      const first = await s.next('teach', { idea: 'Top', noticed: [what] })
      expect(first.kind).toBe(kind)
      expect((await s.next('teach', { idea: 'Top', noticed: [what] })).rule).not.toBe(first.rule)
    }
  })
  it('says they know the basic: goes straight to what they came for', async () => {
    const s = await person([idea('Base'), idea('Top', ['Base']), idea('Moles'), idea('Titration', ['Moles'])])
    expect(await s.next('teach', { idea: 'Top', minutes: 60 })).toMatchObject({ kind: 'fix_basic', idea: 'base' })
    expect(await s.next('teach', { idea: 'Top', noticed: ['knows_it'] })).toMatchObject({ rule: 'knows the basic', idea: 'top' })
    // Each basic is asked about once, not one basic per sitting.
    expect(await s.next('teach', { idea: 'Titration' })).toMatchObject({ kind: 'fix_basic', idea: 'mole' })
    expect((await (await person()).next('teach', { idea: 'Top', minutes: 30 })).kind).not.toBe('fix_basic')
  })
  it('wants to stay: the next idea is offered once, then it stays', async () => {
    const s = await person([idea('Valves'), idea('Flow')])
    const lesson = await s.knows('Valves')
    await s.next('teach', { lesson, minutes: 60 })
    const kinds: string[] = []
    for (let i = 0; i < 3; i++) kinds.push((await s.next('teach', { lesson, idea: 'Valves' })).rule)
    expect(kinds).toContain('stays here')
    // It is not offered again after every answer, and naming another idea still moves on.
    await (await s.room()).changeLesson(lesson, { add: typed('Valves', 4).slice(2) as never, complete: true })
    for (const i of [2, 3]) {
      await s.answer(lesson, i, true)
      expect((await s.next('teach', { lesson, idea: 'Valves' })).rule).toBe('stays here')
    }
    expect((await s.next('teach', { lesson, idea: 'Flow' })).idea).toBe('flow')
  })
  it('wanting to get through a ProfX quiz is not a question about marks', async () => {
    const s = await person()
    const quiz = (await (await s.room()).teach({ title: 'Q', purpose: 'quiz', course: 'C', ideas: [], steps: check('Base', 3), complete: true })).lesson.id
    expect((await s.next('quiz', { lesson: quiz, graded: 'unknown', noticed: ['just_answer'] })).rule).toBe('quiz still open')
  })
  it('a new quiz after racing starts with a slower question', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 3))
    for (let i = 0; i < 3; i++) await s.answer(lesson, i, false, { seconds: 2 })
    expect(await s.next('quiz')).toMatchObject({ kind: 'quiz', how: expect.stringContaining('too fast to read') })
  })
})

describe('near an exam', () => {
  it('the day before: what they had, then stop, and something new only when they name it', async () => {
    const s = await person([idea('Main'), idea('Old'), idea('Third')])
    await s.knows('Main')
    await s.next('teach', { deadline: s.at(40) })
    s.wait(20)
    const day = await s.next('teach')
    expect(day).toMatchObject({ kind: 'review', idea: 'main' })
    expect(await (await s.room()).plan('C')).toMatchObject({ today: ['Main'], last: true })
    await s.answer(await s.open(typed('Main')), 0, true)
    expect(await s.next('teach')).toMatchObject({ rule: 'last day done', kind: 'wrap_up' })
    expect((await s.next('teach', { idea: 'Old' })).idea).toBe('old')
    expect((await s.next('quiz')).kind).toBe('quiz')
  })
  it('takes the first idea of today\'s plan on other days too', async () => {
    const s = await person(['A', 'B', 'D', 'E'].map((x) => idea(x)))
    await s.next('teach', { deadline: s.at(24 * 6) })
    for (let day = 0; day < 4; day++) {
      s.wait(8)
      const { today } = await (await s.room()).plan('C')
      const move = await s.next('teach')
      expect(move.idea).toBe(today![0]!.toLowerCase())
      await s.knows(today![0]!)
    }
  })
  it('forgets the goal once its exam is over', async () => {
    const s = await person()
    await (await s.room()).learnAbout({ goal: 'pass the midterm' }, 'C')
    await s.next('teach', { deadline: s.at(48) })
    expect((await (await s.room()).about('C')).goal).toBe('pass the midterm')
    s.wait(72)
    expect((await (await s.room()).about('C')).goal).toBeUndefined()
    await (await s.room()).learnAbout({ goal: 'do well in the final' }, 'C')
    expect((await (await s.room()).about('C')).goal).toBe('do well in the final')
  })
  it('finds the course with the next exam, but not in the middle of something', async () => {
    const s = await person()
    await s.save('History', [idea('War')])
    await s.next('teach', { deadline: s.at(24 * 12), course: 'History' })
    await s.next('teach', { deadline: s.at(13) })
    expect(await (await s.room()).nearestExam()).toBeUndefined()
    s.wait(1)
    expect(await (await s.room()).nearestExam()).toBe('C')
    s.wait(24)
    expect(await (await s.room()).nearestExam()).toBe('History')
  })
})

describe('coming back', () => {
  it('opens the lesson that was never started, and a new one once it was', async () => {
    const s = await person()
    const lesson = await s.open(check('Top', 2))
    s.wait(20)
    const back = await s.next('resume')
    expect(back).toMatchObject({ rule: 'lesson never started', kind: 'show' })
    expect(back.how).toContain(lesson)
    await s.answer(lesson, 0, false)
    s.wait(20)
    expect((await s.next('resume')).rule).not.toBe('lesson never started')
  })
  it('leaves a lesson older than a week alone', async () => {
    const s = await person()
    await s.open(check('Top', 2))
    s.wait(24 * 8)
    expect((await s.next('resume')).rule).not.toBe('lesson never started')
  })
})

describe('over the tools', () => {
  let http: Server
  let client: Client
  let time = START
  const store = sqliteStore(':memory:')
  beforeAll(async () => {
    http = await startHttp({ store, screens: { lesson: 'l', files: 'f' }, now: () => new Date(time).toISOString() }, { port: 0, host: '127.0.0.1', perMinute: 100_000 })
    client = new Client({ name: 'test', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`)))
  })
  afterAll(async () => { await client.close(); http.close(); await store.close() })
  const call = async (name: string, args: Record<string, unknown>) => {
    time += 60_000
    const r = await client.callTool({ name, arguments: args })
    return { text: (r.content as { text: string }[]).map((c) => c.text).join('\n'), error: !!r.isError }
  }
  const begin = async (course: string, ideas: object[]) => {
    const student = /student: (profx-\S+)/.exec((await call('next_step', { intent: 'teach', course })).text)![1]!
    await call('save_ideas', { student, course, ideas })
    return student
  }
  const move = (t: string) => /NEXT MOVE: (.*)/.exec(t)![1]!

  it('needs to hear whether they did it alone, and saves nothing until then', async () => {
    const student = await begin('Maths', [{ name: 'Chain Rule', gist: 'g' }, { name: 'Next Thing', gist: 'g' }])
    const say = (n: number, more: object = {}) => call('grade_answer', { student, idea: 'Chain Rule', asked: `q${n}`, answer: `a${n}`, covered: [true], ...more })
    const refused = await say(0)
    expect(refused).toMatchObject({ error: true, text: expect.stringContaining('alone') })
    expect((await call('show', { student, what: 'progress' })).text).toContain('Chain Rule: new')
    const moves: string[] = []
    for (let i = 1; i <= 6; i++) {
      const marked = await say(i, { alone: true })
      moves.push(move(marked.text))
      // Asked again about the same answer, the step is the same, also without a lesson.
      expect(move((await call('next_step', { student, intent: 'teach', course: 'Maths', idea: 'Chain Rule' })).text)).toBe(moves.at(-1))
    }
    expect(moves.join()).not.toMatch(/less_help|park_it|worked_example/)
    expect(moves.join()).toContain('"Chain Rule"')
  })
  it('an answer given in the chat gives the same step when the lesson is named only afterwards', async () => {
    for (const [course, steps] of [['Bare', 0], ['Board', 1]] as const) for (const right of [false, true]) {
      const student = await begin(`${course} ${right}`, [{ name: 'Torque', gist: 'g' }, { name: 'Levers', gist: 'g' }])
      const lesson = /lesson[_ ]?(?:id)?[:=]? ?"?([\w-]{8,})/i.exec((await call('teach', { student, course: `${course} ${right}`, title: 'L', purpose: 'teach', ideas: [], steps: steps ? check('Torque', 1) : [{ kind: 'explain', say: 'x', idea: 'Torque' }] })).text)![1]!
      const marked = move((await call('grade_answer', { student, idea: 'Torque', asked: 'q', answer: 'a', covered: [right], alone: true })).text)
      for (const more of [{ lesson }, { lesson, idea: 'Torque' }]) expect(move((await call('next_step', { student, intent: 'teach', ...more })).text)).toBe(marked)
    }
  })
  it('a past exam, what is ruled out and a plain no to the search all go through', async () => {
    const student = await begin('Bio', [{ name: 'Cells', gist: 'g' }, { name: 'Genetics', gist: 'g' }])
    expect((await call('save_findings', { student, course: 'Bio', searched: false })).error).toBe(false)
    await call('save_findings', { student, course: 'Bio', searched: false, findings: [{ idea: 'Genetics', says: 'will not be on it', from: 'professor', where: 'in class', points: 'less' }] })
    const exam = (await call('next_step', { student, intent: 'exam', course: 'Bio' })).text
    expect(exam).toContain('Said not to be on it: Genetics')
    expect(exam).not.toMatch(/Genetics: (high|medium|low)/)
    expect(exam).toMatch(/Path .*Cells → Genetics/)
  })
  it('the day before, it says what has to wait and starts none of it', async () => {
    const student = await begin('Econ', [{ name: 'Elasticity', gist: 'g' }, { name: 'Surplus', gist: 'g' }])
    for (const n of [1, 2]) {
      await call('grade_answer', { student, idea: 'Elasticity', asked: `q${n}`, answer: `a${n}`, covered: [true], alone: true })
    }
    const ask = async (more = {}) => (await call('next_step', { student, intent: 'catchup', course: 'Econ', ...more })).text
    time += 20 * HOUR
    const first = await ask({ about: { deadline: new Date(time + 24 * HOUR).toISOString() } })
    expect(first).toContain('NEXT MOVE: review on "Elasticity"')
    expect(first).toContain('Never shown yet: Surplus.')
    await call('grade_answer', { student, idea: 'Elasticity', asked: 'q3', answer: 'a', covered: [true], alone: true })
    const stop = await ask()
    expect(stop).toContain('NEXT MOVE: wrap_up')
    expect(stop).toContain('Never shown yet: Surplus.')
    expect(stop).not.toMatch(/Path|take it next/)
  })
  it('asked what to study in words that name no idea, it points to the next exam', async () => {
    const student = await begin('Chem', [{ name: 'Atoms', gist: 'g' }, { name: 'Bonds', gist: 'g' }])
    await call('next_step', { student, intent: 'teach', course: 'Chem', about: { deadline: new Date(time + 30 * HOUR).toISOString() } })
    time += HOUR
    await call('save_ideas', { student, course: 'War', ideas: [{ name: 'Treaty', gist: 'g' }] })
    for (const ask of [{ intent: 'resume' }, { intent: 'resume', topic: 'what to study now' }, { intent: 'map', topic: 'what to study first across my courses' }, { intent: 'catchup', topic: 'what to study now' }]) {
      time += HOUR
      const { text } = await call('next_step', { student, ...ask })
      expect(text).toContain('Next exam: Chem, 2027-')
      expect(text).not.toContain('Nothing is saved here')
    }
    time += HOUR
    expect((await call('next_step', { student, intent: 'teach', topic: 'Bonds' })).text).not.toContain('Next exam')
  })
  it('names the course it chose when none was named', async () => {
    const student = await begin('History', [{ name: 'War', gist: 'g' }])
    await call('next_step', { student, intent: 'teach', course: 'History', about: { deadline: new Date(time + 12 * 24 * HOUR).toISOString() } })
    await call('next_step', { student, intent: 'teach', course: 'Calculus', about: { deadline: new Date(time + 13 * HOUR).toISOString() } })
    time += HOUR
    expect((await call('next_step', { student, intent: 'resume' })).text).not.toContain('Course: ')
    time += HOUR
    expect((await call('next_step', { student, intent: 'catchup' })).text).toContain('Course: Calculus, because its exam comes first')
  })
})

it('random sittings: the mark and the next step agree, tired never opens a new idea, nothing repeats for ever', async () => {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  let compared = 0
  for (let run = 0; run < 12; run++) {
    const s = await person([idea('Base'), idea('Top', ['Base']), idea('Other'), idea('Last', ['Other'])])
    const lesson = await s.open([...told('Base', 20), ...told('Top', 20)])
    const moves: string[] = []
    for (let i = 0; i < 20; i++) {
      const at = random() < 0.5 ? i : 20 + i
      const r = await s.room()
      const question = (await r.lesson(lesson)).lesson.steps[at]!.question!.id!
      await r.answer(lesson, { attempt: `random-${run}-${i}`, question, response: `words ${i}`, hints: random() < 0.3 ? 1 : 0, helped: false })
      const marked = (await (await s.room()).grade(lesson, question, [random() < 0.6], {})).move
      const then = await s.next('teach', { lesson })
      expect({ kind: then.kind, idea: then.idea }).toEqual({ kind: marked.kind, idea: marked.idea })
      compared++
      // This student keeps answering here, also when offered something else.
      if (then.idea === 'base' || then.idea === 'top') moves.push(`${then.kind}:${then.idea}`)
      if (random() < 0.1) expect(['take_a_break', 'review', 'wrap_up']).toContain((await s.next('teach', { lesson, noticed: ['tired'] })).kind)
    }
    expect(moves.filter((m, i) => i >= 6 && moves.slice(i - 6, i).every((x) => x === m))).toEqual([])
  }
  expect(compared).toBe(240)
})
