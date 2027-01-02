/** Fixes that came out of a blind test with made-up students, each with the situation it is for. */
import { shuffled } from '../src/shared/score.ts'
import { describe, expect, it } from 'vitest'
import type { Intent } from '../src/server/brain.ts'
import { forSheet, planToday } from '../src/server/findings.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { bestWay, type Attempt } from '../src/server/student.ts'
import { INSTRUCTIONS, buildServer } from '../src/server/tools.ts'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'

const START = '2027-01-10T09:00:00.000Z'
const idea = (name: string, more: object = {}) => ({ name, also: [] as string[], kind: 'concept' as const, gist: 'g', needs: [] as string[], quotes: [], mistakes: [], ...more })
const ask = (about: string, text = `${about}?`, more: object = {}) => ({ kind: 'check', say: 'x', idea: about, question: { ask: text, because: 'b', idea: about, answer: { type: 'number', value: '4' } }, ...more })

async function student(ideas: ReturnType<typeof idea>[] = []) {
  const store = sqliteStore(':memory:')
  let time = Date.parse(START)
  let sent = 0
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const room = () => { time += 60_000; return Room.open(store, code, now) }
  if (ideas.length) await (await room()).saveIdeas(ideas, 'C')
  const next = async (intent: Intent, more: object = {}) => (await room()).next({ intent, course: 'C', graded: 'no', ...more })
  const open = async (steps: unknown[], more: object = {}) => (await (await room()).teach({ title: 'L', purpose: 'teach', course: 'C', ideas: [], steps, complete: true, ...more })).lesson
  const answer = async (lesson: { id: string; steps: { question?: { id?: string | undefined } | undefined }[] }, at: number, right: boolean, more: object = {}) =>
    (await room()).answer(lesson.id, { attempt: `attempt-${++sent}`, question: lesson.steps[at]!.question!.id!, response: right ? '4' : '9', hints: 0, helped: false, ...more })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await buildServer({ store, screens: { lesson: '', files: '' }, now }).connect(a)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(b)
  const call = async (name: string, args: object) => { time += 60_000; return ((await client.callTool({ name, arguments: { student: code, ...args } })).content as { text: string }[]).map((c) => c.text).join('\n') }
  return { room, next, open, answer, call, at: () => time, wait: (minutes: number) => { time += minutes * 60_000 } }
}
const soon = (hours: number) => new Date(Date.parse(START) + hours * 3_600_000).toISOString()

describe('a fading student', () => {
  it('gets less the second time, and no new question', async () => {
    const s = await student([idea('Loss')])
    const { id } = await s.open([ask('Loss')])
    const first = await s.next('teach', { lesson: id, noticed: ['dont_know'] })
    const second = await s.next('teach', { lesson: id, noticed: ['dont_know'] })
    expect(first.steps).toContain('try')
    expect(second).toMatchObject({ kind: first.kind, steps: [], visuals: [] })
    expect(second.how).toMatch(/half the words[\s\S]*no new question/)
    expect((await s.next('teach', { lesson: id, noticed: ['dont_know'] })).steps).toContain('try')
  })
  it('"what?" brings no new example', async () => {
    const s = await student([idea('Loss')])
    const { id } = await s.open([ask('Loss')])
    // Real chats report both at once. Neither may ask for a question while the other forbids it.
    const both = await s.next('unstick', { lesson: id, noticed: ['overloaded', 'lost_thread'] })
    expect(both).toMatchObject({ rule: 'overloaded', steps: [], visuals: [] })
    expect(both.how).not.toMatch(/easy question/)
    expect(await s.next('teach', { lesson: id, noticed: ['lost_thread'] })).toMatchObject({ rule: 'lost the thread', steps: [], visuals: [], how: expect.stringMatching(/No new example and no new question/) })
  })
})

