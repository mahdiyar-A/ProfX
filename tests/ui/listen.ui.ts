/** Listening, with a stand-in for the computer's voices: what is said, what is marked, and when it stops. */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { LESSONS } from './lessons.ts'

type Setup = { langs?: string[]; late?: boolean; /** With the voice that comes with ProfX. */ heart?: boolean }
/** Says nothing by itself: the test starts, moves and ends each bit of speech. */
function voices({ langs = ['en-US', 'en-GB'], late = false, heart = false }: Setup) {
  if (!heart) delete (window as any).AudioContext
  class Said { rate = 1; lang = ''; voice?: { name: string }; onstart?: (e: object) => void; onend?: (e: object) => void; onerror?: (e: object) => void; onboundary?: (e: object) => void; constructor(public text: string) {} }
  const all = langs.map((lang, i) => ({ name: `Voice ${i + 1}`, voiceURI: `v${i}`, lang, localService: true, default: i === 0 }))
  let list = late ? [] : all
  const log = Object.assign([] as { text: string; rate: number; voice: string }[], { cancels: 0 })
  const queue: Said[] = []
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => list,
    speak(u: Said) { queue.push(u); log.push({ text: u.text, rate: u.rate, voice: u.voice!.name }) },
    cancel() { const u = queue.splice(0)[0]; log.cancels++; u?.onerror?.({ error: 'interrupted' }) },
  })
  Object.defineProperty(window, 'speechSynthesis', { value: synth })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Said })
  Object.assign(window, { voice: {
    log,
    busy: () => queue.length > 0,
    arrive: () => { list = all; synth.dispatchEvent(new Event('voiceschanged')) },
    start: () => queue[0]!.onstart?.({}),
    word: (w: string) => queue[0]!.onboundary?.({ name: 'word', charIndex: queue[0]!.text.indexOf(w), charLength: w.length }),
    end: () => queue.shift()!.onend?.({}),
    error: (error: string) => queue.shift()!.onerror?.({ error }),
    marked: () => [...((CSS as any).highlights.get('listening') ?? [])].map(String),
  } })
}
type Voice = { log: { text: string; rate: number; voice: string }[] & { cancels: number }; busy(): boolean; arrive(): void; start(): void; word(w: string): void; end(): void; error(e: string): void; marked(): string[] }

async function open(page: Page, lesson: string, setup: Setup = {}, more = ''): Promise<FrameLocator> {
  await page.addInitScript(voices, setup)
  await page.goto(`/?lesson=${lesson}${more}`)
  const app = page.frameLocator('iframe')
  await app.locator('main:not(.message)').waitFor()
  return app
}
const button = (app: FrameLocator, name: string) => app.getByRole('button', { name, exact: true })
const inCard = <T>(page: Page, run: (v: Voice) => T) => page.frames()[1]!.evaluate(`(${run})(window.voice)`) as Promise<T>
const said = (page: Page) => inCard(page, (v) => v.log.map((u) => u.text))
const speaking = (page: Page) => expect.poll(() => inCard(page, (v) => v.busy())).toBe(true)
/** Lets everything in line be said to the end. */
const hearAll = async (page: Page) => { await speaking(page); await inCard(page, (v) => { while (v.busy()) { v.start(); v.end() } }) }

test('reads the slide and the question only after a press, then stops and waits', async ({ page }) => {
  const app = await open(page, 'choice')
  await expect(button(app, 'Listen')).toBeVisible()
  await expect(app.locator('.listen').getByRole('button')).toHaveCount(1)
  expect(await said(page)).toEqual([])
  await button(app, 'Listen').click()
  await hearAll(page)
  const all = await said(page)
  expect(all.slice(0, 2)).toEqual(['Your turn.', 'What happens to the window after a loss?'])
  expect(all.slice(2).map((t) => t.slice(0, 3))).toEqual(['A, ', 'B, ', 'C, '])
  await expect(button(app, 'Listen')).toBeVisible()
  await expect(app.locator('.listen').getByRole('button')).toHaveCount(1)
  await page.waitForTimeout(300)
  expect(await said(page)).toHaveLength(5)
})

