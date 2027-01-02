/** One slide on each card, each question asked once, and answers that count once however they were given. */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { describe, expect, it } from 'vitest'
import { LETTERS, shuffled, typed } from '../src/shared/score.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { SITUATIONS } from '../src/server/teaching.ts'
import { buildServer } from '../src/server/tools.ts'
import { choice } from './helpers.ts'

const slide = (ask: string, more: object = {}) => ({ kind: 'try', say: 'Look.', question: choice(ask), ...more })

async function chat() {
  const store = sqliteStore(':memory:')
  let time = Date.parse('2027-01-10T09:00:00.000Z')
  const now = () => new Date(time).toISOString()
  const { code } = await Room.open(store, undefined, now)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await buildServer({ store, screens: { lesson: '', files: '' }, now }).connect(a)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(b)
  const call = async (name: string, args: object = {}) => {
    time += 60_000
    const r = await client.callTool({ name, arguments: { ...(!['get_lesson', 'answer', 'get_print'].includes(name) && { student: code }), ...args } })
    return { text: (r.content as { text: string }[]).map((c) => c.text).join('\n'), data: r.structuredContent as any, error: !!r.isError }
  }
  const teach = (ask: string, more: object = {}) => call('teach', { title: 'Loss', course: 'C', ideas: ['Loss'], steps: [slide(ask)], ...more })
  const seen = async (lesson: string) => (await call('get_lesson', { lesson })).data
  const attempts = async () => (await Room.open(store, code, now)).attempts()
  return { call, teach, seen, attempts, later: (hours: number) => { time += hours * 3_600_000 } }
}
let n = 0
const tap = (lesson: string, question: string, response: unknown) => ({ lesson, attempt: `attempt-${++n}`, question, response, hints: 0, helped: false })

describe('cards', () => {
  it('each slide opens a card of its own in the same lesson', async () => {
    const c = await chat()
    const first = await c.teach('One?')
    const second = await c.teach('Two?', { lesson: first.data.lesson })
    expect(second.data.lesson).toBe(first.data.lesson)
    expect(second.data.card).not.toBe(first.data.card)
    expect(second.text).toContain(`card: ${second.data.card}`)
    const { lesson } = await c.seen(first.data.lesson)
    expect(lesson.cards.map((x: any) => x.id)).toEqual([first.data.card, second.data.card])
    expect(lesson.cards.map((x: any) => x.from)).toEqual(lesson.steps.map((s: any) => s.id))
  })

  it('show brings the lesson back on a newer card', async () => {
    const c = await chat()
    const { data: { lesson, card } } = await c.teach('One?')
    const again = await c.call('show', { what: 'lesson', lesson })
    expect(again.data.card).not.toBe(card)
    expect((await c.seen(lesson)).lesson.cards.at(-1).id).toBe(again.data.card)
  })

  it('a slide for a quiz opens a new lesson, so the quiz keeps its score', async () => {
    const c = await chat()
    const quiz = await c.teach('One?', { purpose: 'quiz' })
    const after = await c.teach('Two?', { lesson: quiz.data.lesson })
    expect(after.data.lesson).not.toBe(quiz.data.lesson)
    expect((await c.seen(quiz.data.lesson)).lesson.steps).toHaveLength(1)
  })

  it('a lesson stays open until its idea is through, and a quiz is whole at once', async () => {
    const c = await chat()
    const { data: { lesson } } = await c.teach('One?')
    expect((await c.seen(lesson)).lesson.complete).toBe(false)
    expect((await c.seen((await c.teach('Q?', { purpose: 'quiz' })).data.lesson)).lesson.complete).toBe(true)
    const own = await c.teach('Two?')
    const q = (await c.seen(own.data.lesson)).lesson.steps[0].question
    await c.call('answer', tap(own.data.lesson, q.id, 0))
    // Everything is answered, but that is the middle and not the end.
    expect((await c.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson: own.data.lesson })).text).not.toContain('is done. Say so')
    expect((await c.call('get_print', { lesson: own.data.lesson })).error).toBe(true)
    await c.call('change_lesson', { lesson: own.data.lesson, complete: true })
    expect((await c.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson: own.data.lesson })).text).toMatch(/is done\. Say so[\s\S]*"No thanks" or no answer: leave it where it is/)
    const page = await c.call('get_print', { lesson: own.data.lesson })
    expect(page.data.name).toBe('Loss.html')
    expect(page.data.html).toMatch(/Two\?[\s\S]*It halves/)
  })

  it('the lesson closes by itself when the next idea starts', async () => {
    const c = await chat()
    await c.call('save_ideas', { course: 'C', ideas: [{ name: 'Loss', gist: 'g' }, { name: 'Delay', gist: 'g' }] })
    const number = (ask: string) => ({ kind: 'check', say: 'x', question: { ask, because: 'b', answer: { type: 'number', value: '4' } } })
    const { data: { lesson } } = await c.teach('', { steps: [number('a?')] })
    for (const ask of ['b?', 'c?']) await c.teach('', { lesson, steps: [number(ask)] })
    for (const s of (await c.seen(lesson)).lesson.steps) await c.call('answer', tap(lesson, s.question.id, '4'))
    for (let i = 0; i < 4 && !(await c.seen(lesson)).lesson.complete; i++) {
      await c.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson })
      const more = await c.teach('', { lesson, steps: [number(`more ${i}?`)] })
      if (more.data.lesson !== lesson) break
      await c.call('answer', tap(lesson, (await c.seen(lesson)).lesson.steps.at(-1).question.id, '4'))
      await c.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson })
    }
    expect((await c.seen(lesson)).lesson.complete).toBe(true)
  })
})

