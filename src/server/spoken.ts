/** Formulas in words, for listening. English only: each further language adds about 250 KB of rules. */

type Engine = { setupEngine(o: object): Promise<unknown>; engineReady(): Promise<unknown>; toSpeech(mathml: string): string }
let engine: Promise<Engine> | undefined

/** The rules are large, so they load with the first formula and not with the server. */
function load(): Promise<Engine> {
  return engine ??= (async () => {
    const files: Record<string, () => Promise<{ default: unknown }>> = { base: () => import('speech-rule-engine/lib/mathmaps/base.json'), en: () => import('speech-rule-engine/lib/mathmaps/en.json') }
    const custom = async (name: string) => JSON.stringify((await files[name]?.())?.default ?? {})
    Object.assign(globalThis, {
      SREfeature: { custom },
      // The engine asks for these by name while it runs, which a single bundled file cannot answer. The build's `require` looks here first.
      // @ts-expect-error It ships without types.
      bundled: { '@xmldom/xmldom': await import('@xmldom/xmldom'), 'wicked-good-xpath': await import('wicked-good-xpath'), commander: {} },
    })
    // @ts-expect-error It ships without types.
    const found = await import('speech-rule-engine')
    const sre: Engine = found.default ?? found
    await sre.setupEngine({ locale: 'en', domain: 'clearspeak', modality: 'speech', custom })
    await sre.engineReady()
    return sre
  })()
}

/** 2H₂ + O₂ → 2H₂O: element signs with counts and charges, and nothing else. The engine would read it as a product. */
function chemical(mathml: string): string | undefined {
  // A power, as in A², makes it algebra.
  if (!/<msu[bp]/.test(mathml) || /<\/mn>(<\/mrow>)?<\/msu(bsu)?p>/.test(mathml)) return undefined
  const words = mathml.replace(/<[^>]*>/g, ' ').replace(/[\u2061-\u2064\s]+/g, ' ').trim()
  return /^(?:[A-Z]( ?[a-z])?|\d+|[()+−→⇌-]| )+$/.test(words) && /[A-Za-z)] (\d|[+−])/.test(words) ? words.replace(/[()]/g, '').replace(/[→⇌]/g, 'gives').replaceAll('+', 'plus').replace(/[−-]/g, 'minus').replace(/ +/g, ' ') : undefined
}

/** What the engine says oddly when nobody sees the formula. */
const BETTER: [RegExp, string][] = [
  [/\blim over (.+?) right arrow/g, 'the limit as $1 approaches'], [/ raised to the composed with power/g, ' degrees'],
  [/\bP of open paren (.+?) divides/g, 'P of open paren $1 given'], [/ overline\b/g, ' bar'], [/\bcap /g, ''],
]

/** Takes MathML, gives words. Nothing for a formula it cannot read, so the others are still said. */
export async function spoken(formulas: string[]): Promise<string[]> {
  const sre = await load()
  const say = (m: string) => chemical(m) ?? BETTER.reduce((words, [odd, good]) => words.replace(odd, good), sre.toSpeech(m.replaceAll(' mathvariant="normal"', '')
    .replace(/<mover[^>]*>(<mi[^>]*>)([^<]+<\/mi>)<mo[^>]*>[→\u20d7]<\/mo><\/mover>/g, '$1vector $2')))
  return formulas.map((m) => { try { return say(m) } catch { return '' } })
}
