export type Formula = { names: string[]; at(values: Record<string, number>): number }

type Token = { kind: 'number' | 'name' | 'operator' | 'eof'; value: string; position: number }
type Expr =
  | { kind: 'number'; value: number }
  | { kind: 'name'; value: string; position: number }
  | { kind: 'unary'; op: string; value: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'call'; name: string; args: Expr[]; position: number }

const blockedNames = new Set(['__proto__', 'constructor', 'prototype'])
const constants: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 }
const functionNames = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp', 'ln', 'log', 'log2',
  'sqrt', 'cbrt', 'abs', 'sign', 'floor', 'ceil', 'round', 'min', 'max', 'mod', 'clamp', 'factorial',
  'choose', 'normalpdf', 'normalcdf', 'binompdf', 'poissonpdf', 'if'
])

function fail(message: string, position: number): never {
  throw new Error(`${message} at position ${position + 1}`)
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const char = source[i] ?? ''
    if (/\s/.test(char)) {
      i += 1
      continue
    }
    const start = i
    if (/[0-9.]/.test(char)) {
      let sawDigit = false
      while (i < source.length && /[0-9]/.test(source[i] ?? '')) {
        sawDigit = true
        i += 1
      }
      if (source[i] === '.') {
        i += 1
        while (i < source.length && /[0-9]/.test(source[i] ?? '')) {
          sawDigit = true
          i += 1
        }
      }
      if (!sawDigit) fail('Expected a number', start)
      if (source[i] === 'e' || source[i] === 'E') {
        let exponentEnd = i + 1
        if (source[exponentEnd] === '+' || source[exponentEnd] === '-') exponentEnd += 1
        const digitsStart = exponentEnd
        while (exponentEnd < source.length && /[0-9]/.test(source[exponentEnd] ?? '')) exponentEnd += 1
        if (exponentEnd > digitsStart) i = exponentEnd
      }
      tokens.push({ kind: 'number', value: source.slice(start, i), position: start })
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      i += 1
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i] ?? '')) i += 1
      const value = source.slice(start, i)
      tokens.push({
        kind: value === 'and' || value === 'or' || value === 'not' ? 'operator' : 'name',
        value,
        position: start
      })
      continue
    }
    const pair = source.slice(i, i + 2)
    if (['<=', '>=', '==', '!='].includes(pair)) {
      tokens.push({ kind: 'operator', value: pair, position: i })
      i += 2
      continue
    }
    if (pair === '&&' || pair === '||') {
      tokens.push({ kind: 'operator', value: pair === '&&' ? 'and' : 'or', position: i })
      i += 2
      continue
    }
    if (char === '!') {
      tokens.push({ kind: 'operator', value: 'not', position: i })
      i += 1
      continue
    }
    if ('+-*/%^()<> ,'.includes(char)) {
      tokens.push({ kind: 'operator', value: char, position: i })
      i += 1
      continue
    }
    fail(`Unexpected character "${char}"`, i)
  }
  tokens.push({ kind: 'eof', value: '', position: source.length })
  return tokens
}

class Parser {
  private index = 0
  private nesting = 0

  constructor(private readonly tokens: Token[]) {}

  parse(): Expr {
    const result = this.parseOr()
    const token = this.peek()
    if (token.kind !== 'eof') fail(`Unexpected token "${token.value}"`, token.position)
    return result
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { kind: 'eof', value: '', position: 0 }
  }

  private take(): Token {
    const token = this.peek()
    this.index += 1
    return token
  }

  private accept(value: string): Token | undefined {
    if (this.peek().value !== value) return undefined
    return this.take()
  }

  private expect(value: string): Token {
    const token = this.peek()
    if (token.value !== value) fail(`Expected "${value}"`, token.position)
    return this.take()
  }

  private parseOr(): Expr {
    let left = this.parseAnd()
    while (this.accept('or')) left = { kind: 'binary', op: 'or', left, right: this.parseAnd() }
    return left
  }

