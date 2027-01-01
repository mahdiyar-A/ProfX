/** One test for each mistake that reviews and real lessons turned up, so none comes back. */
import { createConnection, type AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { decide, type Situation } from '../src/server/brain.ts'
import { VISUALS } from '../src/server/guide.ts'
import { startHttp } from '../src/server/http.ts'
import { openPaths } from '../src/server/open-files.ts'
import { Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { strangers } from '../src/server/tools.ts'
import { checkSteps } from '../src/shared/lesson.ts'
import { formula } from '../src/shared/math.ts'
import { readFile } from '../src/shared/read-file.ts'
import { score } from '../src/shared/score.ts'
import { choice, file } from './helpers.ts'

const ask = choice('What happens?')
const attempt = (id: string, question: string, response: unknown) => ({ attempt: id, question, response, confidence: 3 as const, hints: 0, helped: false })
const teach = (room: Room, more: object = {}) => room.teach({ title: 'Lesson', purpose: 'teach', ideas: [], complete: true, steps: [{ kind: 'try', say: 'x', question: ask }], ...more })
const words = { ask: 'Why?', because: 'b', answer: { type: 'explain', points: ['one', 'two'] } }

describe('what a student has shown', () => {
  it('goes to the saved idea, whichever of its names the lesson used', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    await room.saveIdeas([{ name: 'Transmission Control Protocol', also: ['TCP'], kind: 'process', gist: 'g', needs: [], quotes: [], mistakes: [] }], 'Nets')
    const { lesson } = await teach(room, { course: 'Nets', ideas: ['TCP'] })
    const { move } = await room.answer(lesson.id, attempt('attempt-1', lesson.steps[0]!.question!.id!, 1))
    expect(move!.kind).toBe('correct_belief')
    expect((await room.progress('Nets')).map((p) => [p.name, p.level])).toEqual([['Transmission Control Protocol', 'learning']])
  })
  it('counts when the idea was saved in another course', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    await room.saveIdeas([{ name: 'Limits', also: [], kind: 'concept', gist: 'g', needs: [], quotes: [], mistakes: [] }], 'Calc')
    const { lesson } = await teach(room, { ideas: ['Limits'] })
    expect((await room.answer(lesson.id, attempt('attempt-1', lesson.steps[0]!.question!.id!, 1))).move!.kind).toBe('correct_belief')
  })
  it('counts the same words again on another day, and a second marking corrects the first', async () => {
    let now = '2027-01-01T10:00:00.000Z'
    const room = await Room.open(sqliteStore(':memory:'), undefined, () => now)
    const { lesson } = await teach(room, { ideas: ['Loss'], steps: [{ kind: 'check', say: 'x', question: words }] })
    const q = lesson.steps[0]!.question!.id!
    await room.grade(lesson.id, q, [true, false], { answer: 'my words' })
    await room.grade(lesson.id, q, [true, true], { answer: 'my words' })
    expect((await room.attempts()).map((a) => a.result)).toEqual(['right'])
    now = '2027-01-03T10:00:00.000Z'
    await room.grade(lesson.id, q, [true, true], { answer: 'my words' })
    expect(await room.attempts()).toHaveLength(2)
  })
  it('does not count a move twice when the same answer is sent again', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room, { ideas: ['Loss'] })
    for (let i = 0; i < 3; i++) await room.answer(lesson.id, attempt('attempt-1', lesson.steps[0]!.question!.id!, 1))
    expect((await room.attempts())).toHaveLength(1)
    expect((await room.student()).recent).toHaveLength(0)
  })
})

describe('changing an open lesson', () => {
  it('forgets an answer that waits for a question that is gone', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room, { steps: [{ kind: 'check', say: 'x', question: words }] })
    await room.answer(lesson.id, attempt('attempt-1', lesson.steps[0]!.question!.id!, 'because'))
    await room.changeLesson(lesson.id, { replace: [{ step: lesson.steps[0]!.id!, with: { kind: 'explain', say: 'Instead.' } }] })
    expect(await room.report(lesson.id)).toEqual([])
  })
  it('never gives two questions the same id', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room, { steps: [{ kind: 'explain', say: 'a' }] })
    const step = { kind: 'try', say: 'x', question: { ...ask, id: 'q9' } }
    const changed = await room.changeLesson(lesson.id, { add: [step], replace: [{ step: lesson.steps[0]!.id!, with: step }] })
    expect(new Set(changed.lesson.steps.map((s) => s.question!.id)).size).toBe(2)
    expect(changed.done).toContain('1 step added')
  })
})

