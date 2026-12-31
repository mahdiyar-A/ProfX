/** Teacher's text: **bold**, `code` and $math$. Everything else stays plain, so nothing in a lesson can become markup. */
import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react'
import temml from 'temml'

/** Money such as "$5 to $10" is not math: a formula never ends after a space or right before a digit. */
const PARTS = /(\$\$[^$]+\$\$|\$(?=\S)[^$\n]*?[^\s$\\]\$(?!\d)|\*\*[^*\n]+\*\*|`[^`\n]+`)/

const FUNCTIONS = 'min|max|log|ln|exp|sin|cos|tan|lim|gcd'
/** Teachers often write a formula the way they would type it: min(1, N*2). Names stand upright and * is a multiplication dot. */
export function tidy(tex: string, typed = false): string {
  const names = tex.replace(new RegExp(`\\\\(?:text|math|operatorname)\\w*\\*?\\s*\\{[^}]*\\}|\\\\[a-zA-Z]+|(?<![a-zA-Z])(${FUNCTIONS})(?![a-zA-Z])`, 'g'), (all, name?: string) => (name ? `\\${name}` : all))
  return typed ? names.replace(/(?<![\\a-zA-Z])sqrt\(([^()]*)\)/g, '\\sqrt{$1}').replace(/(?<=[\p{L}\p{N})}\]])\s*\*\s*(?=[\p{L}\p{N}(\\])/gu, ' \\cdot ') : names
}

export function Formula({ tex: written, block = false, typed = false }: { tex: string; block?: boolean; /** From a field that also takes plain typed formulas. */ typed?: boolean }) {
  const tex = tidy(written, typed)
  const html = useMemo(() => {
    try {
      return temml.renderToString(tex, { displayMode: block, throwOnError: true, trust: false, maxExpand: 200, maxSize: [20, 20] })
    } catch {
      return undefined
    }
  }, [tex, block])
  return html ? <span className={block ? 'formula' : undefined} dangerouslySetInnerHTML={{ __html: html }} /> : <code>{tex}</code>
}

/** Teachers also write 10^8 and (1+r)^t outside of math. */
const raised = (s: string): ReactNode[] => s.split(/(?<=[\p{L}\p{N})])\^(\([^()\s]{1,12}\)|[-−]?\d+|[a-z](?![\p{L}\p{N}]))/u).map((p, i) => (i % 2 ? <sup key={i}>{p.replace(/^\((.*)\)$/, '$1')}</sup> : p))

export function rich(text: string): ReactNode[] {
  return text.split(PARTS).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{raised(part)}</Fragment>
    if (part.startsWith('$$')) return <Formula key={i} tex={part.slice(2, -2)} block />
    if (part.startsWith('$')) return <Formula key={i} tex={part.slice(1, -1)} />
    if (part.startsWith('**')) return <strong key={i}>{rich(part.slice(2, -2))}</strong>
    return <code key={i}>{part.slice(1, -1)}</code>
  })
}

/** The language of the lesson, so a screen reader uses the right voice. The buttons stay English. */
export const Language = createContext<string | undefined>(undefined)

/** Right-to-left languages set their own direction. */
export function Text({ children, className, as: Tag = 'p' }: { children: string; className?: string; as?: 'p' | 'span' | 'h1' | 'h2' | 'li' }) {
  return <Tag dir="auto" lang={useContext(Language)} className={className}>{rich(children)}</Tag>
}

/** Names a place on an axis the way people say it: "At 17.5 minutes", "At 3 m/s", "Where price is 5". */
export function place(axis: string, value: number): string {
  const label = axis.trim()
  const unit = /\(([^()]+)\)$|,\s*([^,]+)$/.exec(label)
  const word = /^(milli|micro|nano)?(seconds|minutes|hours|days|weeks|months|years|met(er|re)s|kilomet(er|re)s|centimet(er|re)s|grams|kilograms|lit(er|re)s|degrees|volts|percent)$/i.test(label) ? label.toLowerCase() : unit?.[1] ?? unit?.[2]
  // A lone letter other than a common unit is a symbol, as in "Price (P)".
  if (word && !/^[^\W\d_mshgKVAWNJL]$/u.test(word)) return `At ${number(value, word)}`
  return `Where ${label.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase())} is ${number(value)}`
}

export function number(value: number, unit?: string): string {
  if (!Number.isFinite(value)) return 'not defined'
  const size = Math.abs(value)
  const text = size !== 0 && (size >= 1e7 || size < 1e-3)
    ? value.toExponential(2).replace(/e\+?(-?)(\d+)/, ' × 10^$1$2').replace(/\^(-?\d+)/, (_, n: string) => [...n].map((d) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(d)]).join(''))
    : value.toLocaleString('en', { maximumFractionDigits: size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 ? 2 : 3 })
  const sign = text.replace(/^-/, '−')
  if (!unit) return sign
  return /^[$€£¥]$/.test(unit) ? sign.replace(/^(−?)/, `$1${unit}`) : `${sign}${/^[%°]/.test(unit) ? '' : ' '}${unit}`
}