  private parseAnd(): Expr {
    let left = this.parseComparison()
    while (this.accept('and')) left = { kind: 'binary', op: 'and', left, right: this.parseComparison() }
    return left
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive()
    while (['<', '<=', '>', '>=', '==', '!='].includes(this.peek().value)) {
      const op = this.take().value
      left = { kind: 'binary', op, left, right: this.parseAdditive() }
    }
    return left
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative()
    while (this.peek().value === '+' || this.peek().value === '-') {
      const op = this.take().value
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() }
    }
    return left
  }

  private startsFactor(token: Token): boolean {
    return token.kind === 'number' || token.kind === 'name' || token.value === '('
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary()
    while (true) {
      const token = this.peek()
      if (token.value === '*' || token.value === '/' || token.value === '%') {
        const op = this.take().value
        left = { kind: 'binary', op, left, right: this.parseUnary() }
      } else if (this.startsFactor(token)) {
        left = { kind: 'binary', op: '*', left, right: this.parseUnary() }
      } else {
        return left
      }
    }
  }

  private parseUnary(): Expr {
    const token = this.peek()
    if (token.value === '+' || token.value === '-' || token.value === 'not') {
      this.take()
      return { kind: 'unary', op: token.value, value: this.parseUnary() }
    }
    return this.parsePower()
  }

  private parsePower(): Expr {
    const left = this.parsePrimary()
    if (this.accept('^')) return { kind: 'binary', op: '^', left, right: this.parseUnary() }
    return left
  }

  private parsePrimary(): Expr {
    const token = this.peek()
    if (token.kind === 'number') {
      this.take()
      const value = Number(token.value)
      if (Number.isNaN(value)) fail('Invalid number', token.position)
      return { kind: 'number', value }
    }
    if (token.value === '(') {
      this.take()
      this.nesting += 1
      if (this.nesting > 50) fail('Nesting limit is 50', token.position)
      const value = this.parseOr()
      this.expect(')')
      this.nesting -= 1
      return value
    }
    if (token.kind === 'name') {
      this.take()
      if (blockedNames.has(token.value)) fail(`Unsafe name "${token.value}"`, token.position)
      if (this.peek().value === '(') {
        if (!functionNames.has(token.value)) fail(`Unknown function "${token.value}"`, token.position)
        this.take()
        this.nesting += 1
        if (this.nesting > 50) fail('Nesting limit is 50', token.position)
        const args: Expr[] = []
        if (this.peek().value !== ')') {
          args.push(this.parseOr())
          while (this.accept(',')) args.push(this.parseOr())
        }
        this.expect(')')
        this.nesting -= 1
        validateArgumentCount(token.value, args.length, token.position)
        return { kind: 'call', name: token.value, args, position: token.position }
      }
      if (Object.hasOwn(constants, token.value)) {
        return { kind: 'number', value: constants[token.value] ?? Number.NaN }
      }
      return { kind: 'name', value: token.value, position: token.position }
    }
    fail(token.kind === 'eof' ? 'Expected a value' : `Unexpected token "${token.value}"`, token.position)
  }
}

function validateArgumentCount(name: string, count: number, position: number): void {
  let valid = false
  if (name === 'if') valid = count === 3
  else if (['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'ln', 'log2', 'sqrt',
    'cbrt', 'abs', 'sign', 'floor', 'ceil', 'round', 'factorial'].includes(name)) valid = count === 1
  else if (['atan2', 'mod', 'choose', 'poissonpdf'].includes(name)) valid = count === 2
  else if (name === 'log') valid = count === 1 || count === 2
  else if (name === 'clamp' || name === 'binompdf') valid = count === 3
  else if (name === 'normalpdf' || name === 'normalcdf') valid = count >= 1 && count <= 3
  else if (name === 'min' || name === 'max') valid = count >= 1
  if (!valid) fail(`Wrong number of arguments for "${name}"`, position)
}

function truth(value: number): boolean {
  return value !== 0 && !Number.isNaN(value)
}

function factorial(value: number): number {
  if (!Number.isInteger(value) || value < 0) return Number.NaN
  if (value > 170) return Number.POSITIVE_INFINITY
  let result = 1
  for (let i = 2; i <= value; i += 1) result *= i
  return result
}

function choose(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return Number.NaN
  const count = Math.min(k, n - k)
  if (count === 0) return 1
  if (count > 500) return Math.exp(logFactorial(n) - logFactorial(k) - logFactorial(n - k))
  let result = 1
  for (let i = 1; i <= count; i += 1) {
    result *= (n - count + i) / i
    if (!Number.isFinite(result)) return Number.POSITIVE_INFINITY
  }
  return result
}

function erf(value: number): number {
  const sign = value < 0 ? -1 : 1
  const x = Math.abs(value)
  const t = 1 / (1 + 0.3275911 * x)
  const polynomial = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t -
    0.284496736) * t + 0.254829592) * t)
  return sign * (1 - polynomial * Math.exp(-x * x))
}

function normalPdf(x: number, mean: number, deviation: number): number {
  return Math.exp(-0.5 * ((x - mean) / deviation) ** 2) / (Math.sqrt(2 * Math.PI) * deviation)
}

function normalCdf(x: number, mean: number, deviation: number): number {
  return 0.5 * (1 + erf((x - mean) / (deviation * Math.sqrt(2))))
}

function logFactorial(value: number): number {
  if (value < 2) return 0
  if (value < 200) {
    let result = 0
    for (let i = 2; i <= value; i += 1) result += Math.log(i)
    return result
  }
  return (value + 0.5) * Math.log(value) - value + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * value)
}

