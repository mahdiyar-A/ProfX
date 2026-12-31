import { describe, expect, it } from 'vitest'
import { formula } from '../src/shared/math.ts'

describe('formula', () => {
  it('evaluates arithmetic, scientific notation, powers and unary minus', () => {
    expect(formula('1.5 + 2e-3 * 10').at({})).toBeCloseTo(1.52)
    expect(formula('-2^2').at({})).toBe(-4)
    expect(formula('2^3^2').at({})).toBe(512)
    expect(formula('2^-2').at({})).toBe(0.25)
    expect(formula('7 % 4').at({})).toBe(3)
  })

  it('supports implicit multiplication and keeps multi-letter names intact', () => {
    const value = formula('2x + 3(rate + 1) + (a)(b) + v0')
    expect(value.names).toEqual(['x', 'rate', 'a', 'b', 'v0'])
    expect(value.at({ x: 2, rate: 4, a: 2, b: 3, v0: 5 })).toBe(30)
  })

  it('handles comparisons and boolean operators as 1 or 0', () => {
    expect(formula('3 <= 3 and not (2 > 5)').at({})).toBe(1)
    expect(formula('1 == 2 or 4 != 5').at({})).toBe(1)
    expect(formula('2 < 1').at({})).toBe(0)
  })

  it('reads the symbols programmers use for and, or, not', () => {
    const at = (f: string) => formula(f).at({ a: 1, b: 0 })
    expect([at('a == 1 && b == 0'), at('a == 0 || b == 0'), at('!(a == 1)'), at('a != b')]).toEqual([1, 1, 0, 1])
  })

  it('evaluates only the selected if, and, or branches', () => {
    expect(formula('if(1, 8, missing)').at({})).toBe(8)
    expect(formula('0 and missing').at({})).toBe(0)
    expect(formula('1 or missing').at({})).toBe(1)
    expect(formula('if(test, left, right)').names).toEqual(['test', 'left', 'right'])
  })

  it('provides constants and mathematical functions', () => {
    expect(formula('pi + e + tau').at({})).toBeCloseTo(Math.PI + Math.E + 2 * Math.PI)
    expect(formula('sin(pi / 2) + cos(0) + tan(0)').at({})).toBeCloseTo(2)
    expect(formula('asin(1) + acos(1) + atan(0)').at({})).toBeCloseTo(Math.PI / 2)
    expect(formula('atan2(1, 1)').at({})).toBeCloseTo(Math.PI / 4)
    expect(formula('sinh(0) + cosh(0) + tanh(0)').at({})).toBe(1)
    expect(formula('exp(1) + ln(e)').at({})).toBeCloseTo(Math.E + 1)
    expect(formula('log(100) + log(1000, 10) + log2(8)').at({})).toBeCloseTo(8)
    expect(formula('sqrt(9) + cbrt(8) + abs(-2) + sign(-4)').at({})).toBe(6)
    expect(formula('floor(2.9) + ceil(2.1) + round(2.5)').at({})).toBe(8)
    expect(formula('min(4, 2, 3) + max(4, 2, 3)').at({})).toBe(6)
    expect(formula('mod(-5, 3) + clamp(9, 0, 5)').at({})).toBe(6)
    expect(formula('factorial(5) + choose(5, 2)').at({})).toBe(130)
  })

  it('evaluates distribution helpers', () => {
    expect(formula('normalpdf(0)').at({})).toBeCloseTo(1 / Math.sqrt(2 * Math.PI), 6)
    expect(formula('normalcdf(0)').at({})).toBeCloseTo(0.5, 6)
    expect(formula('normalcdf(2, 1, 1)').at({})).toBeCloseTo(0.8413447, 5)
    expect(formula('binompdf(2, 4, 0.5)').at({})).toBeCloseTo(0.375)
    expect(formula('poissonpdf(2, 3)').at({})).toBeCloseTo(0.2240418, 6)
  })

  it('returns normal JavaScript numeric edge results without throwing', () => {
    expect(formula('1 / 0').at({})).toBe(Number.POSITIVE_INFINITY)
    expect(formula('sqrt(-1)').at({})).toBeNaN()
    expect(formula('factorial(-1)').at({})).toBeNaN()
    expect(formula('poissonpdf(0, 0)').at({})).toBe(1)
  })

  it('reports missing variables and unsafe names', () => {
    expect(() => formula('amount + 2').at({})).toThrow(/Missing numeric value for "amount".*position/)
    expect(() => formula('__proto__ + 1')).toThrow(/Unsafe name.*position/)
    expect(() => formula('constructor(2)')).toThrow(/Unsafe name.*position/)
  })

  it('rejects malformed syntax, unknown functions, wrong arity and excessive input', () => {
    expect(() => formula('2 +')).toThrow(/Expected a value.*position/)
    expect(() => formula('1 = 2')).toThrow(/Unexpected character.*position/)
    expect(() => formula('mystery(1)')).toThrow(/Unknown function.*position/)
    expect(() => formula('sqrt(1, 2)')).toThrow(/Wrong number of arguments.*position/)
    expect(() => formula('('.repeat(25) + '1' + ')'.repeat(25))).not.toThrow()
    expect(() => formula('('.repeat(51) + '1' + ')'.repeat(51))).toThrow(/Nesting limit.*position/)
    expect(() => formula('1'.repeat(501))).toThrow(/500 characters.*position/)
  })
})
