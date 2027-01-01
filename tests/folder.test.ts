/** The student's own folder: made only after a yes, and never at the cost of a file of theirs. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { courseFolders, safeName } from '../src/server/folder.ts'
import { openPaths } from '../src/server/open-files.ts'
import { newCode, Room } from '../src/server/room.ts'
import { sqliteStore } from '../src/server/store.ts'
import { buildServer } from '../src/server/tools.ts'
import { choice } from './helpers.ts'

let home: string
const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }
beforeEach(() => {
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'profx-home-')))
  process.env.HOME = process.env.USERPROFILE = home
  mkdirSync(join(home, '.profx'))
  mkdirSync(join(home, 'notes'))
})
afterEach(() => { Object.assign(process.env, before); rmSync(home, { recursive: true, force: true }) })
const note = (name: string, text: string, dir = 'notes') => { const p = join(home, dir, name); writeFileSync(p, text); return p }
const materials = (course: string) => join(home, 'ProfX', course, 'materials')

async function local() {
  const store = sqliteStore(':memory:')
  const code = newCode()
  await Room.start(store, code)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await buildServer({ store, screens: { lesson: '', files: '' }, local: { code, open: openPaths, folders: courseFolders(join(home, '.profx')) } }).connect(a)
  const client = new Client({ name: 't', version: '1' })
  await client.connect(b)
  const call = async (name: string, args: object) => { const r = await client.callTool({ name, arguments: args as Record<string, unknown> }); return { text: (r.content as { text: string }[]).map((c) => c.text).join('\n'), data: r.structuredContent as any, error: !!r.isError } }
  return { call, client }
}

it('asks once, writes nothing before a yes, and then brings in what was added before', async () => {
  const { call } = await local()
  const first = note('week 1.md', '# Demand\nDemand falls when price rises.')
  expect((await call('add_files', { course: 'ECON 2301', paths: [first] })).text).toContain('Ask once')
  expect((await call('add_files', { course: 'ECON 2301', paths: [note('week 2.md', '# Supply\nSupply rises.')] })).text).not.toContain('Ask once')
  expect(existsSync(join(home, 'ProfX'))).toBe(false)
  expect((await call('course_folder', { allow: true })).text).toContain(join(home, 'ProfX'))
  expect(readdirSync(materials('ECON 2301')).sort()).toEqual(['week 1.md', 'week 2.md'])
  expect(existsSync(first)).toBe(true)
})

it('a no is kept, and nothing is written', async () => {
  const { call } = await local()
  await call('course_folder', { allow: false })
  expect((await call('add_files', { course: 'BIO 101', paths: [note('a.md', '# Cells\nA cell.')] })).text).not.toMatch(/folder/i)
  expect(existsSync(join(home, 'ProfX'))).toBe(false)
})

it('reads a file dropped into the course folder once, and again only when it changed', async () => {
  const { call } = await local()
  await call('add_files', { course: 'HIST 210', paths: [note('a.md', '# Treaty\nThe treaty.')] })
  await call('course_folder', { allow: true })
  const next = async () => (await call('next_step', { intent: 'teach', course: 'HIST 210' })).text
  expect(await next()).not.toContain('New in their course folder')
  const dropped = join(materials('HIST 210'), 'b.md')
  writeFileSync(dropped, '# War\nThe war began.')
  // Just written, so it may not be complete yet.
  expect(await next()).not.toContain('New in their course folder')
  utimesSync(dropped, new Date(), new Date(Date.now() - 20_000))
  expect(await next()).toMatch(/New in their course folder[^\n]*b\.md/)
  expect(await next()).not.toContain('New in their course folder')
  writeFileSync(dropped, '# War\nThe war began in spring.')
  utimesSync(dropped, new Date(), new Date(Date.now() - 10_000))
  expect(await next()).toContain('New in their course folder')
  // The new version takes the place of the old one.
  const files = (await call('read_material', { course: 'HIST 210' })).text
  expect(files).toContain('b.md')
  expect(files).not.toContain('b (2).md')
})

it('a no given while files are copied still holds, and two files with one name are both kept', async () => {
  const f = courseFolders(join(home, '.profx'))
  const other = courseFolders(join(home, '.profx'))
  await f.allow(undefined, ['C'])
  mkdirSync(join(home, 'lab'))
  await f.added('C', [note('week1.md', 'lecture')])
  await f.added('C', [note('week1.md', 'lab', 'lab')])
  await f.added('C', [join(home, 'lab', 'week1.md')])
  expect(readdirSync(materials('C')).sort()).toEqual(['week1 (2).md', 'week1.md'])
  const many = Array.from({ length: 30 }, (_, i) => note(`n${i}.md`, 'x'.repeat(50_000)))
  await Promise.all([f.added('C', many), f.save('C', 'l1', 'One', 'x'), other.refuse()])
  expect(await f.save('C', 'l2', 'Two', 'x')).toBeUndefined()
})

it('a file in the way of a course folder is said, and the yes still counts', async () => {
  const f = courseFolders(join(home, '.profx'))
  mkdirSync(join(home, 'ProfX'))
  writeFileSync(join(home, 'ProfX', 'C'), 'in the way')
  expect((await f.allow(undefined, ['C', 'D'])).notes.join()).toContain('"C"')
  expect(existsSync(materials('D'))).toBe(true)
})

it('never replaces a file or a page the student changed', async () => {
  const f = courseFolders(join(home, '.profx'))
  await f.allow(undefined, ['C'])
  writeFileSync(join(materials('C'), 'a.md'), 'mine')
  await f.added('C', [note('a.md', 'other')])
  expect(readFileSync(join(materials('C'), 'a.md'), 'utf8')).toBe('mine')
  const page = (await f.save('C', 'l1', 'Sheet', 'one'))!
  expect(await f.save('C', 'l1', 'Sheet', 'two')).toBe(page)
  expect(readFileSync(page, 'utf8')).toBe('two')
  writeFileSync(page, 'my own words')
  expect(await f.save('C', 'l1', 'Sheet', 'three')).not.toBe(page)
  expect(readFileSync(page, 'utf8')).toBe('my own words')
})

it('stays inside the home folder, whatever a course or a place is called', async () => {
  const f = courseFolders(join(home, '.profx'))
  for (const where of ['\\\\server\\share\\x', '//server/share/x', join(home, '..', 'elsewhere'), join(home, '.ssh'), join(home, 'AppData'), home, join(home, 'no', 'such', 'place')]) await expect(f.allow(where, []), where).rejects.toThrow()
  await f.allow(undefined, ['../../out', 'CON', 'A/B', 'A:B', '...'])
  expect(readdirSync(home).sort()).toEqual(['.profx', 'ProfX', 'notes'])
  expect(readdirSync(join(home, 'ProfX'))).toHaveLength(5)
  expect(safeName('SOCI 1043: Theory?')).toBe('SOCI 1043 Theory')
})

it('does not write through a link put in the place of a course folder', async () => {
  const f = courseFolders(join(home, '.profx'))
  await f.allow(undefined, ['C'])
  const outside = mkdtempSync(join(tmpdir(), 'profx-out-'))
  rmSync(join(home, 'ProfX', 'C'), { recursive: true })
  symlinkSync(outside, join(home, 'ProfX', 'C'), 'junction')
  expect(await f.save('C', 'l1', 'Sheet', 'x')).toBeUndefined()
  await f.added('C', [note('a.md', 'x')])
  expect(readdirSync(outside)).toEqual([])
  rmSync(outside, { recursive: true })
})

it('says so when the folder is gone, and does not make it again by itself', async () => {
  const f = courseFolders(join(home, '.profx'))
  await f.allow(undefined, ['C'])
  rmSync(join(home, 'ProfX'), { recursive: true })
  expect((await f.added('C', [note('a.md', 'x')])).join()).toContain('not at')
  expect(existsSync(join(home, 'ProfX'))).toBe(false)
})

it('a cheat sheet and a kept lesson are pages to print, and nothing in them runs', async () => {
  const { call } = await local()
  await call('course_folder', { allow: true })
  const sheet = await call('teach', { title: 'Growth <script>alert(1)</script>', purpose: 'sheet', course: 'ECON 2301', ideas: [], steps: [{ kind: 'recap', title: 'Rule', say: 'Savings follow $A = P(1 + r)^t$. <img src=x onerror=alert(1)>' }] })
  expect(sheet.text).toContain('page to print')
  const saved = join(home, 'ProfX', 'ECON 2301', 'saved')
  const html = readFileSync(join(saved, readdirSync(saved)[0]!), 'utf8')
  expect(html).toContain('<math')
  expect(html).not.toMatch(/<script|<img/)
  const lesson = (await call('teach', { title: 'Demand', course: 'ECON 2301', ideas: ['Demand'], steps: [{ kind: 'check', say: 'x', question: choice('What happens?') }] })).data.lesson
  const { steps } = (await call('get_lesson', { lesson })).data.lesson
  await call('answer', { lesson, attempt: 'attempt-1', question: steps[0].question.id, response: 0, hints: 0, helped: false })
  expect((await call('change_lesson', { lesson, keep: true })).text).toContain('page to print')
  expect(readdirSync(saved)).toContain('Demand.html')
})

it('the list of lessons opens in place only on their own computer', async () => {
  const { call, client } = await local()
  const lesson = (await call('teach', { title: 'Demand', course: 'ECON 2301', ideas: ['Demand'], steps: [{ kind: 'check', say: 'x', question: choice('What happens?') }] })).data.lesson
  const list = (await call('show', { what: 'lessons' })).data.lesson
  expect((await call('get_lesson', { lesson: list })).data.shelf).toMatchObject([{ id: lesson, title: 'Demand', state: 'open', of: 1 }])
  expect(JSON.stringify((await client.listTools()).tools).length).toBeLessThan(40_000)
})