describe('what the teacher is told', () => {
  it('names the step, shows the right format and reports fields that do not exist', () => {
    const { controls, ...plot } = VISUALS.plot.example as any
    const bad = checkSteps([{ kind: 'explain', say: 'x', visual: { ...plot, sliders: controls } }])
    expect(bad.problems[0]!.at).toBe('step 1 (explain).visual.curves.0.expr')
    expect(bad.ignored).toEqual(['step 1 (explain).visual.sliders'])
    expect(bad.broken).toEqual([{ step: 0, visual: 'plot' }])
  })
  it('sends the format back with the problem', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { problems } = await teach(room, { steps: [{ kind: 'explain', say: 'fine' }, { kind: 'explain', say: 'x', visual: { type: 'plot' } }, { kind: 'explain', say: 'x', visual: { type: 'video' } }] })
    expect(problems.join('\n')).toContain('"controls"')
    expect(problems.join('\n')).toContain('There is no visual "video"')
  })
  it('takes plain numbers where text is expected', () => {
    expect(checkSteps([{ kind: 'try', say: 'x', question: { ask: '2+2?', because: 'b', answer: { type: 'number', value: 4 } } }, { kind: 'explain', say: 'x', visual: { type: 'cells', frames: [{ say: 'a', cells: [1, 2] }, { say: 'b', cells: [2, 1] }] } }]).problems).toEqual([])
  })
  it('notices files from another course', () => {
    expect(strangers(['SOCI303 Reflection.pdf', 'SOCI303_Notes.pdf', 'S26 ECON 311 LEC 01.pdf', 'Chapter 2.pptx'], 'SOCI 301').join(' ')).toMatch(/say SOCI 303, not SOCI 301.*ECON 311/s)
    expect(strangers(['CPSC441_a.pdf', 'b.pdf'], 'CPSC 441')).toEqual([])
    // Code styles from other universities.
    for (const [mine, other] of [['SOCI 1043', 'SOCI 1053'], ['BIO-101', 'CHM 101'], ['GG369', 'GG231'], ['MAT137H1', 'MAT157Y1'], ['ENGL 1100.03', 'HIST 1301']] as const) {
      expect(strangers([`${mine} a.pdf`, `${mine}_b.pdf`, `${other} c.pdf`], mine).join(' '), mine).toContain(`otherwise: ${other} c.pdf`)
    }
    expect(strangers(['SOCI 1043 a.pdf', 'FALL 2025.pdf', 'SOCI 2025.pdf', 'LEC 101.pdf', 'EXAM 2024.pdf', 'CH 100.pdf'], 'SOCI 1043')).toEqual([])
  })
  it('finds words with accents and plurals in the files', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    await room.saveFile(file('a.pdf', 'Schrödinger theories explained'), 'C', false)
    for (const query of ['Schrödinger', 'schrodinger', 'theories', 'theory']) expect(await room.search(query), query).toHaveLength(1)
  })
})

describe('the next move', () => {
  const base: Situation = { now: '2027-01-01T01:00:00.000Z', intent: 'unstick', noticed: [], graded: 'no', hasMaterial: false, topic: 'log rules', ideas: [], attempts: [], justAnswered: false, recent: [], level: 'beginner' }
  it('asks for the cause once, not twice', () => {
    expect(decide(base).kind).toBe('ask_diagnostic')
    expect(decide({ ...base, recent: [{ kind: 'ask_diagnostic' }] }).kind).toBe('teach')
  })
  it('answers a belief they already said out loud', () => {
    expect(decide({ ...base, noticed: ['wrong_belief'] }).kind).toBe('correct_belief')
  })
  it('picks visuals from the kind of topic before anything is saved', () => {
    expect(decide({ ...base, intent: 'teach', kind: 'formula' }).visuals).toEqual(['plot'])
  })
  it('makes the map before planning a rescue', () => {
    expect(decide({ ...base, intent: 'catchup', minutes: 180, hasMaterial: true }).how).toContain('save_ideas')
  })
  it('reads a deadline in another time zone', () => {
    expect(decide({ ...base, intent: 'teach', deadline: '2026-12-31T18:00:00-08:00' }).steps).toEqual(['explain', 'example', 'check'])
  })
})

