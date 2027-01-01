import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { INTENTS } from '../src/server/brain.ts'

const skills = readdirSync('plugin/skills').map((name) => ({ name, text: readFileSync(`plugin/skills/${name}/SKILL.md`, 'utf8') }))
const commands = readdirSync('plugin/commands').map((f) => ({ name: f.replace('.md', ''), text: readFileSync(`plugin/commands/${f}`, 'utf8') }))
const code = ['src/server/tools.ts', 'src/shared/lesson.ts', 'src/server/ideas.ts', 'src/server/teaching.ts', 'src/server/findings.ts'].map((f) => readFileSync(f, 'utf8')).join('\n')
const about = /^---\r?\n([\s\S]*?)\r?\n---/

test('every skill can be found by its name and says when to use it', () => {
  for (const s of skills) {
    const head = about.exec(s.text)?.[1] ?? ''
    expect(head).toContain(`name: ${s.name}\n`)
    const description = JSON.parse(/^description: (".*")$/m.exec(head)?.[1] ?? '""') as string
    expect(description.length, s.name).toBeGreaterThan(80)
    expect(description.length, s.name).toBeLessThan(1024)
  }
})

test('every command asks for a real next step and names a real skill', () => {
  for (const c of commands) {
    const intent = /with intent `(\w+)`/.exec(c.text)?.[1]
    expect(INTENTS, c.name).toContain(intent)
    for (const [, skill] of c.text.matchAll(/the ([a-z-]+) skill/g)) expect(skills.map((s) => s.name), c.name).toContain(skill)
    expect(skills.map((s) => s.name), 'a command hidden by a skill').not.toContain(c.name)
  }
})

test('skills and commands only name tools, intents and fields that exist', () => {
  for (const { name, text } of [...skills, ...commands]) {
    for (const [, word] of text.matchAll(/`([a-z_]+)(?::[^`]*)?`/g)) expect(new RegExp(`\\b${word}\\b`).test(code) || (INTENTS as readonly string[]).includes(word!), `${name}: ${word}`).toBe(true)
  }
})

test('sample courses come from many subjects, never one', () => {
  const subjects = (text: string) => new Set([...text.matchAll(/\b([A-Z]{2,4}) ?\d{3,4}\b/g)].map((m) => m[1]))
  expect(subjects(code).size).toBeGreaterThanOrEqual(5)
  for (const s of [...skills, ...commands]) expect(subjects(s.text).size, s.name).not.toBe(1)
})
