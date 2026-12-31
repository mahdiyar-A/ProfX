import { describe, expect, it } from 'vitest'
import { digest, fold, guessRole, readingOrder } from '../src/server/digest.ts'
import type { ReadFile } from '../src/shared/material.ts'

const file = (name: string, pages: [string, string][], kind: ReadFile['kind'] = 'pdf'): ReadFile => ({
  name, kind, warnings: [],
  pages: pages.map(([heading, text], i) => ({ n: i + 1, heading, text: `${heading}\n${text}`, lines: [] })),
})

describe('digest', () => {
  const tcp = file('Lecture 10.pdf', [
    ['Congestion control', 'TCP congestion control slows the sender. The congestion window grows.'],
    ['Congestion control', 'The congestion window halves after loss. Packets are lost when queues overflow.'],
    ['Routing', 'Routers forward packets.'],
  ])
  const ip = file('Lecture 2.pdf', [['Layers', 'Packets move through layers.'], ['Packets', 'Packets carry a header. Routers read packets.']])

  it('finds phrases, joins plurals and says where they are', () => {
    const terms = digest([tcp]).files[0]!.terms
    expect(terms.map((t) => t.term)).toContain('congestion window')
    expect(terms.find((t) => t.term === 'congestion window')!.pages).toEqual([1, 2])
  })
  it('lists a repeated heading once', () => {
    expect(digest([tcp]).files[0]!.outline).toEqual([{ page: 1, title: 'Congestion control' }, { page: 3, title: 'Routing' }])
  })
  it('shows what files share, and puts lecture 2 before lecture 10', () => {
    const both = digest([tcp, ip])
    expect(both.shared.find((t) => t.term === 'packet')!.files).toHaveLength(2)
    expect(both.order).toEqual(['Lecture 2.pdf', 'Lecture 10.pdf'])
  })
  it('knows a syllabus, an exam and an assignment', () => {
    expect(guessRole(file('CPSC441 Outline.pdf', [['', 'Office hours: Monday']]))).toBe('syllabus')
    expect(guessRole(file('W24.pdf', [['Midterm', 'Total marks: 40. Closed book.']]))).toBe('past exam')
    expect(guessRole(file('hw3.pdf', [['', 'Due date: Friday']]))).toBe('assignment')
    expect(readingOrder([{ name: 'exam', role: 'past exam' }, { name: 'z', role: 'slides' }, { name: 's', role: 'syllabus' }])).toEqual(['s', 'z', 'exam'])
  })
  it('handles no files, empty files and other languages', () => {
    expect(digest([])).toMatchObject({ files: [], words: 0 })
    expect(digest([{ name: 'x', kind: 'other', pages: [], warnings: ['empty'] }]).files[0]).toMatchObject({ pages: 0, warnings: ['empty'] })
    const es = digest([file('es.pdf', [['La célula', 'La célula tiene membrana. Cada célula tiene núcleo.'], ['Núcleo', 'El núcleo guarda el ADN.']])])
    expect(es.files[0]!.terms.map((t) => t.term)).toContain('célula')
  })
  it('keeps the end of a long outline', () => {
    const long = file('book.pdf', Array.from({ length: 200 }, (_, i) => [`Topic number ${i} alpha`, 'text'] as [string, string]))
    const shown = digest([long]).files[0]!.outline
    expect(shown.length).toBe(30)
    expect(shown.at(-1)!.page).toBe(200)
  })
  it('folds plurals without breaking other words', () => {
    expect(['packets', 'classes', 'status', 'analysis', 'queries', 'process'].map(fold)).toEqual(['packet', 'class', 'status', 'analysis', 'query', 'process'])
  })
})