function callFunction(name: string, values: number[]): number {
  const x = values[0] ?? Number.NaN
  const y = values[1] ?? Number.NaN
  const z = values[2] ?? Number.NaN
  switch (name) {
    case 'sin': return Math.sin(x)
    case 'cos': return Math.cos(x)
    case 'tan': return Math.tan(x)
    case 'asin': return Math.asin(x)
    case 'acos': return Math.acos(x)
    case 'atan': return Math.atan(x)
    case 'atan2': return Math.atan2(x, y)
    case 'sinh': return Math.sinh(x)
    case 'cosh': return Math.cosh(x)
    case 'tanh': return Math.tanh(x)
    case 'exp': return Math.exp(x)
    case 'ln': return Math.log(x)
    case 'log': return values.length === 1 ? Math.log10(x) : Math.log(x) / Math.log(y)
    case 'log2': return Math.log2(x)
    case 'sqrt': return Math.sqrt(x)
    case 'cbrt': return Math.cbrt(x)
    case 'abs': return Math.abs(x)
    case 'sign': return Math.sign(x)
    case 'floor': return Math.floor(x)
    case 'ceil': return Math.ceil(x)
    case 'round': return Math.round(x)
    case 'min': return Math.min(...values)
    case 'max': return Math.max(...values)
    case 'mod': return ((x % y) + y) % y
    case 'clamp': return Math.min(Math.max(x, y), z)
    case 'factorial': return factorial(x)
    case 'choose': return choose(x, y)
    case 'normalpdf': return normalPdf(x, values[1] ?? 0, values[2] ?? 1)
    case 'normalcdf': return normalCdf(x, values[1] ?? 0, values[2] ?? 1)
    case 'binompdf': return choose(y, x) * (z ** x) * ((1 - z) ** (y - x))
    case 'poissonpdf':
      if (!Number.isInteger(x) || x < 0 || y < 0 || !Number.isFinite(y)) return Number.NaN
      if (y === 0) return x === 0 ? 1 : 0
      return Math.exp(x * Math.log(y) - y - logFactorial(x))
    default: return Number.NaN
  }
}

function variablesIn(expr: Expr, names: string[], seen: Set<string>): void {
  if (expr.kind === 'name') {
    if (!seen.has(expr.value)) {
      seen.add(expr.value)
      names.push(expr.value)
    }
  } else if (expr.kind === 'unary') {
    variablesIn(expr.value, names, seen)
  } else if (expr.kind === 'binary') {
    variablesIn(expr.left, names, seen)
    variablesIn(expr.right, names, seen)
  } else if (expr.kind === 'call') {
    for (const arg of expr.args) variablesIn(arg, names, seen)
  }
}

function evaluate(expr: Expr, values: Record<string, number>): number {
  if (expr.kind === 'number') return expr.value
  if (expr.kind === 'name') {
    if (!Object.hasOwn(values, expr.value) || typeof values[expr.value] !== 'number') {
      throw new Error(`Missing numeric value for "${expr.value}" at position ${expr.position + 1}`)
    }
    return values[expr.value] as number
  }
  if (expr.kind === 'unary') {
    const value = evaluate(expr.value, values)
    if (expr.op === '-') return -value
    if (expr.op === '+') return value
    return truth(value) ? 0 : 1
  }
  if (expr.kind === 'binary') {
    const left = evaluate(expr.left, values)
    if (expr.op === 'and') return truth(left) ? (truth(evaluate(expr.right, values)) ? 1 : 0) : 0
    if (expr.op === 'or') return truth(left) ? 1 : (truth(evaluate(expr.right, values)) ? 1 : 0)
    const right = evaluate(expr.right, values)
    switch (expr.op) {
      case '+': return left + right
      case '-': return left - right
      case '*': return left * right
      case '/': return left / right
      case '%': return left % right
      case '^': return left ** right
      case '<': return left < right ? 1 : 0
      case '<=': return left <= right ? 1 : 0
      case '>': return left > right ? 1 : 0
      case '>=': return left >= right ? 1 : 0
      case '==': return left === right ? 1 : 0
      case '!=': return left !== right ? 1 : 0
      default: return Number.NaN
    }
  }
  if (expr.name === 'if') {
    return truth(evaluate(expr.args[0] as Expr, values))
      ? evaluate(expr.args[1] as Expr, values)
      : evaluate(expr.args[2] as Expr, values)
  }
  return callFunction(expr.name, expr.args.map((arg) => evaluate(arg, values)))
}

export function formula(source: string): Formula {
  if (typeof source !== 'string') throw new Error('Formula must be text at position 1')
  if (source.length > 500) throw new Error('Formula exceeds 500 characters at position 501')
  const tokens = tokenize(source)
  let depth = 0
  for (const token of tokens) {
    if (token.value === '(') {
      depth += 1
      if (depth > 50) fail('Nesting limit is 50', token.position)
    } else if (token.value === ')') {
      depth -= 1
    }
  }
  const ast = new Parser(tokens).parse()
  const names: string[] = []
  variablesIn(ast, names, new Set())
  return { names, at: (values) => evaluate(ast, values) }
}