describe('after answers', () => {
  const q = (idea: string, ask: string) => ({ kind: 'check', say: 'x', question: { ...choice(ask), idea } })
  const setup = async (purpose: string) => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room, { purpose, ideas: ['Oxygen', 'Light'], steps: [q('Oxygen', 'Where from?'), q('Light', 'Where to?'), q('Light', 'And now?')] })
    // The first was certain and wrong, the rest right.
    for (const [i, s] of lesson.steps.entries()) await room.answer(lesson.id, { ...attempt(`attempt-${i}`, s.question!.id!, i ? 0 : 1), confidence: i ? 2 : 3 })
    return { room, lesson: lesson.id }
  }
  it('says how a quiz went and starts with the mistake they were sure of', async () => {
    const { room, lesson } = await setup('quiz')
    const move = await room.next({ intent: 'quiz', lesson, topic: 'photosynthesis' })
    expect(move).toMatchObject({ kind: 'debrief', idea: 'oxygen' })
    expect(move.how).toMatch(/2 of 3 right.*Where from\?.*certain/s)
    expect((await room.next({ intent: 'teach', lesson })).kind).toBe('correct_belief')
  })
  it('goes on from the open mistake in a lesson instead of starting over', async () => {
    const { room, lesson } = await setup('teach')
    expect(await room.next({ intent: 'teach', lesson, topic: 'how plants work' })).toMatchObject({ kind: 'correct_belief', idea: 'oxygen' })
  })
  it('lets the student move on', async () => {
    const { room, lesson } = await setup('teach')
    expect((await room.next({ intent: 'teach', lesson, topic: 'volcanoes', noticed: ['changed_topic'] })).kind).not.toBe('correct_belief')
  })
  it('names files the plan does not cover', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    await room.saveFile(file('one.pdf', 'Loss means the queue is full'), 'C', false)
    await room.saveFile(file('two.pdf', 'Routing finds a path'), 'C', false)
    await room.saveIdeas([{ name: 'Loss', also: [], kind: 'concept', gist: 'g', needs: [], quotes: [{ file: 'one.pdf', page: 1, text: 'Loss means the queue is full' }], mistakes: [] }], 'C')
    expect(await room.unread('C')).toEqual(['two.pdf'])
  })
})

describe('marking', () => {
  const number = (value: string, response: string) => score({ answer: { type: 'number', value, traps: [] } }, response).result
  const blank = (accept: string, response: string) => score({ answer: { type: 'blank', accept: [accept] } }, response).result
  it.each([['100', '10²', 'right'], ['25', '2⁵', 'wrong'], ['32', '2⁵', 'right'], ['0.01', '10⁻²', 'right'], ['0.25', '0.25%', 'wrong'], ['0.25', '25%', 'right'], ['25', '25%', 'right']])('%s: %s is %s', (value, response, result) => expect(number(value, response)).toBe(result))
  it.each([['n!', 'n', 'wrong'], ["f'", 'f', 'wrong'], ["f'", "f'", 'right'], ['102', '10²', 'wrong'], ['osmosis', 'Osmosis!', 'right'], ["don't", "Don't!", 'right']])('%s: %s is %s', (accept, response, result) => expect(blank(accept, response)).toBe(result))
})