describe('everything they came for', () => {
  const two = async (s: Awaited<ReturnType<typeof student>>) => {
    const lesson = await s.open([ask('E1', 'a?'), ask('E1', 'b?')])
    await s.answer(lesson, 0, false)
    await s.answer(lesson, 1, false)
    return lesson.id
  }
  it('gets one question before anything gets its third, also with a wrong belief', async () => {
    const s = await student([idea('E1'), idea('E2'), idea('Rests', { needs: ['E1'] })])
    await s.next('teach', { deadline: soon(40) })
    const lesson = await two(s)
    expect(await s.next('teach', { lesson, noticed: ['wrong_belief'] })).toMatchObject({ rule: 'cover the rest', idea: 'e2', how: expect.stringContaining('the reason if it was wrong') })
  })
  it('stays with the mistake when no test is close', async () => {
    const s = await student([idea('E1'), idea('E2')])
    await s.next('teach', { deadline: soon(24 * 10) })
    expect((await s.next('teach', { lesson: await two(s), noticed: ['wrong_belief'] })).rule).toBe('said what they believe')
  })
  it('leaves with a question for each thing that was left out', async () => {
    const s = await student([idea('E1'), idea('E2')])
    await s.next('catchup', { minutes: 5 })
    const lesson = await s.open([ask('E1')])
    await s.answer(lesson, 0, true)
    s.wait(20)
    expect(await s.next('catchup', { lesson: lesson.id })).toMatchObject({ rule: 'time is up', how: expect.stringMatching(/never had a question on them: E2/) })
  })
})

it('a model answer stays back while they are asked to try again', async () => {
  const s = await student()
  const text = await s.call('teach', { title: 'L', course: 'C', ideas: ['Loss'], steps: [{ kind: 'teachback', say: 'x', question: { ask: 'Why?', because: 'The full answer.', answer: { type: 'explain', points: ['one', 'two'] } } }] })
  const lesson = /lesson: (\S+)/.exec(text)![1]!
  const question = (await (await s.room()).lesson(lesson)).lesson.steps[0]!.question!.id
  expect(await s.call('grade_answer', { lesson, question, covered: [true, false], answer: 'it is one' })).toMatch(/Missing: two\. Ask for this as one question\. Do not give the model answer/)
})

it('a beginner is not quizzed on a word nothing explained', async () => {
  const s = await student([idea('Current'), idea('Absolute zero')])
  const teach = (say: string, question: string, more: object = {}) => s.call('teach', { title: 'L', course: 'C', ideas: ['Absolute zero'], steps: [{ ...ask('Absolute zero', question), say }], ...more })
  expect(await teach('Atoms stop.', 'Why is there no current here?')).toContain('uses "Current", which nothing has explained yet')
  const first = await teach('Current is charge that flows.', 'How many?')
  expect(first).not.toContain('nothing has explained')
  expect(await teach('Look.', 'Is there current?', { lesson: /lesson: (\S+)/.exec(first)![1] })).not.toContain('nothing has explained')
  expect(await teach('Look.', 'Is there current?', { purpose: 'quiz' })).not.toContain('nothing has explained')
})

it('the teacher is told to test a shortcut and to cut only what does not help', () => {
  expect(INSTRUCTIONS).toMatch(/shortcut[\s\S]*find the case that breaks it[\s\S]*do not give the shortcut/)
  expect(INSTRUCTIONS).not.toMatch(/\d+ words/)
})

describe('what did not work is remembered', () => {
  it('a rested idea starts another way the next day', async () => {
    const s = await student([idea('Loss'), idea('Other')])
    const { id } = await s.open([ask('Loss')])
    let last
    for (let i = 0; i < 5; i++) last = await s.next('teach', { lesson: id, noticed: ['dont_know'] })
    expect(last!.kind).toBe('park_it')
    s.wait(24 * 60)
    expect(await s.next('teach', { topic: 'Loss' })).toMatchObject({ rule: 'rested before', kind: 'another_way', how: expect.stringContaining('Already tried: worked examples, a story or a picture') })
    expect((await s.next('teach', { topic: 'Other' })).kind).not.toBe('another_way')
  })
  it('leans to the way that worked only after enough answers on both sides', () => {
    const list = (way: string, n: number, right: number) => Array.from({ length: n }, (_, i) => ({ id: `${way}${i}`, at: START, lesson: way, question: `${i}`, idea: 'a', result: i < right ? 'right' : 'wrong', hints: 0, helped: false, newContext: false, guessable: false, way }) as Attempt)
    expect(bestWay([...list('picture', 5, 5), ...list('story', 5, 2)])).toMatchObject({ way: 'picture', right: 5, of: 5, others: { right: 2, of: 5 } })
    expect(bestWay([...list('picture', 4, 4), ...list('story', 9, 2)])).toBeUndefined()
    expect(bestWay([...list('picture', 30, 20), ...list('story', 30, 19)])).toBeUndefined()
  })
  it('saves the way a step explained it with the answer that follows', async () => {
    const s = await student([idea('Loss')])
    const lesson = await s.open([{ kind: 'explain', say: 'x', idea: 'Loss', way: 'story' }, ask('Loss')])
    await s.answer(lesson, 1, true)
    expect((await (await s.room()).attempts())[0]!.way).toBe('story')
  })
})

