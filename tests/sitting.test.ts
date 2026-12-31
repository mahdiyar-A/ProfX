/** What a whole sitting shows. Each made-up student here once went round in circles or was read wrongly. */
import { describe, expect, it } from 'vitest'
import type { Intent } from '../src/server/brain.ts'
import { Room } from '../src/server/room.ts'
import { readSitting } from '../src/server/sitting.ts'
import { sqliteStore } from '../src/server/store.ts'
import type { Attempt } from '../src/server/student.ts'
import { choice } from './helpers.ts'

const START = Date.parse('2027-01-10T09:00:00.000Z')
const at = (minute: number) => new Date(START + minute * 60_000).toISOString()
let n = 0
const tried = (minute: number, idea: string, result: Attempt['result'], more: Partial<Attempt> = {}): Attempt => ({ id: `s${++n}`, at: at(minute), lesson: 'l', question: `q${n}`, idea, result, hints: 0, helped: false, newContext: false, guessable: false, ...more })
const run = (count: number, make: (i: number) => Attempt) => Array.from({ length: count }, (_, i) => make(i))

describe('reading a sitting', () => {
  it('counts minutes at work, not pauses, and starts again after a long one', () => {
    const read = readSitting([tried(0, 'a', 'right'), tried(60, 'a', 'right'), tried(65, 'a', 'right'), tried(80, 'a', 'right')], at(81), 'a')
    expect(read).toMatchObject({ minutes: 5, asked: 3, here: { asked: 3, minutes: 5 } })
    expect(readSitting([], at(0))).toMatchObject({ minutes: 0, asked: 0, signs: {} })
    expect(readSitting([tried(0, 'a', 'right')], at(45), 'a').asked).toBe(0)
  })
  it('sees help every time, but not in second tries at the same question', () => {
    expect(readSitting(run(4, (i) => tried(i, 'a', 'right', { hints: 1 })), at(5), 'a').signs.help_every_time).toBeTruthy()
    const retries = [0, 1, 2, 3].flatMap((i) => [tried(i, 'a', 'wrong', { question: `r${i}` }), tried(i + 0.5, 'a', 'right', { question: `r${i}`, helped: true })])
    expect(readSitting(retries, at(5), 'a').signs.help_every_time).toBeUndefined()
  })
  it('sees up and down, but not someone who is getting there', () => {
    expect(readSitting(run(12, (i) => tried(i, 'a', i % 2 ? 'right' : 'wrong')), at(13), 'a').signs.up_and_down).toBeTruthy()
    expect(readSitting(run(12, (i) => tried(i, 'a', i > 3 ? 'right' : 'wrong')), at(13), 'a').signs.up_and_down).toBeUndefined()
  })
  it('sees fading over several ideas, never from the clock alone or from one hard idea', () => {
    const good = (count: number) => run(count, (i) => tried(i * 3, `i${i % 3}`, 'right'))
    const bad = (idea: (i: number) => string) => run(12, (i) => tried(60 + i * 3, idea(i), 'wrong'))
    expect(readSitting([...good(20), ...bad((i) => `n${i % 3}`)], at(96), 'n0').signs.fading).toContain('32 questions')
    expect(readSitting([...good(20), ...bad(() => 'hard')], at(96), 'hard').signs.fading).toBeUndefined()
    expect(readSitting(good(40), at(120), 'i0').signs.fading).toBeUndefined()
  })
  it('sees racing only when the screen measured it', () => {
    const fast = (seconds?: number) => readSitting(run(3, (i) => tried(i / 10, 'a', 'wrong', seconds === undefined ? {} : { seconds })), at(1), 'a').signs.racing
    expect(fast(2)).toBeTruthy()
    expect(fast(30)).toBeUndefined()
    expect(fast()).toBeUndefined()
  })
})

const idea = (name: string, needs: string[] = []) => ({ name, also: [], kind: 'concept' as const, gist: 'g', needs, quotes: [], mistakes: [] })
const check = (about: string, count = 1) => Array.from({ length: count }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ...choice(`${about} ${i}?`), idea: about } }))

