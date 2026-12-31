/** Several turns through the real saving code. A single good decision is easy. Not going round in circles is the hard part. */
import { describe, expect, it } from 'vitest'
import type { Intent } from '../src/server/brain.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore, type Store } from '../src/server/store.ts'
import { choice } from './helpers.ts'

const idea = (name: string, needs: string[] = []) => ({ name, also: [], kind: 'concept' as const, gist: 'g', needs, quotes: [], mistakes: [] })
const check = (about: string, n = 1) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ...choice(`${about} ${i}?`), idea: about } }))

/** One student whose clock moves a minute with every request, as each request opens its own room. */
async function student(ideas = [idea('Base'), idea('Top', ['Base']), idea('Other')]) {
  const store: Store = sqliteStore(':memory:')
  let time = Date.parse('2027-01-10T09:00:00.000Z')
  let sent = 0
  const { code } = await Room.open(store, undefined, () => new Date(time).toISOString())
  const room = () => { time += 60_000; return Room.open(store, code, () => new Date(time).toISOString()) }
  if (ideas.length) await (await room()).saveIdeas(ideas, 'C')
  const open = async (steps: unknown[], purpose: 'teach' | 'quiz' = 'teach') => (await (await room()).teach({ title: 'L', purpose, course: 'C', ideas: [], steps, complete: true })).lesson
  const answer = async (lesson: string, question: number, right: boolean) => {
    const r = await room()
    const q = (await r.lesson(lesson)).lesson.steps[question]!.question!
    const options = q.answer.type === 'choice' ? q.answer.options : []
    return (await r.answer(lesson, { attempt: `attempt-${++sent}`, question: q.id!, response: options.findIndex((o) => !!o.right === right), hints: 0, helped: false })).move!
  }
  const next = async (intent: Intent, more: object = {}) => (await room()).next({ intent, course: 'C', graded: 'no', ...more })
  return { room, open, answer, next, later: (hours: number) => { time += hours * 3_600_000 } }
}