describe('a cheat sheet', () => {
  const score = (n: number) => ({ score: n, reasons: [] })
  const ideas = [...Array.from({ length: 18 }, (_, i) => ({ ...idea(`f${i}`, { kind: 'formula' }), id: `f${i}`, courses: ['C'], importance: score(0.1) })), ...Array.from({ length: 20 }, (_, i) => ({ ...idea(`c${i}`), id: `c${i}`, courses: ['C'], importance: score(0.9) }))] as Parameters<typeof forSheet>[0]
  it('to take in has every formula first, and to review has what matters most', () => {
    expect(forSheet(ideas, [], START, 30, 'take_in').slice(0, 18).every((i) => i.name.startsWith('f'))).toBe(true)
    expect(forSheet(ideas, [], START)[0]!.name).toBe('c0')
  })
  it('names what was left out', async () => {
    const s = await student(Array.from({ length: 18 }, (_, i) => idea(`Topic number ${i}`)))
    expect(await s.call('next_step', { intent: 'cheatsheet', course: 'C', sheet: 'review' })).toMatch(/More on the map: Topic number/)
  })
})

it('racing twice brings one slow question, then one choice, and no more', async () => {
  const s = await student([idea('A')])
  const rules: string[] = []
  for (let i = 0; i < 14; i++) {
    const lesson = await s.open([ask('A', `q${i}?`)])
    await s.answer(lesson, 0, false, { seconds: 2 })
    rules.push((await s.next('teach', { lesson: lesson.id })).rule)
  }
  expect(rules.filter((r) => r === 'racing')).toHaveLength(1)
  expect(rules.filter((r) => r === 'still racing')).toHaveLength(1)
  expect(rules).toContain('stuck too long')
})

it('only the name of the course gives a map first', async () => {
  const s = await student()
  expect(await s.next('teach', { course: 'Calculus', topic: 'calculus' })).toMatchObject({ kind: 'map', how: expect.stringContaining('marked test') })
  expect((await s.next('teach', { course: 'Calculus', topic: 'limits' })).kind).not.toBe('map')
})

describe('a look back in the same sitting', () => {
  const learn = async (s: Awaited<ReturnType<typeof student>>, name: string) => {
    const lesson = await s.open(['a?', 'b?', 'c?'].map((t) => { const x = ask(name, t); return { ...x, question: { ...x.question, newContext: true } } }))
    for (const i of [0, 1, 2]) await s.answer(lesson, i, true)
    return lesson.id
  }
  it('comes once, after ten minutes with something in between', async () => {
    const s = await student([idea('A'), idea('B'), idea('D')])
    await learn(s, 'A')
    s.wait(8)
    const lesson = await learn(s, 'B')
    expect(await s.next('teach', { lesson })).toMatchObject({ rule: 'look back', idea: 'a' })
    s.wait(1)
    expect((await s.next('teach', { lesson: await learn(s, 'D') })).idea).not.toBe('a')
  })
  it('is skipped when time is short', async () => {
    const s = await student([idea('A'), idea('B'), idea('D')])
    await learn(s, 'A')
    s.wait(8)
    await s.next('teach', { minutes: 15 })
    expect((await s.next('teach', { lesson: await learn(s, 'B') })).rule).not.toBe('look back')
  })
})

it('a new chat hears where they stopped, for two weeks', async () => {
  const s = await student([idea('A')])
  expect(await (await s.room()).lastTime()).toBeUndefined()
  await s.open([ask('A')])
  expect(await (await s.room()).lastTime()).toMatch(/"L" in C, today, 0 of 1 done/)
  s.wait(15 * 24 * 60)
  expect(await (await s.room()).lastTime()).toBeUndefined()
})

