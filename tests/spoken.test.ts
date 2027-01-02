import temml from 'temml'
import { expect, it } from 'vitest'
import { spoken } from '../src/server/spoken.ts'

it.each([
  ['\\frac{1}{2}', 'one half'],
  ['\\frac{a+b}{c}', 'the fraction with numerator a plus b and denominator c'],
  ['x^2', 'x squared'],
  ['A = P(1 + r)^t', 'A equals P times open paren 1 plus r close paren to the t-th power'],
  ['\\sqrt{x+1}', 'the square root of x plus 1'],
  ['\\int_0^1 x^2\\,dx', 'the integral from 0 to 1 of x squared d x'],
  ['\\lim_{x\\to 0} x', 'the limit as x approaches 0 of x'],
  ['90^\\circ', '90 degrees'],
  ['\\bar{x}', 'x bar'],
  ['\\vec{F} = m\\vec{a}', 'vector F equals m vector a'],
  ['P(A \\mid B)', 'P of open paren A given B close paren'],
  ['\\mathrm{C_6H_{12}O_6}', 'C 6 H 12 O 6'],
  ['2\\mathrm{H_2} + \\mathrm{O_2} \\rightarrow 2\\mathrm{H_2O}', '2 H 2 plus O 2 gives 2 H 2 O'],
  ['\\mathrm{Na^+}', 'N a plus'],
  // Letters with numbers below them are not always chemistry.
  ['P_1 V_1 = P_2 V_2', 'P sub 1 V sub 1 equals P sub 2 V sub 2'],
  ['A^2 + B_2', 'A squared plus B sub 2'],
])('says %s as "%s"', async (tex, words) => expect(await spoken([temml.renderToString(tex)])).toEqual([words]), 30_000)

it('one broken formula does not silence the others', async () => expect(await spoken(['<math><mi>x</mrow>', temml.renderToString('x^2')])).toEqual(['', 'x squared']))