/** Everything a question keeps back until it is answered. */
const secrets = (q: any): string[] => [q.because, ...(q.hints ?? []), q.answer.fix, ...(q.answer.accept ?? []), ...(q.answer.points ?? []), ...(q.answer.options ?? []).flatMap((o: any) => [o.mistake, o.say]), ...(q.answer.traps ?? []).flatMap((t: any) => [t.mistake, t.say, t.value]), ...(q.answer.type === 'number' ? [q.answer.value] : [])].filter(Boolean)
for (const name of ['choice', 'many', 'number', 'blank', 'order', 'sort', 'spot', 'explain'] as const) {
  test(`never says an answer, a hint or a reason before it is shown: ${name}`, async ({ page }) => {
    const app = await open(page, name)
    await button(app, 'Listen').click()
    await hearAll(page)
    const all = ` ${(await said(page)).join(' ')} `
    const q = (LESSONS[name]!.steps[0] as any).question
    expect(all).toContain(name === 'blank' ? 'by blank' : q.ask)
    for (const s of secrets(q)) expect(all).not.toContain(s)
    expect(all).not.toMatch(/Answer/)
  })
}

test('a guess inside a drawing and a covered row keep their answers', async ({ page }) => {
  let app = await open(page, 'steps')
  await button(app, 'Listen').click()
  await hearAll(page)
  const frames = (LESSONS.steps!.steps[0] as any).visual.frames as { say: string; guess?: { because: string } }[]
  const first = (await said(page)).join(' ')
  for (const f of frames) if (f.guess) expect(first).not.toContain(f.guess.because)
  expect(first).not.toContain(frames.at(-1)!.say)
  app = await open(page, 'compare')
  await button(app, 'Listen').click()
  await hearAll(page)
  const table = (await said(page)).join(' ')
  for (const r of (LESSONS.compare!.steps[0] as any).visual.rows) for (const c of r.cells) if (r.hide) expect(table).not.toContain(c); else expect(table).toContain(c)
})

test('after an answer the next press reads only what is new', async ({ page }) => {
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await hearAll(page)
  await app.getByText('It halves').click()
  await button(app, 'Check').click()
  const before = (await said(page)).length
  await button(app, 'Listen').click()
  await hearAll(page)
  const fresh = (await said(page)).slice(before).join(' ')
  expect(fresh).toContain('A loss is read as a sign')
  expect(fresh).not.toContain('Your turn.')
})

test('marks each word, or the sentence when the voice does not report words', async ({ page }) => {
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await speaking(page)
  await inCard(page, (v) => v.start())
  expect(await inCard(page, (v) => v.marked())).toEqual(['Your turn.'])
  await inCard(page, (v) => { v.end(); v.start() })
  expect(await inCard(page, (v) => v.marked())).toEqual(['What happens to the window after a loss?'])
  await inCard(page, (v) => v.word('window'))
  expect(await inCard(page, (v) => v.marked())).toEqual(['window'])
  await page.keyboard.press('Escape')
  expect(await inCard(page, (v) => v.marked())).toEqual([])
})

test('pause goes on at the same word, back repeats a sentence, and speed and voice are used at once and kept', async ({ page }) => {
  const app = await open(page, 'choice', {}, '&same')
  await button(app, 'Listen').click()
  await speaking(page)
  await inCard(page, (v) => { v.start(); v.end(); v.start(); v.word('window') })
  await button(app, 'Pause').click()
  expect(await inCard(page, (v) => v.busy())).toBe(false)
  await expect(button(app, 'Keep listening')).toBeFocused()
  await page.keyboard.press('Enter')
  await speaking(page)
  expect((await said(page)).at(-1)).toBe('window after a loss?')
  await button(app, 'Back one sentence').click()
  expect((await said(page)).at(-1)).toBe('Your turn.')
  await app.getByLabel('Speed').selectOption('1.5')
  expect(await inCard(page, (v) => v.log.at(-1)!)).toMatchObject({ text: 'Your turn.', rate: 1.5 })
  await app.getByLabel('Voice', { exact: true }).selectOption('Voice 2')
  expect(await inCard(page, (v) => v.log.at(-1)!)).toMatchObject({ rate: 1.5, voice: 'Voice 2' })
  await page.reload()
  await app.locator('main:not(.message)').waitFor()
  await button(app, 'Listen').click()
  await speaking(page)
  expect(await inCard(page, (v) => v.log[0]!)).toMatchObject({ rate: 1.5, voice: 'Voice 2' })
})

