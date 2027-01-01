/** Long, messy sessions. After each one ProfX must still know the course, the goal, where they stopped, what was shown and what is open. */
import { describe, expect, it } from 'vitest'
import type { Intent } from '../src/server/brain.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { choice, file } from './helpers.ts'

const idea = (name: string, needs: string[] = []) => ({ name, also: [], kind: 'concept' as const, gist: 'g', needs, quotes: [], mistakes: [] })
const check = (about: string, n = 1) => Array.from({ length: n }, (_, i) => ({ kind: 'check', say: 'x', idea: about, question: { ...choice(`${about} ${i}?`), idea: about } }))

async function person() {
  const store = sqliteStore(':memory:')
  let time = Date.parse('2027-01-10T09:00:00.000Z')
  let sent = 0
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const room = () => { time += 60_000; return Room.open(store, code, now) }
  const open = async (course: string, steps: unknown[]) => (await (await room()).teach({ title: 'L', purpose: 'teach', course, ideas: [], steps, complete: true })).lesson.id
  const answer = async (lesson: string, i: number, right: boolean) => { const r = await room(); const q = (await r.lesson(lesson)).lesson.steps[i]!.question!; await r.answer(lesson, { attempt: `attempt-${++sent}`, question: q.id!, response: right ? 0 : 1, hints: 0, helped: false }) }
  const next = async (intent: Intent, more: object = {}) => (await room()).next({ intent, graded: 'no', ...more })
  return { room, open, answer, next, now, wait: (hours: number) => { time += hours * 3_600_000 }, at: (hours: number) => new Date(time + hours * 3_600_000).toISOString() }
}

