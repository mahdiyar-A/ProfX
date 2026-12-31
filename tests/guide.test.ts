import { expect, it } from 'vitest'
import { ANSWERS, format, QUESTION, VISUALS } from '../src/server/guide.ts'
import { checkSteps, Visual, type Answer } from '../src/shared/lesson.ts'

it.each(Object.entries(VISUALS))('the %s example we give the model is valid', (type, { example }) => {
  expect(checkSteps([{ kind: 'explain', say: 'x', visual: example }]).problems).toEqual([])
  expect(Visual.parse(example).type).toBe(type)
})
it.each(Object.entries(ANSWERS))('the %s example is valid', (type, { example }) => {
  expect(checkSteps([{ kind: 'try', say: 'x', question: { ...QUESTION, ask: 'Fill in ___', answer: example } }]).problems).toEqual([])
  expect((example as Answer).type).toBe(type)
})
it('stays small', () => expect(format(['plot', 'steps'], ['number', 'choice', 'explain']).length).toBeLessThan(6000))
it('explains problems by place and keeps the good steps', () => {
  const { steps, problems } = checkSteps([
    { kind: 'explain', say: 'fine' },
    { kind: 'explain', say: 'x', visual: { ...VISUALS.plot.example, curves: [{ expr: 'a*x', label: 'l' }] } },
    { kind: 'try', say: 'no question' },
    { kind: 'dance', say: 'x' },
  ])
  expect(steps).toHaveLength(1)
  expect(problems.map((p) => p.at)).toEqual(['step 2 (explain).visual.curves.0.expr', 'step 3 (try)', 'step 4 (dance).kind'])
  expect(problems[0]!.problem).toContain('Use only: t, r')
})