test('where a card may keep nothing, speed still works and nothing breaks', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await speaking(page)
  await app.getByLabel('Speed').selectOption('2')
  await expect.poll(() => inCard(page, (v) => v.log.at(-1)!.rate)).toBe(2)
  expect(errors).toEqual([])
})

test('stops when they answer, when they move on, and when the card locks', async ({ page }) => {
  test.slow()
  const app = await open(page, 'full')
  const quiet = async () => { await expect.poll(() => inCard(page, (v) => v.busy())).toBe(false); await expect(button(app, 'Listen')).toBeVisible() }
  await button(app, 'Listen').click()
  await speaking(page)
  await app.getByText('Send more').click()
  expect(await inCard(page, (v) => v.busy())).toBe(true)
  await button(app, 'Check').click()
  await quiet()
  await button(app, 'Listen').click()
  await speaking(page)
  await button(app, 'Continue').click()
  await quiet()

  const older = await open(page, 'choice', {}, '&goes')
  await button(older, 'Listen').click()
  await speaking(page)
  await inCard(page, (v) => v.start())
  await page.evaluate(async () => { const w = window as any; await w.client.callTool({ name: 'teach', arguments: { student: w.student, lesson: w.result.structuredContent.lesson, title: 'choice', course: 'Test', steps: [{ kind: 'explain', say: 'The second slide.' }] } }) })
  await expect(older.getByText('This is an earlier card.')).toBeVisible({ timeout: 20_000 })
  await quiet()
})

test('gives way to another card, and silences the other card when it starts', async ({ page }) => {
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await speaking(page)
  // Starting clears the one line of speech that all cards share.
  expect(await inCard(page, (v) => v.log.cancels)).toBe(1)
  await inCard(page, (v) => { v.start(); v.error('interrupted') })
  await expect(button(app, 'Listen')).toBeVisible()
  expect(await inCard(page, (v) => v.busy())).toBe(false)
  expect(await inCard(page, (v) => v.log.cancels)).toBe(1)
  await expect(app.locator('.listen [role=status]')).toHaveCount(0)
})

test('no voices, no button. Voices that come late bring it', async ({ page }) => {
  const app = await open(page, 'choice', { late: true })
  await page.waitForTimeout(300)
  await expect(app.locator('.listen button')).toHaveCount(0)
  await inCard(page, (v) => v.arrive())
  await expect(button(app, 'Listen')).toBeVisible()
})

test('says plainly when the voice ends without ever starting', async ({ page }) => {
  const app = await open(page, 'choice')
  await page.frames()[1]!.evaluate(() => { const s = window.speechSynthesis as any; const speak = s.speak.bind(s); s.speak = (u: unknown) => { speak(u); setTimeout(() => (window as any).voice.end()) } })
  await button(app, 'Listen').click()
  await expect(app.getByText('No sound came')).toBeVisible({ timeout: 2_000 })
  await expect(button(app, 'Listen')).toBeVisible()
})

test('says plainly when no sound comes', async ({ page }) => {
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await speaking(page)
  await expect(app.getByText('No sound came')).toBeVisible({ timeout: 12_000 })
  expect(await inCard(page, (v) => v.busy())).toBe(false)
  expect(await said(page)).toHaveLength(1)
  await button(app, 'Listen').click()
  await speaking(page)
  await expect(app.getByText('No sound came')).toHaveCount(0)
  await inCard(page, (v) => v.error('synthesis-failed'))
  await expect(app.getByText('No sound came')).toBeVisible()
})

test('uses a voice for the language of the lesson, and says so when there is none', async ({ page }) => {
  const app = await open(page, 'french', { langs: ['en-US', 'fr-CA'] })
  await button(app, 'Listen').click()
  await hearAll(page)
  expect(await inCard(page, (v) => v.log.map((u) => u.voice))).toEqual(['Voice 2', 'Voice 2'])
  expect((await said(page)).map((t) => t.replace(/\s/g, ''))).toEqual(['Lapenteesty=3x+1.', 'Ellemonte.'])
})

test('a language without a voice gets a plain message', async ({ page }) => {
  const app = await open(page, 'persian', { langs: ['en-US'] })
  await button(app, 'Listen').click()
  await expect(app.getByText('This computer has no voice for Persian.')).toBeVisible()
  expect(await said(page)).toEqual([])
})