describe('a long, messy session', () => {
  it('keeps two courses apart through jumps and returns', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Routing'), idea('Congestion', ['Routing']), idea('Sockets')], 'Networks')
    await (await s.room()).saveIdeas([idea('Anomie'), idea('Solidarity')], 'Sociology')
    const net = await s.open('Networks', check('Congestion', 4))
    await s.answer(net, 0, false)
    await s.next('teach', { lesson: net })
    const soc = await s.open('Sociology', check('Anomie', 3))
    expect((await s.next('teach', { course: 'Sociology', topic: 'Anomie', noticed: ['changed_topic'] })).idea).toBe('anomie')
    for (let i = 0; i < 2; i++) { await s.answer(soc, i, true); await s.next('teach', { lesson: soc }) }
    expect(await s.next('resume', { course: 'Networks' })).toMatchObject({ rule: 'questions passed over', idea: 'congestion' })
    expect((await s.next('teach', { lesson: net })).idea).toBe('congestion')
    expect((await s.next('resume')).idea).toBe('anomie')
  })

  it('does not bring back a parked idea however long the sitting gets', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Base'), ...Array.from({ length: 9 }, (_, i) => idea(`Other ${i}`))], 'C')
    const base = await s.open('C', check('Base', 6))
    for (let i = 0; i < 6; i++) await s.answer(base, i, false)
    expect((await s.next('teach', { course: 'C', lesson: base })).kind).toBe('park_it')
    for (let turn = 0; turn < 8; turn++) {
      const id = await s.open('C', check(`Other ${turn}`, 3))
      for (let i = 0; i < 3; i++) { await s.answer(id, i, true); expect((await s.next('teach', { course: 'C', lesson: id })).idea).not.toBe('base') }
      expect((await s.next('teach', { course: 'C' })).idea).not.toBe('base')
    }
  })

  it('follows a deadline that moves, nearer and then further away', async () => {
    const s = await person()
    await (await s.room()).saveIdeas(Array.from({ length: 12 }, (_, i) => idea(`Part ${i}`)), 'C')
    await s.next('exam', { course: 'C', deadline: s.at(24 * 5) })
    const far = await (await s.room()).plan('C')
    await s.next('exam', { course: 'C', deadline: s.at(0.6) })
    const near = await (await s.room()).plan('C')
    expect(near.leftOut.length).toBeGreaterThan(far.leftOut.length)
    await s.next('exam', { course: 'C', minutes: 20 })
    expect((await (await s.room()).plan('C')).have).toBeLessThanOrEqual(20)
    await s.next('exam', { course: 'C', deadline: s.at(24 * 7) })
    expect((await (await s.room()).plan('C')).leftOut).toHaveLength(0)
  })

  it('answers a question that joins two courses from both maps', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Probability')], 'Statistics')
    await (await s.room()).saveIdeas([idea('Queueing')], 'Networks')
    const old = await s.open('Statistics', check('Probability', 3))
    for (let i = 0; i < 3; i++) await s.answer(old, i, true)
    // Shown in one course is shown in the other.
    expect((await s.next('teach', { course: 'Networks', topic: 'Probability' })).rule).toBe('asked again')
    const both = await s.open('Networks', [...check('Queueing'), ...check('Probability')])
    await s.answer(both, 0, false)
    await s.answer(both, 1, true)
    expect((await s.next('teach', { lesson: both })).idea).toBe('queueing')
    expect((await (await s.room()).progress('Statistics')).map((p) => p.name)).toEqual(['Probability'])
  })

  it('believes answers, not a student who contradicts themselves', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Base'), idea('Top', ['Base'])], 'C')
    const id = await s.open('C', check('Top', 5))
    expect((await s.next('teach', { course: 'C', idea: 'Top', noticed: ['knows_it'] })).kind).toBe('hard_check')
    await s.answer(id, 0, false)
    expect((await s.next('teach', { lesson: id, noticed: ['knows_it'] })).kind).toBe('target_mistake')
    expect((await s.next('teach', { lesson: id, noticed: ['says_ok'] })).kind).toBe('target_mistake')
    await s.answer(id, 1, false)
    expect((await s.next('teach', { lesson: id, noticed: ['dont_know'] }))).toMatchObject({ kind: 'fix_basic', idea: 'base' })
    expect((await (await s.room()).progress('C')).every((p) => p.level !== 'practised')).toBe(true)
  })

  it('picks up weeks later without the lesson id, and says what is still open', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Base'), idea('Top', ['Base'])], 'C')
    const base = await s.open('C', check('Base', 3))
    for (let i = 0; i < 3; i++) await s.answer(base, i, true)
    const top = await s.open('C', check('Top', 4))
    await s.answer(top, 0, false)
    s.wait(24 * 21)
    expect(await s.next('resume')).toMatchObject({ kind: 'review' })
    expect(await s.next('resume')).toMatchObject({ rule: 'questions passed over', idea: 'top' })
    expect(await (await s.room()).unfinished()).toEqual([{ id: top, title: 'L', course: 'C', answered: 1, of: 4 }])
  })

  it('keeps the goal and the level with the course they were said for', async () => {
    const s = await person()
    await (await s.room()).learnAbout({ level: 'beginner', goal: 'Pass the quiz', language: 'French' }, 'Networks')
    await (await s.room()).learnAbout({ level: 'strong', goal: 'Write the thesis' }, 'Analysis')
    const r = await s.room()
    expect(await r.about('Networks')).toMatchObject({ level: 'beginner', goal: 'Pass the quiz', language: 'French' })
    expect(await r.about('Analysis')).toMatchObject({ level: 'strong', goal: 'Write the thesis', language: 'French' })
    expect((await r.about('History')).level).toBeUndefined()
  })

  it('keeps files that disagree, and finds the page for each side', async () => {
    const s = await person()
    const r = await s.room()
    await r.saveFile(file('Lecture 3.pdf', 'Alpha is chosen before the test.'), 'Stats', false)
    await r.saveFile(file('Tutorial 5.pdf', 'Alpha is the p-value you get from the data.'), 'Stats', false)
    await r.saveFile(file('Networks.pdf', 'Alpha is the weight of a new sample.'), 'Networks', false)
    expect((await r.search('alpha', 'Stats')).map((h) => h.file).sort()).toEqual(['Lecture 3.pdf', 'Tutorial 5.pdf'])
  })

  it('turns to a plan when the test moves to tomorrow, and leaves the old answer when they name something new', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Routing'), idea('Congestion', ['Routing'])], 'Networks')
    const net = await s.open('Networks', check('Congestion', 3))
    await s.answer(net, 0, true)
    expect((await s.next('teach', { lesson: net, course: 'Networks', idea: 'Flow control', topic: 'Flow control', noticed: ['knows_it'] })).idea).toBeUndefined()
    expect((await s.next('catchup', { lesson: net, course: 'Networks', minutes: 120, deadline: s.at(12) })).kind).toBe('plan_time')
  })

  it('keeps what they worked out in the chat, and says where two misses come from', async () => {
    const s = await person()
    await (await s.room()).saveIdeas([idea('Limits'), idea('Sums'), idea('Derivatives', ['Limits'])], 'Calculus')
    const id = await s.open('Calculus', check('Derivatives', 3))
    const said = { idea: 'derivatives', asked: 'slope of x² at 2', answer: 'it is 4 because 2x', covered: [true], alone: true }
    expect((await (await s.room()).note(id, said)).result).toBe('right')
    await (await s.room()).note(id, said)
    expect((await (await s.room()).attempts()).map((a) => a.result)).toEqual(['right'])
    // No lesson on the board: it still counts.
    expect((await (await s.room()).note(undefined, { ...said, idea: 'Sums' })).result).toBe('right')
    await expect((await s.room()).note(id, { ...said, idea: 'Volcanoes' })).rejects.toThrow('no saved idea')
    const miss = async (i: number) => { const r = await s.room(); const q = (await r.lesson(id)).lesson.steps[i]!.question!; return r.answer(id, { attempt: `miss-number-${i}`, question: q.id!, response: 1, hints: 0, helped: false }) }
    expect((await miss(0)).trace).toBeUndefined()
    expect((await miss(1)).trace).toEqual({ from: 'Derivatives', to: 'Limits', level: 'new' })
  })
})
