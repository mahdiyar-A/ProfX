import { expect, it } from 'vitest'
import { tidy } from '../src/screen/text.tsx'

it.each([
  ['min(1, N*2/(RTT+2))', '\\min(1, N \\cdot 2/(RTT+2))'],
  ['y = sqrt(x+1) * sin(x)', 'y = \\sqrt{x+1} \\cdot \\sin(x)'],
  ['\\min(a, b) + \\text{max speed}', '\\min(a, b) + \\text{max speed}'],
  ['A^* + admin', 'A^* + admin'],
])('typesets %s the way it is read', (typed, tex) => expect(tidy(typed, true)).toBe(tex))

it('leaves real LaTeX from the text alone', () => expect(tidy('f*g')).toBe('f*g'))
