/** What students really say, and the kind of help each one should get. Plus the ways a student could slip past a question. */
import { expect, it } from 'vitest'
import { HELP, type Intent } from '../src/server/help.ts'
import { format } from '../src/server/guide.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { choice } from './helpers.ts'

type Ask = Parameters<Room['next']>[0]
const idea = (name: string) => ({ name, also: [], kind: 'concept' as const, gist: 'g', needs: [], quotes: [], mistakes: [] })
const check = (about: string, n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ...choice(`${about} ${i}?`), idea: about } }))

async function student() {
  const store = sqliteStore(':memory:')
  let time = Date.parse('2027-01-10T12:00:00Z')
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const room = () => { time += 60_000; return Room.open(store, code, now) }
  const next = async (intent: Intent, more: Partial<Ask> = {}) => (await room()).next({ intent, ...more })
  const open = async (title: string, steps: unknown[], more: object = {}) => (await (await room()).teach({ title, purpose: 'teach', course: 'C', ideas: [], steps, complete: true, ...more } as never)).lesson.id
  let sent = 0
  const answer = async (lesson: string, i: number, more: { hints?: number } = {}) => {
    const r = await room()
    const question = (await r.lesson(lesson)).lesson.steps[i]!.question!.id!
    await r.answer(lesson, { attempt: `a${sent++}`, question, response: 0, hints: 0, helped: false, ...more })
    return question
  }
  return { room, next, open, answer, wait: (hours: number) => { time += hours * 3_600_000 } }
}

const said: [string, Intent, Partial<Ask>, string, string][] = [
  ['what is entropy?', 'brief', { topic: 'entropy' }, 'just explain', 'quick'],
  ['short version of this file', 'brief', { hasMaterial: true }, 'brief', 'quick'],
  ['lecture on cell signalling tomorrow', 'preview', { topic: 'cell signalling' }, 'preview', 'read'],
  ['teach me entropy', 'teach', { topic: 'entropy' }, 'start', 'study'],
  ['let me just read about entropy', 'read', { topic: 'entropy' }, 'read', 'read'],
  ['I missed a week', 'catchup', { topic: 'week 5', hasMaterial: true }, 'no map yet', 'study'],
  ['exam tomorrow and I know nothing', 'catchup', { topic: 'statistics', minutes: 180 }, 'no map yet', 'study'],
  ['which of these two theories is right?', 'teach', { topic: 'two theories' }, 'start', 'study'],
  ['just give me the answer, it is not graded', 'answer', { topic: 'x', graded: 'no', noticed: ['just_answer'] }, 'quick answer', 'quick'],
  ['drill me until I am fast', 'quiz', { topic: 'derivatives' }, 'quiz', 'study'],
  ['stuck on problem 3, it is graded', 'assignment', { topic: 'problem 3', graded: 'yes' }, 'graded work', 'study'],
  ['is my answer right?', 'assignment', { topic: 'an integral', graded: 'no', noticed: ['check_my_work'] }, 'check their work', 'study'],
  ['feedback on my essay', 'write', { hasMaterial: true, graded: 'yes', noticed: ['check_my_work'] }, 'their writing', 'quick'],
  ['help me find a thesis', 'write', { topic: 'trade', graded: 'yes' }, 'their writing', 'quick'],
  ['my code crashes', 'build', { topic: 'linked list', graded: 'yes' }, 'their build', 'quick'],
  ['analyse my lab data', 'build', { hasMaterial: true }, 'their build', 'quick'],
  ['60 bones by Friday', 'memorise', { topic: 'bones' }, 'memorise', 'study'],
  ['got my midterm back', 'results', { hasMaterial: true }, 'results', 'quick'],
  ['practise for my oral exam', 'speak', { topic: 'contract law' }, 'speak', 'study'],
  ['plan my week', 'plan', {}, 'plan the week', 'read'],
  ['I do not know where to start', 'unclear', {}, 'nothing to go on', 'quick'],
]
it.each(said)('"%s"', async (_say, intent, more, rule, mode) => {
  expect(await (await student()).next(intent, more)).toMatchObject({ rule, mode })
})

it('work that may be handed in is never done for them, whatever they call it', async () => {
  for (const [intent, h] of Object.entries(HELP)) {
    if (!('own' in h)) continue
    for (const graded of ['yes', 'unknown'] as const) expect((await (await student()).next(intent as Intent, { topic: 'x', hasMaterial: true, graded })).never.join(' '), `${intent} ${graded}`).toMatch(/graded|for marks/)
  }
})

it('what they say about questions wins, and liking it in two courses carries over to a third', async () => {
  const s = await student()
  expect((await s.next('teach', { topic: 'x', mode: 'quick' })).mode).toBe('quick')
  await (await s.room()).learnAbout({ mode: 'read' }, 'A')
  expect((await (await s.room()).about('C')).mode).toBeUndefined()
  await (await s.room()).learnAbout({ mode: 'read' }, 'B')
  expect((await (await s.room()).about('C')).mode).toBe('read')
})

it('moving on, or a new chat, does not get them past an open question', async () => {
  const s = await student()
  await (await s.room()).saveIdeas([idea('Base'), idea('Other')], 'C')
  const lesson = await s.open('First', check('Base', 3))
  await s.answer(lesson, 0)
  expect(await s.next('teach', { course: 'C' })).toMatchObject({ rule: 'questions passed over', kind: 'show' })
  s.wait(20)
  expect((await s.next('resume')).rule).toBe('questions passed over')
  expect((await (await s.room()).lessonLines()).find((l) => l.id === lesson)).toMatchObject({ state: 'open', answered: 1, of: 3 })
})