describe('tapped or typed', () => {
  it('reads what they type as the card would have sent it', () => {
    const q = { ...choice('What now?'), id: 'q1' } as any
    const shownAs = (i: number) => LETTERS[shuffled(2, 'q1').indexOf(i)]!
    for (const i of [0, 1]) for (const said of [shownAs(i), shownAs(i).toLowerCase(), `${shownAs(i)})`, `(${shownAs(i)})`, `option ${shownAs(i)}`, `I think ${shownAs(i)}.`, `${shownAs(i)} because it is full`, q.answer.options[i].text.toLowerCase()]) expect(typed(q, said), said).toBe(i)
    for (const said of ['A full queue drops packets', 'not sure', 'C', 'A or B', 'AB']) expect(typed(q, said), said).toBeUndefined()
    const many = { ...q, answer: { ...q.answer, type: 'many' } }
    for (const said of ['A and B', 'a, b', 'A & B']) expect((typed(many, said) as number[]).toSorted(), said).toEqual([0, 1])
    const spot = { id: 's', ask: 'x', answer: { type: 'spot', lines: ['a', 'b'], wrong: 1, fix: 'c' } } as any
    expect([typed(spot, 'line 2'), typed(spot, '3')]).toEqual([1, undefined])
  })

  it('the letters the teacher gets are the ones on the card', async () => {
    const c = await chat()
    const made = await c.teach('What now?')
    const q = (await c.seen(made.data.lesson)).lesson.steps[0].question
    const order = shuffled(2, q.id)
    expect(made.text).toContain(`A) ${q.answer.options[order[0]!].text} B) ${q.answer.options[order[1]!].text}`)
  })

  it('a typed letter is marked by code, whatever the teacher thinks of it', async () => {
    const c = await chat()
    const { data: { lesson } } = await c.teach('What now?')
    const before = await c.seen(lesson)
    const q = before.lesson.steps[0].question
    const wrong = LETTERS[shuffled(2, q.id).indexOf(1)]!
    expect((await c.call('grade_answer', { lesson, question: q.id, covered: [true], answer: wrong })).text).toContain('Recorded as wrong')
    // The card hears about it, and shows the same option.
    expect((await c.call('get_lesson', { lesson, have: before.rev })).data.done).toMatchObject([{ question: q.id, result: 'wrong', answer: '1' }])
  })

  for (const first of ['tap', 'type'] as const) it(`counts once when they do both (${first} first)`, async () => {
    const c = await chat()
    const { data: { lesson } } = await c.teach('What now?')
    const q = (await c.seen(lesson)).lesson.steps[0].question
    for (const right of [false, true]) {
      const i = right ? 0 : 1
      const both = { tap: () => c.call('answer', tap(lesson, q.id, i)), type: () => c.call('grade_answer', { lesson, question: q.id, covered: [right], answer: LETTERS[shuffled(2, q.id).indexOf(i)]! }) }
      await both[first]()
      await both[first === 'tap' ? 'type' : 'tap']()
    }
    // One wrong and one right, and the right one came after the wrong one.
    expect((await c.attempts()).map((a) => [a.result, a.helped])).toEqual([['wrong', false], ['right', true]])
  })
})

it('a waiting question is the only one asked', async () => {
  const c = await chat()
  const { data: { lesson } } = await c.teach('What now?')
  const { text } = await c.call('next_step', { intent: 'teach', course: 'C', graded: 'no', lesson, noticed: ['side_detail'] })
  expect(text).toContain('save it with grade_answer first')
  await c.teach('And then?')
  expect((await c.call('next_step', { intent: 'unstick', course: 'C', graded: 'no', lesson, noticed: ['too_hard'] })).text).toContain('ask no other one')
})

it('a wrong belief gets one question to break it, then the reason', () => {
  expect(SITUATIONS.wrong_belief.do).toMatch(/one short question[\s\S]*Then give the reason[\s\S]*straight away/)
})
