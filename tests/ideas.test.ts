import { describe, expect, it } from 'vitest'
import { checkQuote, IdeaInput, keyOf, mergeIdeas } from '../src/server/ideas.ts'
import type { ReadFile } from '../src/shared/material.ts'

const file = (name: string, ...pages: string[]): ReadFile => ({ name, kind: 'pdf', warnings: [], pages: pages.map((text, i) => ({ n: i + 1, text, lines: [] })) })
const files = [
  file('Lecture 3.pdf', 'The congestion window is cut in half\nafter a packet is lost. It grows by 1 each round.', 'IP does not guarantee deliv-\nery of packets across the network layer.'),
  file('Midterm 2025.pdf', 'Closed book. Question 1: explain the congestion window.'),
]
const quote = (text: string, page = 1, name = 'Lecture 3.pdf') => checkQuote({ file: name, page, text }, files)
const input = (i: object) => IdeaInput.parse({ gist: 'g', ...i })

describe('quotes', () => {
  it('finds exact words over line breaks and hyphens', () => {
    expect(quote('cut in half after a packet is lost')).toMatchObject({ ok: true, source: { page: 1, match: 'exact' } })
    expect(quote('does not guarantee delivery of packets', 2)).toMatchObject({ ok: true })
  })
  it('gives back the words on the page when the copy was slightly off', () => {
    const found = quote('The congestion window is cut in half after one packet is lost')
    expect(found).toMatchObject({ ok: true, source: { match: 'close' } })
    expect(found.ok && found.source.text).toContain('after a packet')
  })
  it('corrects a wrong page number', () => expect(quote('guarantee delivery of packets across', 1)).toMatchObject({ ok: true, source: { page: 2 } }))
  it('rejects invented words, changed numbers and a dropped "not"', () => {
    expect(quote('TCP was invented by Vint Cerf in 1974 at Stanford')).toMatchObject({ ok: false })
    expect(quote('It grows by 9 each round')).toMatchObject({ ok: false })
    expect(quote('IP does guarantee delivery of packets across the network layer', 2)).toMatchObject({ ok: false })
  })
  const on = (page: string, text: string) => checkQuote({ file: 'p', page: 1, text }, [file('p', page)]).ok
  it.each([
    ['The dose is 1.5 mg each day', 'dose is 15 mg'], ['The result is -5 volts', 'result is 5 volts'], ['here a ≠ b holds', 'a = b holds'], ['when x ≤ 5 we stop', 'x ≥ 5 we stop'],
    ['Wash the sample before you heat the tube slowly', 'Wash the sample after you heat the tube slowly'], ['این روش برای داده های بزرگ مناسب نیست و کند است', 'این روش برای داده های بزرگ مناسب و کند است'],
    ['جمعیت این شهر در آن سال ۲۵۰۰۰ نفر بوده است', 'جمعیت این شهر در آن سال ۹۵۰۰۰ نفر بوده است'],
  ])('refuses a changed meaning: %s', (page, text) => expect(on(page, text)).toBe(false))
  it.each([['prices in-\ncrease every year', 'prices increase every year'], ['the cell’s wall is thin', "the cell's wall is thin"], ['این يک متن است', 'این یک متن است'], ['efﬁcient markets', 'efficient markets'], ['光合作用在叶绿体中进行', '光合作用在叶绿体']])('accepts the same words: %s', (page, text) => expect(on(page, text)).toBe(true))
  it('explains a wrong file or page', () => {
    expect(quote('x y z', 1, 'nope.pdf')).toMatchObject({ ok: false, why: expect.stringContaining('Lecture 3.pdf') })
    expect(quote('x y z', 9)).toMatchObject({ ok: false, why: expect.stringContaining('no page 9') })
  })
  it('marks text that came through the chat as relayed', () => expect(checkQuote({ file: 'Lecture 3.pdf', page: 1, text: 'cut in half' }, files, new Set(['Lecture 3.pdf']))).toMatchObject({ source: { match: 'relayed' } }))
})

describe('the course map', () => {
  it('knows the same idea under another name', () => {
    expect(keyOf('The Congestion Windows')).toBe(keyOf('congestion window'))
    const first = mergeIdeas([], [input({ name: 'Congestion window', also: ['cwnd'] })], files)
    const second = mergeIdeas(first.ideas, [input({ name: 'cwnd', gist: 'better', mistakes: [{ wrong: 'a', fix: 'b' }] })], files)
    expect(second.ideas).toHaveLength(1)
    expect(second.ideas[0]).toMatchObject({ name: 'Congestion window', gist: 'better' })
  })
  it('keeps names apart that only look alike', () => {
    expect(keyOf('Vitamin A')).not.toBe(keyOf('Vitamin'))
    expect(keyOf('がん')).not.toBe(keyOf('かん'))
    expect(mergeIdeas([], [input({ name: 'Énergie' })], [file('f', 'une énergie', 'énergie', 'énergie')]).ideas[0]!.importance.score).toBe(1)
  })
  it('links ideas by name in any order, refuses loops and says what is missing', () => {
    const { ideas, notes } = mergeIdeas([], [input({ name: 'TCP', needs: ['IP', 'Magic'] }), input({ name: 'IP', needs: ['TCP'] })], files)
    expect(ideas.find((i) => i.id === 'tcp')!.needs).toEqual(['ip'])
    expect(ideas.find((i) => i.id === 'ip')!.needs).toEqual([])
    expect(notes.join(' ')).toMatch(/Magic[\s\S]*already depends/)
  })
  it('ranks by evidence and keeps the reasons', () => {
    const { ideas } = mergeIdeas([], [input({ name: 'Footnotes' }), input({ name: 'Congestion window' }), input({ name: 'TCP', needs: ['Congestion window'] })], files)
    expect(ideas[0]!.name).toBe('Congestion window')
    expect(ideas[0]!.importance.reasons.join(' ')).toMatch(/past exam[\s\S]*builds? on it/)
    expect(ideas.at(-1)!.importance.reasons).toEqual([])
  })
  it('drops a false quote but keeps the idea', () => {
    const { ideas, notes } = mergeIdeas([], [input({ name: 'X', quotes: [{ file: 'Lecture 3.pdf', page: 1, text: 'the moon is made of cheese' }] })], files)
    expect(ideas[0]!.quotes).toEqual([])
    expect(notes[0]).toContain('quote removed')
  })
})