describe('from the known list', () => {
  const at = (id: string, score: number, more: object = {}) => ({ ...idea(id), id, courses: ['C'], importance: { score, reasons: [] }, ...more }) as Parameters<typeof planToday>[0][number]
  it('the topic worth the most marks is in the plan for today', () => {
    const deep = [at('exam-topic', 1, { needs: ['b3'] }), at('b3', 0.1, { needs: ['b2'] }), at('b2', 0.1, { needs: ['b1'] }), at('b1', 0.1), at('small', 0.5)]
    for (const days of [3, 7, 14]) expect(planToday(deep, [], START, days, 30), `${days}`).toEqual(expect.arrayContaining(['b1', 'exam-topic']))
  })
  it('a tired student who goes on gets something they know, once', async () => {
    const s = await student([idea('A'), idea('B')])
    const lesson = await s.open([ask('A', 'a?'), ask('A', 'b?'), ask('A', 'c?')])
    for (const i of [0, 1, 2]) await s.answer(lesson, i, true)
    expect((await s.next('teach', { lesson: lesson.id, noticed: ['tired'] })).kind).toBe('take_a_break')
    expect(await s.next('teach')).toMatchObject({ rule: 'tired, nothing new', idea: 'a' })
    expect((await s.next('teach')).rule).not.toBe('tired, nothing new')
  })
  it('asking for a check right after the mark keeps the same next step', async () => {
    const s = await student([idea('A')])
    const text = await s.call('teach', { title: 'L', course: 'C', ideas: ['A'], steps: [ask('A')] })
    const lesson = /lesson: (\S+)/.exec(text)![1]!
    const question = (await (await s.room()).lesson(lesson)).lesson.steps[0]!.question!.id
    const marked = /NEXT MOVE: (\S+)/.exec(await s.call('grade_answer', { lesson, question, covered: [false], answer: '9' }))![1]
    expect(/NEXT MOVE: (\S+)/.exec(await s.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson, noticed: ['check_my_work'] }))![1]).toBe(marked)
  })
  it('two questions with the same answer on one day both count', async () => {
    const s = await student([idea('A')])
    for (const asked of ['2 + 2', '2 x 2', '2 x 2']) await (await s.room()).note(undefined, { idea: 'A', asked, answer: '4', covered: [true], alone: true })
    expect(await (await s.room()).attempts()).toHaveLength(2)
  })
  it('a short second name does not take the credit of the real one', async () => {
    const s = await student([idea('Least squares', { also: ['LS'] }), idea('Linear systems', { also: ['LS'] })])
    const room = await s.room()
    const all = await room.ideas()
    expect(all).toHaveLength(2)
    await room.note(undefined, { idea: 'Linear systems', asked: 'x', answer: '4', covered: [true], alone: true })
    expect((await room.attempts())[0]!.idea).toBe(all.find((i) => i.name === 'Linear systems')!.id)
  })
  it('says how far the test is, and mentions the one tomorrow in another course', async () => {
    const s = await student([idea('A'), idea('B')])
    await s.next('teach', { course: 'D', deadline: soon(30) })
    expect(await s.call('next_step', { intent: 'teach', course: 'C', topic: 'A' })).toMatch(/exam in D is (29|30) hours from now/)
    expect(await s.call('next_step', { intent: 'unclear', course: 'D' })).toMatch(/Deadline: .*hours from now/)
  })
})

describe('typed answers', () => {
  const blank = { kind: 'check', say: 'x', idea: 'Nerves', question: { ask: 'Which nerve? ___', because: 'b', idea: 'Nerves', answer: { type: 'blank', accept: ['spinal accessory', 'XI'] } } }
  it('counts a right word written in a way nobody listed', async () => {
    const s = await student([idea('Nerves')])
    const lesson = await s.open([blank, blank, blank], { purpose: 'quiz' })
    const mark = async (at: number, answer: string, covered: boolean) => (await (await s.room()).grade(lesson.id, lesson.steps[at]!.question!.id!, [covered], { answer })).result
    expect(await mark(0, 'Spinal accessory (XI)', false)).toBe('right')
    expect(await mark(1, 'number eleven, the accessory one', true)).toBe('right')
    expect(await mark(2, 'vagus', false)).toBe('wrong')
  })
  it('gives the next move once, with the mark', async () => {
    const s = await student([idea('E1')])
    const lesson = await s.open([ask('E1')])
    expect(await s.call('grade_answer', { lesson: lesson.id, question: lesson.steps[0]!.question!.id, answer: '4', covered: [true] })).toMatch(/NEXT MOVE[\s\S]*Call next_step only if they also asked for something else/)
  })
})

