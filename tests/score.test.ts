import { describe, expect, it } from 'vitest'
import { checkSteps, type Answer } from '../src/shared/lesson.ts'
import { score } from '../src/shared/score.ts'

const mark = (answer: object, response: unknown) => {
  const checked = checkSteps([{ kind: 'try', say: 'x', question: { ask: '___?', because: 'b', answer } }])
  expect(checked.problems).toEqual([])
  return score({ answer: checked.steps[0]!.question!.answer as Answer }, response).result
}
const number = (value: string, response: string, more = {}) => mark({ type: 'number', value, ...more }, response)
const blank = (accept: string, response: string) => mark({ type: 'blank', accept: [accept] }, response)

describe('numbers', () => {
  it.each([['0.125', '0,125'], ['1000', '1 000'], ['1200', '1,200'], ['3.5', '3 1/2'], ['0.75', '3/4'], ['25', '25%'], ['0.25', '25%'], ['2000', '2e3'], ['-4', '−4'], ['25000', '۲۵۰۰۰'], ['1/3', '0.33'], ['5', 'x = 5']])('%s: accepts %s', (v, r) => expect(number(v, r)).toBe('right'))
  it.each([['1969', '1955'], ['3628800', '3600000'], ['5', '-5'], ['1.5', '15']])('%s: rejects %s', (v, r) => expect(number(v, r)).toBe('wrong'))
  it('reads units and does not mark nonsense as wrong', () => {
    expect(number('12', '12 ms', { unit: 'ms' })).toBe('right')
    expect(number('12', 'twelve')).toBe('ungraded')
    expect(number('12', '')).toBe('ungraded')
    expect(number('12', '1 2')).toBe('ungraded')
  })
  it('names the mistake behind a known wrong result', () => expect(score({ answer: { type: 'number', value: '20', traps: [{ value: '80', mistake: 'doubled', say: 's' }] } }, '80')).toMatchObject({ result: 'wrong', mistake: 'doubled' }))
})
describe('words', () => {
  it.each([['osmosis', 'Osmosis.'], ['Café', 'cafe'], ['the cell', 'cell'], ['accommodate', 'accomodate'], ['receive', 'recieve'], ['ي', 'ی']])('%s: accepts %s', (a, r) => expect(blank(a, r)).toBe('right'))
  it.each([['methanol', 'ethanol'], ['abduction', 'adduction'], ['symmetric', 'asymmetric'], ['nitrate', 'nitrite'], ['が', 'か'], ['мой', 'мои'], ['cat', 'bat']])('%s: rejects %s', (a, r) => expect(blank(a, r)).toBe('wrong'))
})
describe('other types', () => {
  it('order: accepts every order the rules allow', () => {
    const a = { type: 'order', items: ['a', 'b', 'c'], before: [[0, 2], [1, 2]] }
    expect(mark(a, [1, 0, 2])).toBe('right')
    expect(mark(a, [2, 0, 1])).toBe('wrong')
    expect(mark({ type: 'order', items: ['a', 'b', 'c'] }, [1, 0, 2])).toBe('wrong')
    expect(mark(a, [0, 0, 2])).toBe('ungraded')
  })
  it('many, sort, spot and choice', () => {
    const many = { type: 'many', options: [{ text: 'a', right: true }, { text: 'b', right: true }, { text: 'c' }] }
    expect([[0, 1], [0], [0, 1, 2], [2]].map((r) => mark(many, r))).toEqual(['right', 'partly', 'partly', 'wrong'])
    const sort = { type: 'sort', groups: ['x', 'y'], items: [{ text: '1', group: 0 }, { text: '2', group: 1 }, { text: '3', group: 1 }] }
    expect([[0, 1, 1], [0, 0, 1], [1, 0, 0]].map((r) => mark(sort, r))).toEqual(['right', 'partly', 'wrong'])
    expect(mark({ type: 'spot', lines: ['a', 'b', 'c'], wrong: 1, fix: 'z' }, 1)).toBe('right')
    expect(mark({ type: 'choice', options: [{ text: 'a', right: true }, { text: 'b' }] }, 7)).toBe('ungraded')
  })
})
it('refuses lesson data that would mislead', () => {
  const bad = (o: object) => checkSteps([{ kind: 'explain', say: 'x', ...o }]).problems.length
  expect(bad({ visual: { type: 'plot', x: { name: 'x', label: 'x', min: 0, max: 1 }, y: { label: 'y' }, curves: [{ expr: 'e*x', label: 'l' }], controls: [{ name: 'e', label: 'e', min: 0, max: 2, start: 1 }] } })).toBeGreaterThan(0)
  expect(bad({ question: { ask: 'q', because: 'b', answer: { type: 'order', items: ['a', 'b', 'c'], before: [] } } })).toBeGreaterThan(0)
})
