import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { limiter, screenDomain, startHttp } from '../src/server/http.ts'
import { newCode } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { VISUALS } from '../src/server/guide.ts'
import { choice, file } from './helpers.ts'

let http: Server
let client: Client
let time = Date.parse('2027-01-10T12:00:00Z')
const store = sqliteStore(':memory:')
const url = () => `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`

async function call(name: string, args: Record<string, unknown>) {
  time += 60_000
  const r = await client.callTool({ name, arguments: args })
  return { text: (r.content as { text: string }[]).map((c) => c.text).join('\n'), data: r.structuredContent as any, error: !!r.isError }
}
const codeIn = (t: string) => /student: (profx-\S+)/.exec(t)![1]!
const lessonIn = (t: string) => /lesson: (\S+)/.exec(t)![1]!

beforeAll(async () => {
  http = await startHttp({ store, screens: { lesson: '<!doctype html>lesson', files: '<!doctype html>files' }, now: () => new Date(time).toISOString() }, { port: 0, host: '127.0.0.1', perMinute: 100_000 })
  client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url())))
})
afterAll(async () => { await client.close(); http.close(); await store.close() })

describe('over a real connection', () => {
  it('offers eleven tools to the model and hides the rest', async () => {
    const { tools } = await client.listTools()
    const hidden = (t: (typeof tools)[number]) => (t._meta?.ui as { visibility?: string[] } | undefined)?.visibility?.includes('app')
    expect(tools.filter((t) => !hidden(t)).map((t) => t.name).sort()).toEqual(['add_files', 'add_text', 'change_lesson', 'grade_answer', 'next_step', 'read_material', 'save_findings', 'save_ideas', 'save_note', 'show', 'teach'])
    expect(tools.filter(hidden)).toHaveLength(10)
    expect(JSON.stringify(tools.filter((t) => !hidden(t))).length).toBeLessThan(32_000)
  })
  it('says its real version, and what Claude has to know about listening and recordings', async () => {
    expect(client.getServerVersion()?.version).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version)
    expect(readFileSync('src/screen/host.ts', 'utf8')).toContain(`version: '${client.getServerVersion()?.version}'`)
    expect(client.getInstructions()).toContain('speaker button')
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'nets' })).text)
    expect((await call('add_files', { student, course: 'Nets' })).text).toContain('does not take recordings')
  })
  it('a lesson link alone cannot remove or hand in a lesson', async () => {
    const opened = await call('teach', { student: codeIn((await call('next_step', { intent: 'quiz', topic: 'x' })).text), title: 'Q', course: 'C', purpose: 'quiz', ideas: ['X'], complete: true, steps: [{ kind: 'check', say: 'q', question: choice('Why?') }] })
    const lesson = lessonIn(opened.text)
    await call('keep_place', { lesson, keep: false, hand_in: true })
    const now = (await call('get_lesson', { lesson })).data.lesson
    expect(now.handedIn).toBeUndefined()
  })
  it('serves the screens', async () => {
    const r = await client.readResource({ uri: 'ui://profx/lesson.html' })
    expect(r.contents[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app', text: expect.stringContaining('lesson') })
  })

  it('invites their own files once, when a map or an exam starts without any', async () => {
    const student = codeIn((await call('next_step', { intent: 'map', topic: 'sociology', course: 'SOCI 1043', graded: 'no' })).text)
    const idea = (name: string) => ({ name, gist: `What ${name} is.`, kind: 'concept' })
    const offer = /None of this comes from their own files/
    expect((await call('save_ideas', { student, course: 'SOCI 1043', ideas: [idea('Norms'), idea('Roles')] })).text).toMatch(offer)
    expect((await call('save_ideas', { student, course: 'SOCI 1043', ideas: [idea('Class')] })).text).not.toMatch(offer)
    expect((await call('next_step', { student, intent: 'teach', topic: 'Norms', course: 'SOCI 1043', graded: 'no' })).text).not.toMatch(offer)
    expect((await call('next_step', { student, intent: 'exam', course: 'SOCI 1043', graded: 'no' })).text).toMatch(offer)
    await call('add_text', { student, course: 'BIO 101', name: 'Outline', pages: [{ n: 1, text: 'Week 1: cells.' }] })
    expect((await call('save_ideas', { student, course: 'BIO 101', ideas: [idea('Cells')] })).text).not.toMatch(offer)
    expect((await call('next_step', { student, intent: 'exam', course: 'BIO 101', graded: 'no' })).text).not.toMatch(offer)
  })

  it('takes a course under any name or code', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'loops', graded: 'no' })).text)
    for (const course of ['SOCI 1043', 'MAT137H1', '6.1010', 'Art History', 'Études françaises 1', 'Bio w/ Dr. K (Tues)', '42']) {
      await call('add_text', { student, course, name: `Notes for ${course}`, pages: [{ n: 1, text: `Only page of the notes for ${course}.` }] })
      const { text } = await call('read_material', { student, course })
      expect(text, course).toContain(`Notes for ${course}`)
      expect(text.match(/Notes for /g), course).toHaveLength(1)
    }
  })

  it('offers what is half done to someone who comes back, but not to someone who names a topic', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'loops', course: 'Python', graded: 'no' })).text)
    const lesson = lessonIn((await call('teach', { student, title: 'Loops', course: 'Python', ideas: ['Loops'], steps: [{ kind: 'check', say: 'One.', question: choice('First?') }, { kind: 'check', say: 'Two.', question: choice('Second?') }] })).text)
    const { lesson: saved } = (await call('get_lesson', { lesson })).data
    await call('answer', { lesson, attempt: 'attempt-back', question: saved.steps[0].question.id, response: 0, hints: 0, helped: false, seconds: 9 })
    const teach = (more: object = {}) => call('next_step', { student, intent: 'teach', graded: 'no', ...more })
    expect((await teach()).text).not.toContain('Still open')
    time += 26 * 3_600_000
    expect((await teach({ topic: 'recursion' })).text).not.toContain('Still open')
    time += 26 * 3_600_000
    expect((await teach()).text).toContain('Still open: "Loops" in Python, 1 of 2 answered')
  })

  it('takes one student from a first question to a proven idea', async () => {
    const start = await call('next_step', { intent: 'teach', topic: 'congestion control', graded: 'no' })
    const student = codeIn(start.text)
    expect(start.text).toContain('NEXT MOVE: teach')
    expect(start.text).toContain('LESSON FORMAT')

    const opened = await call('teach', { student, title: 'Congestion control', course: 'CPSC 441', ideas: ['Congestion control'], steps: [
      { kind: 'explain', say: 'Here is why.', visual: VISUALS.system.example },
      { kind: 'try', say: 'Now you.', question: choice('What does the window do after a loss?', { hints: ['What does a loss mean?'] }), rescue: { say: 'Think of a road.', question: { ask: 'A full road needs ___ cars', because: 'Fewer cars clear it.', answer: { type: 'blank', accept: ['fewer', 'less'] } } } },
      { kind: 'check', say: 'Alone now.', question: { ask: 'The window is 40 and a loss happens. What is it now?', because: 'Half of 40.', answer: { type: 'number', value: '40/2', traps: [{ value: '80', mistake: 'mixes up loss and success', say: 'It shrinks.' }] } } },
      { kind: 'check', say: 'Broken step' },
    ] })
    const lesson = lessonIn(opened.text)
    expect(opened.data).toEqual({ lesson, card: expect.any(String) })
    expect(opened.text).toMatch(/Left out[\s\S]*step 4 \(check\)/)

    const seen = await call('get_lesson', { lesson })
    expect(seen.data.lesson.steps).toHaveLength(3)
    expect((await call('get_lesson', { lesson, have: seen.data.rev })).data).toEqual({ rev: seen.data.rev })
    const [, first, second] = seen.data.lesson.steps

    const wrong = await call('answer', { lesson, attempt: 'attempt-1', question: first.question.id, response: 1, confidence: 3, hints: 0, helped: false })
    expect(wrong.data).toMatchObject({ mark: { result: 'wrong', mistake: 'mixes up loss and success' }, move: { kind: 'correct_belief' } })
    await call('answer', { lesson, attempt: 'attempt-1', question: first.question.id, response: 1, confidence: 3, hints: 0, helped: false })

    const said = await call('next_step', { student, intent: 'teach', topic: 'congestion control', lesson })
    expect(said.text.match(/mixes up loss and success/g)!.length).toBeGreaterThan(0)
    expect(said.text).toContain('×1')
    expect(said.text).toMatch(/answer it with a card[\s\S]*Finish this lesson/)
    expect(said.text).toContain('Sure but wrong')

    const changed = await call('change_lesson', { student, lesson, add: [{ kind: 'teachback', say: 'Teach me.', question: { ask: 'Why does TCP slow down?', because: 'b', newContext: true, answer: { type: 'explain', points: ['Loss means full', 'Less traffic clears it'] } } }], cue: { step: first.id, say: 'Look here again.' } })
    expect(changed.text).toContain('4 steps')
    expect(changed.text).toContain(`call show (what: "lesson", lesson: "${lesson}")`)
    expect((await call('show', { student, what: 'lesson', lesson })).data).toEqual({ lesson, card: expect.any(String) })
    const now = await call('get_lesson', { lesson })
    expect(now.data.lesson.cue).toMatchObject({ step: first.id })
    expect(now.data.done).toHaveLength(1)

    expect((await call('answer', { lesson, attempt: 'attempt-2', question: second.question.id, response: '20', confidence: 2, hints: 0, helped: false })).data).toMatchObject({ mark: { result: 'right' }, level: 'learning' })
    const talk = now.data.lesson.steps[3].question.id
    expect((await call('answer', { lesson, attempt: 'attempt-3', question: talk, response: 'Loss means the net is full so send less', hints: 0, helped: false })).data).toMatchObject({ waiting: true })
    expect((await call('next_step', { student, intent: 'teach', lesson })).text).toMatch(/WAITING FOR YOU[\s\S]*send less/)
    expect((await call('grade_answer', { student, lesson, question: talk, covered: [true] })).error).toBe(true)
    expect((await call('grade_answer', { student, lesson, question: talk, covered: [true, true] })).text).toMatch(/right[\s\S]*learning/)
    expect((await call('grade_answer', { student, lesson, question: talk, covered: [true, true] })).text).toContain('no answer to grade')

    time += 3 * 86_400_000
    const back = await call('next_step', { student, intent: 'resume' })
    expect(back.text).toContain('NEXT MOVE: review')
    const quiz = await call('teach', { student, title: 'Again', purpose: 'review', ideas: ['congestion controls'], steps: [{ kind: 'check', say: 'q', question: { ask: 'A call centre is swamped. By the same idea, new calls should be ___', because: 'b', newContext: true, answer: { type: 'blank', accept: ['reduced', 'fewer'] } } }] })
    const l2 = lessonIn(quiz.text)
    const q2 = (await call('get_lesson', { lesson: l2 })).data.lesson.steps[0].question.id
    expect((await call('answer', { lesson: l2, attempt: 'attempt-4', question: q2, response: 'Reduced', hints: 0, helped: false })).data.level).toBe('practised')
    time += 4 * 86_400_000
    expect((await call('answer', { lesson: l2, attempt: 'attempt-5', question: q2, response: 'Fewer', hints: 0, helped: false })).data.level).toBe('proven')
  })

  it('reads files, checks quotes and builds a ranked map', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach', course: 'Nets', has_material: true })).text)
    const upload = (await call('add_files', { student, course: 'Nets' })).data.upload
    const pdf = file('Lecture 1.pdf', 'Congestion window\nThe congestion window is cut in half after a loss.', 'Slow start\nSlow start doubles the congestion window each round.')
    expect((await call('save_pages', { upload, course: 'Nets', file: pdf })).data).toMatchObject({ pages: 2 })
    expect((await call('save_pages', { upload, course: 'Nets', file: { ...pdf, name: 'copy.pdf' } })).data.note).toContain('same content')
    expect((await call('read_material', { student })).text).toMatch(/Lecture 1\.pdf[\s\S]*congestion window/)
    expect((await call('read_material', { student, search: 'slow start doubles' })).text).toContain('page 2')
    expect((await call('read_material', { student, pages: [1] })).text).toContain('cut in half')
    const map = await call('save_ideas', { student, course: 'Nets', ideas: [
      { name: 'Slow start', gist: 'Doubling', needs: ['Congestion window'], quotes: [{ file: 'Lecture 1.pdf', page: 1, text: 'Slow start doubles the congestion window' }, { file: 'Lecture 1.pdf', page: 1, text: 'invented words that are nowhere' }] },
      { name: 'Congestion window', gist: 'How much may be in flight', kind: 'formula' },
    ] })
    expect(map.text).toMatch(/Path \(\d+ min\): Congestion window → Slow start/)
    expect(map.text).toContain('quote removed')
    const shown = await call('show', { student, what: 'map', course: 'Nets' })
    const drawn = (await call('get_lesson', { lesson: lessonIn(shown.text) })).data.lesson
    expect(drawn.steps[0].visual).toMatchObject({ type: 'map', links: [{ from: 'congestion-window', to: 'slow-start' }] })
    const page = await call('teach', { student, title: 'The page', steps: [{ kind: 'explain', say: 'x', visual: { type: 'page', file: 'lecture 1.pdf', page: 1, marks: ['cut in half after a loss'] }, sources: [{ file: 'Lecture 1.pdf', page: 2, text: 'cut in half after a loss' }] }] })
    const lesson = (await call('get_lesson', { lesson: lessonIn(page.text) })).data.lesson
    expect(lesson.steps[0].sources[0]).toMatchObject({ page: 1, match: 'exact' })
    expect((await call('get_page', { lesson: lesson.id, file: 'Lecture 1.pdf', page: 1 })).data.lines).toHaveLength(2)
    expect((await call('delete_everything', { upload, sure: true })).error).toBe(true)
    expect((await call('read_material', { student })).error).toBe(false)
    await call('delete_everything', { student, sure: true })
    expect((await call('read_material', { student })).error).toBe(true)
  })

  it('finds a course under another spelling, and names what is not solid on a cheat sheet', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach' })).text)
    await call('add_text', { student, name: 'Lecture 1', course: 'CPSC 441', pages: [{ n: 1, text: 'Loss means the network is full, so the sender slows down.' }] })
    const made = await call('teach', { student, title: 'Loss', course: 'cpsc441', ideas: ['Loss'], steps: [{ kind: 'check', say: 'x', question: choice('Why slow down?') }], complete: true })
    await call('answer', { student, lesson: lessonIn(made.text), attempt: 'attempt-1', question: made.data.steps?.[0]?.question?.id ?? /Question (\w+):/.exec(made.text)![1], response: 1, hints: 0, helped: false })
    const sheet = (await call('next_step', { student, intent: 'cheatsheet', course: 'cpsc 441' })).text
    expect(sheet).toContain('Lecture 1')
    expect(sheet).toContain('Not solid yet: Loss')
    expect((await call('next_step', { student, intent: 'exam', course: 'History', topic: 'World War 1' })).text).not.toContain('Lecture 1')
  })

  it('does not drag a new topic into an old course', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'tcp' })).text)
    await call('save_ideas', { student, course: 'Nets', ideas: [{ name: 'TCP', gist: 'g' }] })
    expect((await call('next_step', { student, intent: 'teach', topic: 'photosynthesis' })).text).toMatch(/start with photosynthesis/i)
    expect((await call('next_step', { student, intent: 'teach', topic: 'Nets', course: 'Nets' })).text).toContain('on "TCP"')
  })
  it('keeps students apart and explains mistakes', async () => {
    expect((await call('teach', { title: 'x', steps: [{ kind: 'explain', say: 'x' }] })).text).toContain('next_step first')
    expect((await call('next_step', { intent: 'resume', student: newCode() })).text).toContain('No saved progress')
    expect((await call('next_step', { intent: 'resume', student: 'profx-1' })).text).toContain('not complete')
    expect((await call('get_lesson', { lesson: 'aaaaaaaaaaaaaaaaaaaa' })).error).toBe(true)
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'x' })).text)
    expect((await call('teach', { student, title: 'x', steps: [{ kind: 'try', say: 'x' }] })).text).toContain('needs a question')
    expect((await call('show', { student, what: 'map' })).text).toContain('at least two ideas')
  })
  it('never keeps the code itself', async () => {
    const student = codeIn((await call('next_step', { intent: 'teach', topic: 'x' })).text)
    const { DatabaseSync } = await import('node:sqlite')
    expect(DatabaseSync).toBeDefined()
    expect(await store.get(student, 'student', student)).toBeUndefined()
  })
})

it('answers a health check and refuses other addresses', async () => {
  const base = url().replace('/mcp', '')
  expect(await (await fetch(`${base}/health`)).text()).toBe('ok')
  expect((await fetch(`${base}/other`)).status).toBe(404)
  expect((await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(4_000_001) })).status).toBe(413)
})
it('slows down a flood and lets it recover', () => {
  let t = 0
  const allow = limiter(3, () => t)
  expect([1, 2, 3, 4].map(() => allow('a'))).toEqual([true, true, true, false])
  expect(allow('b')).toBe(true)
  t = 30_000
  expect(allow('a')).toBe(true)
})
it('works out the screen address', () => expect(screenDomain('https://x.dev/mcp')).toMatch(/^[0-9a-f]{32}\.claudemcpcontent\.com$/))