describe('in a lesson of its own', () => {
  it('does not ask whether its own question is homework', async () => {
    const s = await student([idea('E1')])
    const { id } = await s.open([ask('E1')])
    expect((await s.next('unstick', { lesson: id, noticed: ['just_answer'], graded: 'unknown' })).how).toMatch(/from your own lesson, it is not graded/)
  })
  it('does not wait for a question on a locked card', async () => {
    const s = await student([idea('E1')])
    const { id } = await s.open([ask('E1', 'old?')], { complete: false })
    const again = async () => s.call('next_step', { intent: 'teach', course: 'C', lesson: id, graded: 'no', idea: 'E1' })
    const second = await (await s.room()).teach({ lesson: id, title: 'L', purpose: 'teach', course: 'C', ideas: [], steps: [ask('E1', 'new?')] })
    expect(await again()).toMatch(/still waits/)
    await s.answer(second.lesson, 1, true)
    expect(await again()).not.toMatch(/still wait/)
  })
  it('goes on from something explained in passing', async () => {
    const s = await student([idea('E1')])
    const brief = await (await s.room()).teach({ title: 'L', purpose: 'brief', course: 'C', ideas: ['E1'], steps: [{ kind: 'explain', say: 'x' }] })
    const on = await (await s.room()).teach({ lesson: brief.lesson.id, title: 'L', purpose: 'teach', course: 'C', ideas: ['E1'], steps: [ask('E1')] })
    expect(on.lesson).toMatchObject({ id: brief.lesson.id, purpose: 'teach', complete: false })
    expect(on.lesson.cards).toHaveLength(2)
  })
})

describe('a test tomorrow and three topics', () => {
  it('plans once, and a topic they got right comes back as practice', async () => {
    const s = await student([idea('E1'), idea('E2')])
    const about = { about: { deadline: soon(20) }, minutes: 110 }
    expect(await s.next('catchup', about)).toMatchObject({ kind: 'plan_time', how: expect.stringMatching(/do not repeat it/) })
    const lesson = await s.open([ask('E1'), ask('E2'), ask('E2')], { complete: false })
    await s.answer(lesson, 0, true)
    await s.answer(lesson, 1, true)
    await s.answer(lesson, 2, true)
    const back = await s.next('teach', { lesson: lesson.id })
    expect(back).toMatchObject({ kind: 'practise', steps: ['check'] })
    expect(back.why).toMatch(/E1/)
  })
  it('gives the id of a question that was swapped', async () => {
    const s = await student([idea('E1')])
    const lesson = await s.open([ask('E1')])
    const said = await s.call('change_lesson', { lesson: lesson.id, replace: [{ step: lesson.steps[0]!.id, with: ask('E1', 'easier?') }] })
    expect(said).toMatch(/\(check, question \w+\)/)
  })
})

it('asks before the reason only once: a belief that comes back gets the reason', async () => {
  const s = await student([idea('E1')])
  const lesson = await s.open([ask('E1'), ask('E1')], { complete: false })
  const believes = { lesson: lesson.id, noticed: ['wrong_belief'] }
  await s.answer(lesson, 0, false)
  const again = await s.next('teach', believes)
  expect(again).toMatchObject({ kind: 'correct_belief', steps: ['explain', 'try'] })
  expect(again.how).toMatch(/Give the reason now/)
  expect(again.how).not.toMatch(/first time it shows/)
  const fresh = await student([idea('E1')])
  expect((await fresh.next('teach', { idea: 'E1', noticed: ['wrong_belief'] })).how).toMatch(/first time it shows/)
  expect((await fresh.next('teach', { idea: 'E1', noticed: ['wrong_belief'] })).how).toMatch(/Give the reason now/)
})

it('gives the teacher the rows of a sorting question as the student sees them', async () => {
  const s = await student([idea('E1')])
  const items = ['first', 'second', 'third', 'fourth'].map((text, i) => ({ text, group: i % 2 }))
  const said = await s.call('teach', { title: 'L', course: 'C', ideas: ['E1'], steps: [{ ...ask('E1'), question: { ask: 'Which?', because: 'b', idea: 'E1', answer: { type: 'sort', groups: ['A', 'B'], items } } }] })
  const q = (await (await s.room()).lesson(/lesson: (\S+)/.exec(said)![1]!)).lesson.steps[0]!.question!
  expect(said).toContain(`On the screen from top to bottom: ${shuffled(4, q.id!).map((i) => items[i]!.text).join(' / ')}`)
})

it('an explanation in passing never asks the student to fill in or sort', async () => {
  const s = await student()
  const brief = await s.next('brief', { topic: 'demand', kind: 'comparison' })
  expect(brief.how).toMatch(/no question on the board/)
  expect(brief.how).not.toMatch(/They fill in|sort new cases|they judge/)
})