test('says formulas the way people do, and marks the whole formula', async ({ page }) => {
  const app = await open(page, 'formulas')
  await button(app, 'Listen').click()
  await speaking(page)
  await inCard(page, (v) => { v.start(); v.word('squared') })
  expect(await inCard(page, (v) => v.marked())).toEqual(['x2'])
  await hearAll(page)
  expect(await said(page)).toEqual(['Area is x squared, and half of it is one half.', 'It holds 10 to the power of 8 drops of H2O.', 'What is the square root of x plus 1 for x = 3?'])
})

test('works with the keyboard, announces nothing over the voice, and passes the accessibility checks', async ({ page }) => {
  // A step that is still fading in has too little contrast for a moment.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['light', 'dark']) {
    const app = await open(page, 'choice', {}, `&theme=${theme}`)
    await button(app, 'Listen').focus()
    await page.keyboard.press('Enter')
    await speaking(page)
    await expect(button(app, 'Pause')).toBeFocused()
    await expect(app.locator('.listen :is([aria-live], [role=status], [role=alert])')).toHaveCount(0)
    // The card is see-through, and the checker does not look at the chat behind it.
    if (theme === 'dark') await app.locator('body').evaluate((e) => { e.style.background = '#262624' })
    expect((await new AxeBuilder({ page }).include('iframe').analyze()).violations).toEqual([])
    await app.getByLabel('Speed').focus()
    await page.keyboard.press('Escape')
    await expect(button(app, 'Listen')).toBeFocused()
    expect(await inCard(page, (v) => v.busy())).toBe(false)
  }
})

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const app = await open(page, 'choice')
  await button(app, 'Listen').click()
  await speaking(page)
  expect(await app.locator('html').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  expect(await app.locator('.listen').evaluate((e) => e.clientHeight)).toBeLessThan(60)
})

/** What really comes out of the speaker: the loudest moment so far. */
const loudest = (page: Page) => page.frames()[1]!.evaluate(() => (window as any).peak ?? 0) as Promise<number>
const listenIn = (page: Page) => page.addInitScript(() => {
  const connect = AudioNode.prototype.connect as any
  AudioNode.prototype.connect = function (this: AudioNode, to: any) {
    if (to !== this.context.destination) return connect.call(this, to)
    const ear = new AnalyserNode(this.context)
    connect.call(this, ear)
    connect.call(ear, to)
    const wave = new Float32Array(ear.fftSize)
    setInterval(() => { ear.getFloatTimeDomainData(wave); for (const v of wave) (window as any).peak = Math.max((window as any).peak ?? 0, Math.abs(v)) }, 20)
    return to
  } as any
})

test('its own voice makes real sound, marks the words, and reads to the end', async ({ page }) => {
  test.slow()
  await listenIn(page)
  const app = await open(page, 'choice', { heart: true, langs: [] })
  await button(app, 'Listen').click()
  await expect.poll(() => loudest(page), { timeout: 10_000 }).toBeGreaterThan(0.1)
  await expect.poll(() => inCard(page, (v) => v.marked()), { intervals: [30] }).toEqual(['window'])
  await button(app, 'Pause').click()
  expect(await inCard(page, (v) => v.marked())).toEqual([])
  await button(app, 'Keep listening').click()
  await app.getByLabel('Speed').selectOption('2')
  await expect(button(app, 'Listen')).toBeVisible({ timeout: 30_000 })
  await expect(app.locator('.listen [role=status]')).toHaveCount(0)
})

test('when its own voice cannot play, the voice of the computer goes on', async ({ page }) => {
  await page.addInitScript(() => { AudioContext.prototype.createBufferSource = () => { throw new Error('blocked') } })
  const app = await open(page, 'choice', { heart: true })
  await button(app, 'Listen').click()
  await hearAll(page)
  expect((await said(page)).slice(0, 2)).toEqual(['Your turn.', 'What happens to the window after a loss?'])
})

test('its own voice is for English only, and another one can be picked', async ({ page }) => {
  let app = await open(page, 'french', { heart: true, langs: ['en-US', 'fr-CA'] })
  await button(app, 'Listen').click()
  await hearAll(page)
  expect(await inCard(page, (v) => v.log[0]!.voice)).toBe('Voice 2')
  app = await open(page, 'choice', { heart: true })
  await button(app, 'Listen').click()
  await expect(app.getByLabel('Voice', { exact: true })).toHaveValue('Heart')
  await app.getByLabel('Voice', { exact: true }).selectOption('Voice 1')
  await speaking(page)
})
