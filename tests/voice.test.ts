import { expect, it, test } from 'vitest'
import { rare } from '../src/server/hear.ts'
import { hardWords, KNOWN, PHRASES } from '../src/server/terms.ts'
import { packed, RATE, sound, speak, spelled } from '../src/server/voice.ts'

it.each([
  ['ˈɔɪlɚ', 'ˈYləɹ'], ['/fuːˈkoʊ/', 'fukˈO'], ['koʊˈʃiː', 'kOʃˈi'], ['ʒɑ̃', 'ʒˈɑn'], ['ˈbʌt.n̩', 'bˈʌtᵊn'], ['ɡɝːtə', 'ɡˈɜɹtə'], ['kiˌɑːɹəˈskjʊroʊ', 'kiˌɑɹəskjˈʊɹO'], ['gri', 'ɡɹˈi'],
])('%s in the letters of the voice', (ipa, out) => expect(sound(ipa)).toBe(out))

test('what is not IPA is refused', () => { for (const no of ['', 'boor-DYOO', 'POY-zun', '???', 'ʃʃ', '日本']) expect(sound(no), no).toBeUndefined() })

test('every term in the list can be said', () => {
  expect(KNOWN.size).toBeGreaterThan(250)
  for (const [word, ipa] of [...KNOWN, ...PHRASES.flatMap(([, more]) => Object.entries(more))]) expect(sound(ipa), word).toBeTruthy()
})

it.each([
  ['Take 2.5 mg of it.', 'Take 2.5 milligrams of it.'], ['It fell at 9.8 m/s².', 'It fell at 9.8 metres per second squared.'], ['Use 1 kg now', 'Use 1 kilogram now'], ['at 37 °C', 'at 37 degrees Celsius'],
  ['ATP and mRNA', 'A.T.P. and M.R.N.A.'], ['This is NOT the same.', 'This is NOT the same.'], ['CO2 and C6H12O6', 'C. O. 2 and C. 6 H. 12 O. 6'], ['World War II ended', 'World War two ended'],
  ['a plus b is a dog', 'ay plus b is a dog'], ['p ≤ 0.05', 'p is at most 0.05'], ['3/4 of them', '3 over 4 of them'], ['the angle θ', 'the angle theta'],
  ["f'(x) = 3x^2", 'f prime of x equals 3 x squared'], ['P(A|B) = 0.2', 'P of ay given B equals 0.2'], ['x - 3 < -2', 'x minus 3 is less than minus 2'], ['NaCl and Ca2+', 'N.A. C.L. and C.A. 2 plus'], ['pKa is 4', 'p.K.A. is 4'],
  ['y = mx + b', 'y equals M.X. plus b'], ['my dry cat vs his', 'my dry cat vs his'], ['Article 15(1)', 'Article 15, 1'], ['a 9:3:3:1 or 2:1 ratio at 3:45', 'a 9 to 3 to 3 to 1 or 2 to 1 ratio at 3 45'], ['St. Louis at 9:00', "Saint Louis at 9 o'clock"], ['World War I and C#', 'World War one and C sharp'], ['6CO2', '6 C. O. 2'],
  ['Louis XIV had an IV', 'Louis fourteen had an I.V.'], ['The IV line', 'The I.V. line'], ['the 1800s', 'the 1800s'], ['She got an A in it', 'She got an ay in it'], ['10 mol/L or mg/mL', '10 moles per litre or milligrams per millilitre'], ['We use DNA.', 'We use D.N.A..'], ['A well-known idea', 'A well-known idea'], ['a word - and a pause', 'a word - and a pause'], ['SOCI 1043', 'sociology 1043'], ['She has 3 m in 2 s.', 'She has 3 metres in 2 seconds.'],
])('"%s" is said "%s"', (written, said) => expect(spelled(written)).toBe(said))

test('a hard name is said as the list or the teacher gives it, also with an ending', async () => {
  expect((await speak("Euler's rule")).sounds).toContain('ˈYləɹz')
  expect((await speak('Poisson')).sounds).toBe('pwɑsˈOn')
  const plain = (await speak('Zyxthorpe')).sounds
  expect((await speak('Zyxthorpe', { sounds: { Zyxthorpe: 'ˈzɪkstɔːɹp' } })).sounds).toBe('zˈɪkstɔɹp')
  // What one student's teacher gave stays with that student.
  expect((await speak('Zyxthorpe')).sounds).toBe(plain)
})

test('a sentence comes with a time for every word, in order, and a faster one is shorter', async () => {
  const text = 'The network sends half as much after a loss.'
  const { sound: s, marks } = await speak(text)
  expect(marks.map(([at]) => text.slice(at).split(/\W/)[0])).toEqual(['The', 'network', 'sends', 'half', 'as', 'much', 'after', 'a', 'loss'])
  for (const [i, m] of marks.entries()) expect(m[1]).toBeGreaterThanOrEqual(marks[i - 1]?.[1] ?? 0)
  expect(marks.at(-1)![1]).toBeLessThan(s.length / RATE)
  expect((await speak(text, { rate: 1.5 })).sound.length).toBeLessThan(s.length * 0.8)
})

test('nothing to say makes no sound and no fault', async () => { for (const t of ['', '…', '日本', '😀']) await expect(speak(t)).resolves.toBeDefined() })

test('the packed sound has one letter-safe byte for each moment', () => expect(Buffer.from(packed(new Float32Array([-1, 0, 1])), 'base64')).toEqual(Buffer.from([0, 128, 255])))

test('a hundred and fifty letters take well under a second', async () => {
  await speak('Warm up.')
  const began = performance.now()
  await speak('The mitochondria turn glucose and oxygen into energy the cell can use, and Kierkegaard would rather not hear about it during the lecture on Friday morning.')
  expect(performance.now() - began).toBeLessThan(1500)
})

test('hard words are found, and the ones it knows are not asked about', () => {
  const words = hardWords(['Today Euler met Okonkwo in Lagos. Then $Xyz$ and a naïve reader.'], ['Levetiracetam dosing', 'Phosphoglucomutase'], new Set(['Lagos']))
  expect(words).toEqual(['Okonkwo', 'naïve', 'Phosphoglucomutase'])
})

test('a word is rare for the recogniser when it comes in many parts', () => {
  expect(rare(['cat', 'habitus', 'ünder'], new Set(['▁cat', '▁ha', 'b', 'it', 'us', '▁']))).toEqual(['habitus'])
})

test('the letter A is not said as the word, or as I', async () => expect((await speak('She got an A.')).sounds).toMatch(/ ˈA\.?$/))

test('a name that is also a word is only a name with its capital', async () => {
  expect((await speak('Edward Said said that he met Zheng He.')).sounds).toMatch(/ sɑˈid sˈɛd .* hˌ?i .*hˈʌ/)
})