describe('attacks', () => {
  const fast = async (run: () => unknown) => { const t = performance.now(); await run(); return performance.now() - t }
  it('does not freeze on hostile text', async () => {
    expect(await fast(() => score({ answer: { type: 'blank', accept: ['a'] } }, '!'.repeat(500_000) + 'a'))).toBeLessThan(200)
    expect(await fast(() => readFile('a.md', new TextEncoder().encode(`# a${' '.repeat(50_000)}b`)))).toBeLessThan(500)
    const heavy = formula('poissonpdf(99999, 99999)')
    expect(await fast(() => { for (let i = 0; i < 5000; i++) heavy.at({}) })).toBeLessThan(500)
    expect(formula('choose(1000, 501)').at({}) / 2.6975e299).toBeCloseTo(1, 1)
  })
  it('refuses network paths', async () => {
    for (const path of ['\\\\localhost\\c$\\Windows\\win.ini', '//localhost/c$/Windows/win.ini']) expect((await openPaths([path])).notes[0]).toContain('could not be opened')
  })
  it('lets a lesson id open its lesson and nothing more', async () => {
    const store = sqliteStore(':memory:')
    const room = await Room.open(store, undefined)
    await room.saveFile(file('Private.pdf', 'secret'), 'C', false)
    await room.saveFile(file('Two.pdf', 'open words here', 'hidden words here'), 'C', false)
    const { lesson } = await teach(room)
    await expect(Room.byLink(store, lesson.id, 'upload')).rejects.toThrow('cannot be used')
    await expect(room.citedPage(lesson.id, 'Private.pdf', 1)).rejects.toThrow('does not use that page')
    const { lesson: citing } = await teach(room, { steps: [{ kind: 'explain', say: 'x', sources: [{ file: 'Two.pdf', page: 1, text: 'open words here' }] }] })
    expect((await room.citedPage(citing.id, 'Two.pdf', 1)).page.text).toContain('open words')
    await expect(room.citedPage(citing.id, 'Two.pdf', 2)).rejects.toThrow('does not use that page')
  })
  it('survives a broken address and refuses many messages in one request', async () => {
    const http = await startHttp({ store: sqliteStore(':memory:'), screens: { lesson: '', files: '' } }, { port: 0, host: '127.0.0.1' })
    const { port } = http.address() as AddressInfo
    const raw = await new Promise<string>((done) => { const s = createConnection(port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); let got = ''; s.on('data', (d) => { got += d }).on('close', () => done(got)) })
    expect(raw).toContain('404')
    expect((await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[{},{}]' })).status).toBe(400)
    expect((await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', body: 'x'.repeat(4_100_000) }).catch(() => ({ status: 413 }))).status).toBe(413)
    http.close()
  })
})

describe('goals', () => {
  it('keeps what a challenge shows separate from the challenge', () => {
    const goal = { say: 'Double it', found: 'About 7%.', when: 'r > 7' }
    const { steps } = checkSteps([{ kind: 'try', say: 'x', visual: { ...(VISUALS.plot.example as object), goal } }])
    expect(steps[0]!.visual).toMatchObject({ goal })
  })
})

describe('limits that protect a student', () => {
  it('keeps two scans apart when neither has any text', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    for (const name of ['a.pdf', 'b.pdf']) await room.saveFile(file(name, ''), 'C', false)
    expect(await room.files()).toHaveLength(2)
  })
  it('says so when a lesson is full, instead of dropping steps quietly', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room)
    const add = Array.from({ length: 20 }, () => ({ kind: 'explain', say: 'x' }))
    for (let i = 0; i < 2; i++) await room.changeLesson(lesson.id, { add })
    const full = await room.changeLesson(lesson.id, { add })
    expect(full.lesson.steps).toHaveLength(60)
    expect(full.done).toBe('19 steps added')
    expect(full.problems.join()).toContain('last 1 were not added')
  })
  it('does not let one shared lesson push out other answers', async () => {
    const room = await Room.open(sqliteStore(':memory:'), undefined)
    const { lesson } = await teach(room)
    const q = lesson.steps[0]!.question!.id!
    for (let i = 0; i < 300; i++) await room.answer(lesson.id, attempt(`attempt-${i}`, q, 1))
    await expect(room.answer(lesson.id, attempt('attempt-x', q, 1))).rejects.toThrow('too many answers')
  })
  it('keeps someone who told us their goal and removes an empty visit', async () => {
    const store = sqliteStore(':memory:')
    const threeDaysAgo = () => new Date(Date.now() - 3 * 86_400_000).toISOString()
    const known = await Room.open(store, undefined, threeDaysAgo)
    await known.learnAbout({ goal: 'pass the final' })
    const empty = await Room.open(store, undefined, threeDaysAgo)
    const back = await Room.open(store, undefined, threeDaysAgo)
    await Room.open(store, back.code)
    expect(await store.expire('2020-01-01')).toBe(1)
    await expect(Room.open(store, empty.code)).rejects.toThrow('No saved progress')
    await Room.open(store, known.code)
    await Room.open(store, back.code)
  })
  it('does not take 0.3% for 30%', () => {
    const q = { answer: { type: 'number' as const, value: '30', unit: '%', tolerance: 0.01, traps: [] } }
    expect(score(q, '0.3%').result).toBe('wrong')
    expect(score(q, '30%').result).toBe('right')
  })
  it('sees many messages behind any amount of blank space', async () => {
    const server = await startHttp({ store: sqliteStore(':memory:'), screens: { lesson: '', files: '' } }, { port: 0, host: '127.0.0.1' })
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: `${' '.repeat(500)}[]` })
    expect(res.status).toBe(400)
    server.close()
  })
})