describe('a whole session', () => {
  it('tells a quiz result once, and only when every question is answered', async () => {
    const s = await student()
    const quiz = await s.open([...check('Base'), ...check('Top'), ...check('Other')], 'quiz')
    await s.answer(quiz.id, 0, true)
    expect((await s.next('quiz', { lesson: quiz.id })).rule).toBe('quiz still open')
    expect((await s.next('unstick', { lesson: quiz.id })).kind).not.toBe('debrief')
    await s.answer(quiz.id, 1, false)
    await s.answer(quiz.id, 2, true)
    const told = await s.next('quiz', { lesson: quiz.id })
    expect(told).toMatchObject({ kind: 'debrief', idea: 'top' })
    expect(told.how).toContain('2 of 3')
    const r = await s.room()
    await r.changeLesson(quiz.id, { add: check('Top') })
    await s.answer(quiz.id, 3, true)
    for (let i = 0; i < 3; i++) expect((await s.next('teach', { lesson: quiz.id })).kind).not.toBe('debrief')
    expect((await s.next('quiz', { lesson: quiz.id })).rule).toBe('quiz')
  })

  it('leaves an idea that will not land and goes to one that does not need it', async () => {
    const s = await student()
    const lesson = await s.open(check('Base', 6))
    let move = await s.answer(lesson.id, 0, false)
    for (let i = 1; i < 6; i++) move = await s.answer(lesson.id, i, false)
    expect(move.kind).toBe('park_it')
    expect(move.how).toContain('Other')
    for (let i = 0; i < 3; i++) expect((await s.next('teach', { lesson: lesson.id, topic: 'Base' })).idea).toBe('other')
  })

  it('stops checking a basic after two tries, or after one good answer', async () => {
    const wrong = await student()
    const a = await wrong.open([...check('Top', 2), ...check('Base', 8)])
    await wrong.answer(a.id, 0, false)
    expect(await wrong.answer(a.id, 1, false)).toMatchObject({ kind: 'fix_basic', idea: 'base' })
    const kinds: string[] = []
    for (let i = 2; i < 10; i++) { await wrong.answer(a.id, i, false); kinds.push((await wrong.next('teach', { lesson: a.id })).kind) }
    expect(kinds.filter((k) => k === 'fix_basic').length).toBeLessThan(2)
    const right = await student()
    const b = await right.open([...check('Top', 2), ...check('Base')])
    await right.answer(b.id, 0, false)
    await right.answer(b.id, 1, false)
    await right.answer(b.id, 2, true)
    expect(await right.next('teach', { lesson: b.id })).toMatchObject({ idea: 'top', kind: 'another_way' })
  })

  it('counts the same move once when the screen and the chat both ask', async () => {
    const s = await student()
    const lesson = await s.open(check('Base', 3))
    const first = await s.answer(lesson.id, 0, false)
    const count = (await (await s.room()).student()).recent.length
    expect((await s.next('teach', { lesson: lesson.id })).kind).toBe(first.kind)
    expect((await (await s.room()).student()).recent).toHaveLength(count)
  })

  it('remembers how much time is left, per course', async () => {
    const s = await student([])
    expect(await s.next('exam', { deadline: '2027-01-10T12:00:00.000Z', hasMaterial: true })).toMatchObject({ kind: 'map', visuals: [] })
    await (await s.room()).saveIdeas([idea('Base'), idea('Top', ['Base'])], 'C')
    expect(await s.next('exam', {})).toMatchObject({ kind: 'teach', idea: 'base' })
    const lesson = await s.open(check('Base'))
    await s.answer(lesson.id, 0, false)
    expect((await s.next('exam', { lesson: lesson.id })).kind).toBe('target_mistake')
    const left = (await (await s.room()).plan('C')).have!
    expect(left).toBeLessThan(180)
    expect(left).toBeGreaterThan(160)
    expect((await (await s.room()).plan('Another')).have).toBeUndefined()
  })

  it('closes when the time they had is over, and goes on if they want to', async () => {
    const s = await student()
    await s.next('teach', { minutes: 30 })
    s.later(1)
    expect((await s.next('teach')).rule).toBe('time is up')
    expect((await s.next('teach')).kind).not.toBe('wrap_up')
    await s.next('exam', { course: undefined, deadline: '2027-01-10T14:00:00.000Z' })
    expect((await (await s.room()).plan('C')).have).toBeGreaterThan(60)
  })

  it('gives a practice exam to someone who asks for one', async () => {
    const s = await student()
    expect((await s.next('exam', { minutes: 60 })).kind).toBe('exam')
    expect((await s.next('exam', { deadline: '2027-01-11T08:00:00.000Z' })).kind).toBe('exam')
  })

  it('goes on after an easy win instead of offering one for ever', async () => {
    const s = await student()
    const feeling = { noticed: ['upset' as const] }
    expect((await s.next('teach', feeling)).kind).toBe('easy_win')
    expect((await s.next('teach', feeling)).kind).not.toBe('easy_win')
  })

  it('puts old ideas back on the path, and checks them once before going on', async () => {
    const s = await student([idea('Base')])
    const lesson = await s.open(check('Base', 3))
    for (const q of [0, 1, 2]) await s.answer(lesson.id, q, true)
    expect((await (await s.room()).plan('C')).path).toEqual([])
    s.later(24 * 21)
    expect((await (await s.room()).plan('C')).path).toEqual(['Base'])
    expect((await s.next('resume')).kind).toBe('review')
  })

  it('takes back a mark when the answer key was wrong', async () => {
    const s = await student()
    const lesson = await s.open(check('Base'))
    await s.answer(lesson.id, 0, false)
    expect((await s.next('teach', { lesson: lesson.id, noticed: ['corrects_you_right'] })).kind).toBe('check_first')
    expect(await (await s.room()).voidAnswers(lesson.id, [lesson.steps[0]!.id!])).toBe(1)
    expect((await (await s.room()).progress('C')).find((p) => p.id === 'base')!.level).toBe('new')
  })

  it('works on the idea that was asked for, even when another one went wrong', async () => {
    const s = await student()
    const lesson = await s.open([...check('Base'), ...check('Other')])
    await s.answer(lesson.id, 0, false)
    expect((await s.next('teach', { lesson: lesson.id, topic: 'Other' })).idea).toBe('other')
  })

  it('keeps graded work graded at every step, and does not start again after each answer', async () => {
    const s = await student()
    const work = { graded: 'yes' as const, topic: 'Base' }
    expect((await s.next('assignment', work)).kind).toBe('similar_example')
    const lesson = await s.open(check('Base', 2))
    await s.answer(lesson.id, 0, false)
    const move = await s.next('assignment', { ...work, lesson: lesson.id })
    expect(move.kind).toBe('target_mistake')
    expect(move.never.join(' ')).toContain('graded question')
  })

  it('moves on in graded work too, and never answers what may be graded', async () => {
    const s = await student()
    const lesson = await s.open([...check('Base', 6), ...check('Other', 2)])
    for (let i = 0; i < 6; i++) await s.answer(lesson.id, i, false)
    const work = { graded: 'yes' as const, topic: 'Base', lesson: lesson.id }
    expect(await s.next('assignment', work)).toMatchObject({ idea: 'other' })
    await s.answer(lesson.id, 6, false)
    expect(await s.next('assignment', work)).toMatchObject({ idea: 'other', kind: 'target_mistake' })
    const asked = { lesson: lesson.id, noticed: ['just_answer' as const] }
    expect((await s.next('teach', { ...asked, graded: 'unknown' })).kind).toBe('ask_one_question')
    expect((await s.next('answer', { lesson: lesson.id, topic: 'Other', graded: 'yes' })).kind).toBe('similar_example')
  })

  it('counts a quiz by the questions that are still in it', async () => {
    const s = await student()
    const quiz = await s.open(check('Base', 3), 'quiz')
    for (let i = 0; i < 3; i++) await s.answer(quiz.id, i, i > 0)
    await (await s.room()).voidAnswers(quiz.id, [quiz.steps[0]!.id!])
    expect((await s.next('quiz', { lesson: quiz.id })).how).toContain('2 of 2')
    const r = await s.room()
    const { lesson: growing } = await r.teach({ title: 'Q', purpose: 'quiz', course: 'C', ideas: [], steps: check('Base'), complete: false })
    await s.answer(growing.id, 0, true)
    expect((await s.next('teach', { lesson: growing.id })).kind).not.toBe('debrief')
  })

  it('stays in the course of the open lesson', async () => {
    const s = await student([idea('Base'), idea('Other')])
    await (await s.room()).saveIdeas([{ ...idea('Cell'), quotes: [] }], 'Bio')
    const lesson = await s.open(check('Base', 6))
    for (let i = 0; i < 6; i++) await s.answer(lesson.id, i, false)
    expect((await s.next('teach', { course: undefined, lesson: lesson.id })).idea).toBe('other')
  })

  it('remembers that someone cannot see the board', async () => {
    const s = await student()
    await s.next('teach', { noticed: ['cannot_see'] })
    for (const intent of ['brief', 'map', 'show'] as const) expect((await s.next(intent)).visuals).toEqual([])
  })
})
