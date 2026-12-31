/** One way to compare words everywhere: in names, answers and quotes. */

/** Drops accents that people leave out when typing. Keeps marks that make a different letter, as in Japanese or Cyrillic. */
export function plain(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\p{Script=Latin}\p{Script=Greek}]+/gu, (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .replace(/[\u064b-\u0652\u0670\u0640\u200c\u200d\u00ad]/g, '')
    .replace(/[\u064a\u0649]/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/\p{Nd}/gu, digit)
    .replace(/[\u2018\u2019\u02bc\u2032]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .toLowerCase()
}

const RAISED = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207b'
/** 10\u00b2 is 10^2, not 102. */
export function powers(s: string): string {
  return s.replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079\u207b]+/g, (run) => `^${[...run].map((c) => '0123456789-'[RAISED.indexOf(c)]).join('')}`)
}

/** Persian, Arabic and other digits as 0 to 9. Each script has its ten digits in a row. */
function digit(d: string): string {
  const at = d.codePointAt(0)!
  if (at < 128) return d
  let zero = at
  while (at - zero < 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--
  return String(at - zero)
}