async function person(ideas = [idea('Base'), idea('Top', ['Base']), idea('Other')]) {
  const store = sqliteStore(':memory:')
  let time = START
  let sent = 0
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const room = () => { time += 60_000; return Room.open(store, code, now) }
  if (ideas.length) await (await room()).saveIdeas(ideas, 'C')
  const open = async (steps: unknown[], course = 'C') => (await (await room()).teach({ title: 'L', purpose: 'teach', course, ideas: [], steps, complete: true })).lesson.id
  const answer = async (lesson: string, i: number, right: boolean, more: { hints?: number; seconds?: number } = {}) => { const r = await room(); const q = (await r.lesson(lesson)).lesson.steps[i]!.question!; return (await r.answer(lesson, { attempt: `attempt-${++sent}`, question: q.id!, response: right ? 0 : 1, hints: 0, helped: false, ...more })).move! }
  const next = async (intent: Intent, more: object = {}) => (await room()).next({ intent, course: 'C', graded: 'no', ...more })
  return { room, open, answer, next, wait: (minutes: number) => { time += minutes * 60_000 }, at: (hours: number) => new Date(time + hours * 3_600_000).toISOString() }
}

describe('made-up students who used to get lost', () => {
  it('right only with help: the basic is checked, then help fades, then it rests', async () => {
    const s = await person()
    const lesson = await s.open(check('Top', 14))
    const kinds: string[] = []
    for (let i = 0; i < 14; i++) { await s.answer(lesson, i, true, { hints: 2 }); kinds.push((await s.next('teach', { lesson })).kind) }
    expect(kinds.slice(0, 5)).toEqual(['less_help', 'less_help', 'less_help', 'fix_basic', 'fix_basic'])
    expect(kinds).toContain('worked_example')
    expect(kinds).toContain('park_it')
  })
  it('up and down: looks for what makes the difference and does not alternate for ever', async () => {
    const s = await person([idea('Base'), idea('Other')])
    const lesson = await s.open(check('Base', 16))
    const kinds: string[] = []
    for (let i = 0; i < 16; i++) { await s.answer(lesson, i, i % 2 === 1); kinds.push((await s.next('teach', { lesson })).kind) }
    expect(kinds).toContain('another_way')
    // Never put aside right after a good answer.
    expect(kinds.indexOf('park_it') % 2).toBe(0)
  })
  it('"I don\'t know" again and again, only said in the chat', async () => {
    const s = await person()
    const lesson = await s.open(check('Top', 2))
    const kinds: string[] = []
    for (let i = 0; i < 7; i++) kinds.push((await s.next('teach', { lesson, noticed: ['dont_know'] })).kind)
    expect(kinds).toEqual(['fix_basic', 'fix_basic', 'worked_example', 'worked_example', 'another_way', 'another_way', 'park_it'])
  })
  it('tired: believed the first time and asked once', async () => {
    const s = await person()
    expect((await s.next('teach', { noticed: ['tired'] })).kind).toBe('take_a_break')
    expect((await s.next('teach', { noticed: ['tired'] })).kind).not.toBe('take_a_break')
  })
  it('fading over two hours: offers a pause once, with what it saw', async () => {
    const names = ['A', 'B', 'D', 'E', 'F', 'G', 'H', 'I', 'J']
    const s = await person(names.map((x) => idea(x)))
    const seen: string[] = []
    for (const [k, x] of names.entries()) {
      const lesson = await s.open(check(x, 4))
      for (let i = 0; i < 4; i++) { s.wait(1); await s.answer(lesson, i, k < 5); const m = await s.next('teach', { lesson }); if (m.kind === 'take_a_break') { seen.push(m.why); expect(m.seen).toContain('went clearly worse') } }
    }
    expect(seen).toHaveLength(1)
    expect(seen[0]).not.toMatch(/tired/i)
  })
  it('racing through wrong answers: slows down once instead of explaining more', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 4))
    for (let i = 0; i < 3; i++) await s.answer(lesson, i, false, { seconds: 1 })
    expect((await s.next('teach', { lesson })).rule).toBe('racing')
  })
  it('stays on a detail they know while the exam comes closer', async () => {
    const s = await person([idea('Detail'), idea('Main'), idea('X', ['Main']), idea('Y', ['Main'])])
    await s.next('teach', { deadline: s.at(48) })
    const lesson = await s.open(check('Detail', 11))
    for (let i = 0; i < 11; i++) await s.answer(lesson, i, true)
    const ask = { topic: 'Detail', idea: 'Detail' }
    const move = await s.next('teach', ask)
    expect(move).toMatchObject({ kind: 'zoom_out' })
    expect(move.why).toContain('Main')
    expect((await s.next('teach', ask)).kind).not.toBe('zoom_out')
  })
  it('one wrong answer in one course does not end the gentle start in another', async () => {
    const s = await person()
    await s.answer(await s.open(check('Base')), 0, false)
    expect((await s.next('teach', { course: 'New', topic: 'Osmosis' })).kind).toBe('teach')
  })
  it('asks for something that rests on a basic: checks it first and goes straight on when it holds', async () => {
    const s = await person()
    expect(await s.next('teach', { topic: 'Top' })).toMatchObject({ kind: 'fix_basic', idea: 'base' })
    const lesson = await s.open(check('Base'))
    await s.answer(lesson, 0, true)
    expect(await s.next('teach', { lesson })).toMatchObject({ rule: 'basic holds', idea: 'top' })
    // Asking again before the first answer on it changes nothing.
    expect(await s.next('teach', { lesson })).toMatchObject({ idea: 'top' })
  })
  it('looks back at a basic that is due before building on it', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 3))
    for (let i = 0; i < 3; i++) await s.answer(lesson, i, true)
    s.wait(60 * 24 * 21)
    expect(await s.next('teach', { topic: 'Top' })).toMatchObject({ rule: 'basic first', idea: 'base' })
  })
  it('"I don\'t know" right after putting an idea aside goes on to another one', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 7))
    for (let i = 0; i < 6; i++) await s.answer(lesson, i, false)
    expect((await s.next('teach', { lesson, noticed: ['dont_know'] })).kind).toBe('park_it')
    expect((await s.next('teach', { lesson, noticed: ['dont_know'] })).idea).toBe('other')
  })
  it('does not test basics when time is short', async () => {
    const s = await person()
    expect((await s.next('teach', { topic: 'Top', minutes: 30 })).idea).toBe('top')
  })
  it('stops when the time is over, even while answers keep coming', async () => {
    const s = await person()
    await s.next('teach', { minutes: 20 })
    const lesson = await s.open(check('Base', 3))
    await s.answer(lesson, 0, true, { hints: 1 })
    s.wait(25)
    await s.answer(lesson, 1, true, { hints: 1 })
    expect((await s.next('teach', { lesson })).rule).toBe('time is up')
  })
  it('gives what was asked for, however fast, tired or late they are', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 4))
    for (let i = 0; i < 3; i++) await s.answer(lesson, i, false, { seconds: 1 })
    expect((await s.next('cheatsheet', { noticed: ['tired'] })).kind).toBe('cheat_sheet')
    await s.next('teach', { minutes: 5, topic: 'Other' })
    s.wait(10)
    for (const [intent, kind] of [['notes', 'notes'], ['quiz', 'quiz'], ['exam', 'exam']] as const) expect((await s.next(intent)).kind).toBe(kind)
  })
  it('slows down a racer who had a lucky guess before', async () => {
    const s = await person()
    const lesson = await s.open(check('Base', 4))
    const r = await s.room()
    await r.answer(lesson, { attempt: 'attempt-guess', question: (await r.lesson(lesson)).lesson.steps[0]!.question!.id!, response: 0, hints: 0, helped: false, confidence: 1 })
    expect((await s.next('teach', { lesson })).kind).toBe('ask_why')
    for (let i = 1; i < 4; i++) await s.answer(lesson, i, false, { seconds: 1 })
    expect((await s.next('teach', { lesson })).rule).toBe('racing')
  })
  it('never comments on the sitting while the screen only looks', async () => {
    const s = await person()
    const lesson = await s.open(check('Top', 5))
    let move
    for (let i = 0; i < 5; i++) move = await s.answer(lesson, i, true, { hints: 1 })
    expect(move!.kind).toBe('less_help')
    expect(move!.seen).toBeUndefined()
  })
  it('works on answers saved before it could read a sitting', () => {
    expect(readSitting([{ ...tried(0, 'a', 'right') }], at(1), 'a').signs).toEqual({})
  })
})