it('a hint stays used after the page is opened again', async () => {
  const s = await student()
  const lesson = await s.open('First', check('Base', 1))
  const question = (await (await s.room()).lesson(lesson)).lesson.steps[0]!.question!.id!
  await (await s.room()).hinted(lesson, question, 1)
  await s.answer(lesson, 0, { hints: 0 })
  expect((await (await s.room()).attempts()).at(-1)!.hints).toBe(1)
})

it('answering again after the solution was shown does not count as alone, also for a written answer', async () => {
  const s = await student()
  const written = { ask: 'Why?', because: 'b', idea: 'Base', answer: { type: 'explain', points: ['one', 'two'] } }
  const lesson = await s.open('First', [{ kind: 'check', say: 'x', idea: 'Base', question: written }])
  const question = (await (await s.room()).lesson(lesson)).lesson.steps[0]!.question!.id!
  for (const covered of [false, true]) {
    await (await s.room()).answer(lesson, { attempt: `w${covered}`, question, response: `words ${covered}`, hints: 0, helped: false })
    await (await s.room()).grade(lesson, question, [covered, covered], {})
  }
  expect((await (await s.room()).attempts()).filter((a) => a.question === question).map((a) => a.helped)).toEqual([false, true])
})

it('two lessons were started: they choose, and a finished one is not offered', async () => {
  const s = await student()
  const ids = [await s.open('One', check('A', 2)), await s.open('Two', check('B', 2)), await s.open('Done', check('D', 1))]
  for (const id of ids) await s.answer(id, 0)
  s.wait(20)
  const move = await s.next('resume')
  expect(move.rule).toBe('which lesson')
  expect(move.how).toMatch(/One/)
  expect(move.how).toMatch(/Two/)
  expect(move.how).not.toMatch(/"Done"/)
})

it('a finished lesson is kept or removed, and what they showed stays', async () => {
  const s = await student()
  const open = await s.open('Open', check('A', 2))
  await s.answer(open, 0)
  await expect((await s.room()).keep(open, false)).rejects.toThrow()
  const done = await s.open('Done', check('B', 1))
  await s.answer(done, 0)
  await (await s.room()).keep(done, false)
  expect((await (await s.room()).lessonLines()).map((l) => l.id)).toEqual([open])
  expect((await (await s.room()).attempts()).some((a) => a.lesson === done)).toBe(true)
})

it('something to read holds no test, keeps the place, and is never called known', async () => {
  const s = await student()
  const lesson = await s.open('A read', [{ kind: 'explain', say: 'one', idea: 'Base' }, ...check('Base', 1), { kind: 'recap', say: 'two', idea: 'Base' }], { purpose: 'read' })
  const { steps } = (await (await s.room()).lesson(lesson)).lesson
  expect(steps.map((x) => x.kind)).toEqual(['explain', 'recap'])
  await (await s.room()).turnTo(lesson, steps[1]!.id!)
  expect(await s.next('resume')).toMatchObject({ rule: 'reading still open' })
  await (await s.room()).turnTo(lesson, 'end')
  expect((await (await s.room()).lessonLines())[0]).toMatchObject({ state: 'done', read: true })
  // Not keeping the lesson does not make them read it again.
  await (await s.room()).keep(lesson, false)
  expect([...await (await s.room()).readIdeas()]).toContain('base')
  expect(await (await s.room()).attempts()).toEqual([])
})

it('what the teacher is told does not contradict the kind of help', async () => {
  const ask = async (intent: Intent, more: Partial<Ask> = {}) => (await student()).next(intent, { topic: 'x', graded: 'yes', ...more })
  // Their own essay or code: a similar one is no help.
  for (const intent of ['write', 'build'] as const) expect((await ask(intent)).never.join(' ')).not.toMatch(/similar/)
  expect(format([], [])).not.toContain('"ask"')
  expect(format([], ['choice'])).toContain('"ask"')
})

it('their own draft, not the course files, is what gets read', async () => {
  const s = await student()
  await (await s.room()).saveIdeas([idea('Trade')], 'C')
  expect((await s.next('write', { course: 'C', topic: 'Trade' })).how).not.toContain('Read the draft')
  expect((await s.next('write', { course: 'C', topic: 'Trade', hasMaterial: true })).how).toContain('Read the draft')
  // Upset gets one easy win first, and then the help they asked for.
  const upset = { topic: 'Trade', noticed: ['upset'] as never, graded: 'yes' as const }
  expect((await s.next('write', upset)).rule).toBe('upset')
  expect((await s.next('write', upset)).rule).toBe('their writing')
})

it('a blank exam is not praised, and an answer given after it was handed in is not alone', async () => {
  const s = await student()
  const lesson = await s.open('Exam', check('Base', 2), { purpose: 'exam' })
  await (await s.room()).handIn(lesson)
  const move = await s.next('exam', { lesson })
  expect(move.rule).toBe('quiz finished')
  expect(move.how).toContain('2 left blank')
  expect(move.how).not.toContain('something harder')
  const question = (await (await s.room()).lesson(lesson)).lesson.steps[0]!.question!.id!
  await (await s.room()).grade(lesson, question, [true], { answer: 'A' })
  expect((await (await s.room()).attempts()).at(-1)!.helped).toBe(true)
})

it('"now teach me" after an explanation is real study, and the texts fit together', async () => {
  const s = await student()
  const explained = await s.next('brief', { topic: 'entropy' })
  expect(explained.mode).toBe('quick')
  const lesson = await s.open('Entropy', check('Entropy', 1))
  expect((await s.next('teach', { lesson })).mode).toBe('study')
  const quick = await s.next('teach', { topic: 'osmosis', mode: 'quick' })
  expect(`${quick.done} ${quick.never.join(' ')}`).not.toMatch(/alone|check nothing/)
  expect((await s.next('answer', { topic: 'x', graded: 'yes' })).done).not.toContain('have the answer')
})
