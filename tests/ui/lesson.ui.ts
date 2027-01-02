/** Students using the screens in a chat: real clicks, real server, the chat's own limits. */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { LESSONS } from './lessons.ts'

async function open(page: Page, lesson: string, more = ''): Promise<FrameLocator> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error' && !/405|Failed to load resource/.test(m.text())) errors.push(m.text()) })
  ;(page as any).errors = errors
  await page.goto(`/?lesson=${lesson}${more}`)
  const app = page.frameLocator('iframe')
  await app.locator('main').waitFor()
  return app
}
const button = (app: FrameLocator, name: string | RegExp) => app.getByRole('button', { name, exact: typeof name === 'string' })
const ask = (page: Page, tool: string, args: object = {}) => page.evaluate(async ([tool, args]) => ((await (window as any).client.callTool({ name: tool, arguments: { student: (window as any).student, ...(args as object) } })).content as { text: string }[]).map((c) => c.text).join('\n'), [tool, args] as const)
const messages = (page: Page) => page.evaluate(() => (window as any).chat.messages as string[])

test.afterEach(async ({ page }) => { expect((page as any).errors ?? []).toEqual([]) })

test('a whole lesson, with mistakes, ends with an honest result the teacher also has', async ({ page }) => {
  const app = await open(page, 'full')
  await app.getByText('Send more').click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Not yet')
  await button(app, 'Continue').click()

  // Moving the control changes the result, and the goal is noticed.
  await expect(app.getByText('Everything gets through at once.')).toBeVisible()
  const slider = app.getByRole('slider')
  await slider.focus()
  for (let i = 0; i < 80 && !(await app.getByText(/Packets are waiting/).isVisible()); i++) await page.keyboard.press('ArrowRight')
  await expect(app.getByText('Packets are waiting.')).toBeVisible()
  await button(app, 'Continue').click()

  await button(app, 'Next line').click()
  await button(app, 'Next line').click()
  await button(app, 'Continue').click()

  // Practice: wrong, then another way in, then right with help.
  await app.getByText('It doubles').click()
  await button(app, 'Check').click()
  await expect(app.getByText('Doubling happens when things go well.')).toBeVisible()
  await button(app, 'Show it another way').click()
  await app.getByRole('textbox', { name: /./ }).first().fill('fewer')
  await page.keyboard.press('Enter')
  await expect(app.locator('.rescue')).toContainText('Right.')
  await button(app, /try again/i).click()
  await app.getByText('It halves').click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict').last()).toContainText('A loss is read as a sign')
  await button(app, 'Continue').click()

  // Check: the usual mix-up is named, and there is no second try.
  await app.getByRole('textbox').fill('128')
  await button(app, 'Certain').click()
  await expect(app.getByText('That is what happens when things go well.')).toBeVisible()
  await expect(button(app, /try again/i)).toHaveCount(0)
  await button(app, 'Continue').click()

  await app.getByRole('textbox').fill('Because loss means the queue is full')
  await button(app, 'Send to my teacher').click()
  await expect(app.getByText('Your teacher reads it')).toBeVisible()
  await expect.poll(async () => (await messages(page)).at(-1)).toContain('loss means the queue is full')
  await button(app, 'Continue').click()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('0 of 3 on your own')
  await button(app, 'What next?').click()
  await expect.poll(async () => (await messages(page)).at(-1)).toContain('What should I do next?')

  const plan = await ask(page, 'next_step', { intent: 'teach', course: 'Test' })
  expect(plan).toMatch(/mixes up loss and success/)
})

const teach = async (page: Page, change: object) => ask(page, 'change_lesson', { lesson: await page.evaluate(() => (window as any).result.structuredContent.lesson as string), ...change })

test('there is always a way forward, also after giving up', async ({ page }) => {
  const app = await open(page, 'full')
  await button(app, 'Step 4, not done').click()
  await app.getByText('It doubles').click()
  await button(app, 'Check').click()
  await button(app, 'Show it another way').click()
  await app.locator('.rescue').getByRole('textbox').fill('more')
  await page.keyboard.press('Enter')
  await expect(app.getByText('Now the first question again.')).toBeVisible()
  for (const wrong of ['It stays the same', 'It doubles']) {
    await button(app, /try again/i).click()
    await app.getByText(wrong).click()
    await button(app, 'Check').click()
  }
  await expect(app.locator('.verdict').last()).toContainText('A loss is read as a sign')
  await button(app, 'Continue').click()
  await expect(app.getByText('On your own.')).toBeVisible()
})

test('an answer that is not sent yet survives a look at another step', async ({ page }) => {
  const app = await open(page, 'full')
  await button(app, 'Step 5, not done').click()
  await app.getByRole('textbox').fill('12')
  await button(app, /^Step 1/).click()
  await button(app, 'Step 5, not done').click()
  await expect(app.getByRole('textbox')).toHaveValue('12')
})

test('a finished question still shows what the student answered', async ({ page }) => {
  const app = await open(page, 'full')
  await app.getByText('Send more').click()
  await button(app, 'Check').click()
  await page.goto(`/?again=${await page.evaluate(() => (window as any).result.structuredContent.lesson as string)}`)
  await button(app, /^Step 1/).click()
  await expect(app.getByRole('radio', { name: /Send more/ })).toBeChecked()
})

test('coming back opens a question that was skipped, not the end', async ({ page }) => {
  const app = await open(page, 'full')
  await app.getByText('Send more').click()
  await button(app, 'Check').click()
  await button(app, 'Step 5, not done').click()
  await app.getByRole('textbox').fill('32')
  await button(app, 'Certain').click()
  await expect(app.locator('.verdict')).toContainText('Right.')
  await page.goto(`/?again=${await page.evaluate(() => (window as any).result.structuredContent.lesson as string)}`)
  await expect(app.getByText('4 of 6')).toBeVisible()
})

test('a slider in a right-to-left lesson runs the same way as its graph', async ({ page }) => {
  const app = await open(page, 'persianplot')
  await expect(app.locator('main')).toHaveAttribute('dir', 'rtl')
  expect(await app.getByRole('slider').evaluate((e) => getComputedStyle(e).direction)).toBe('ltr')
})

test('leaving and coming back does not turn a second try into a first one', async ({ page }) => {
  const app = await open(page, 'full')
  await button(app, 'Step 4, not done').click()
  await app.getByText('It doubles').click()
  await button(app, 'Check').click()
  await button(app, /^Step 1/).click()
  await button(app, /^Step 4/).click()
  await app.getByText('It halves').click()
  await button(app, 'Check').click()
  await expect(button(app, 'Step 4, right with help')).toBeVisible()
})

test('the teacher can change the lesson without disturbing the student', async ({ page }) => {
  test.slow()
  const app = await open(page, 'full')
  await button(app, 'Step 5, not done').click()
  await app.getByRole('textbox').fill('12')
  const first = await page.evaluate(() => /\[(\w+)\] predict/.exec((window as any).result.content[0].text)![1])
  await teach(page, { after: first, add: [{ kind: 'explain', say: 'One more thought.' }] })
  await expect(app.getByText('6 of 7')).toBeVisible({ timeout: 15_000 })
  await expect(app.getByRole('textbox')).toHaveValue('12')
  await teach(page, { cue: { step: first, say: 'Look at this one again.' } })
  await expect(app.getByRole('status').getByText('Look at this one again.')).toBeVisible({ timeout: 15_000 })
  await expect(app.getByText('What should the sender do next?')).toBeVisible()
})

test('coming back opens where the student stopped', async ({ page }) => {
  const app = await open(page, 'exam')
  await button(app, 'Start exam').click()
  await app.getByText('It halves').click()
  await button(app, 'Fairly sure').click()
  await expect(app.getByText('You see how it went at the end')).toBeVisible()
  await expect(app.locator('.verdict')).toHaveCount(0)
  await page.waitForTimeout(500)
  const id = await page.evaluate(() => (window as any).result.structuredContent.lesson as string)
  await page.goto(`/?again=${id}`)
  await button(page.frameLocator('iframe'), 'Go on with the exam').click()
  await expect(page.frameLocator('iframe').getByText('What is half of 40?')).toBeVisible()
})

const reopen = async (page: Page) => {
  await page.waitForTimeout(500)
  const [id, student] = await page.evaluate(() => [(window as any).result.structuredContent.lesson as string, (window as any).student as string])
  await page.goto(`/?again=${id}`)
  await page.frameLocator('iframe').locator('main').waitFor()
  await page.evaluate((s) => { (window as any).student = s }, student)
  return page.frameLocator('iframe')
}

test('reading opens where they stopped and is done at the end', async ({ page }) => {
  let app = await open(page, 'reading')
  await button(app, 'Continue').click()
  await expect(app.getByText('The closing part.')).toBeVisible()
  app = await reopen(page)
  await expect(app.getByText('The closing part.')).toBeVisible()
  await button(app, 'Continue').click()
  await expect(app.getByText('That is the whole lesson')).toBeVisible()
  await expect.poll(() => ask(page, 'show', { what: 'lessons' }), { timeout: 10_000 }).toMatch(/Something to read.*(done|finished|read)/i)
})

test('My lessons: a tap asks in a shared chat, and opens in place on their own computer', async ({ page }) => {
  await open(page, 'blank')
  const [lesson, list] = await page.evaluate(async () => [(window as any).result.structuredContent.lesson, ((await (window as any).client.callTool({ name: 'show', arguments: { student: (window as any).student, what: 'lessons' } })).structuredContent as any).lesson] as string[])
  await page.goto(`/?again=${list}`)
  const app = page.frameLocator('iframe')
  await expect(app.getByRole('heading', { name: 'My lessons' })).toBeVisible()
  await expect(app.getByRole('heading', { name: 'Test' })).toBeVisible()
  await app.getByRole('button', { name: /blank.*Not started/i }).click()
  await expect.poll(async () => (await messages(page)).at(-1)).toContain('Open my lesson "blank"')
  expect((await new AxeBuilder({ page }).include('iframe').analyze()).violations).toEqual([])

  await page.goto(`/?again=${list}&mine=${lesson}`)
  await app.getByRole('button', { name: /blank/i }).click()
  await expect(app.getByText('Water moves through a membrane by')).toBeVisible()
  await button(app, 'Back to my lessons').click()
  await expect(app.getByRole('heading', { name: 'My lessons' })).toBeVisible()
})

test('a hint stays open and counted after coming back', async ({ page }) => {
  let app = await open(page, 'blank')
  await button(app, 'Hint').click()
  await expect(app.locator('.hints li')).toHaveCount(1)
  app = await reopen(page)
  await expect(app.locator('.hints li')).toHaveCount(1)
})

test('an exam with an open question gives no answers away', async ({ page }) => {
  const app = await open(page, 'exam')
  await button(app, 'Start exam').click()
  await app.locator('.progress li button').nth(1).click()
  await app.getByRole('textbox').fill('20')
  await button(app, 'Fairly sure').click()
  await button(app, 'Continue').click()
  await expect(app.getByText('One question is still open')).toBeVisible()
  await expect(app.getByText('A loss is read as a sign')).toHaveCount(0)
  await button(app, 'Hand in with blanks').click()
  await expect.poll(async () => (await messages(page)).at(-1)).toContain('leave the rest blank')
})

test('an answer given while offline is kept and saved later', async ({ page }) => {
  const app = await open(page, 'choice')
  await app.getByText('It halves').click()
  await page.evaluate(() => { (window as any).chat.failing = true })
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Right.')
  await page.waitForTimeout(1500)
  await page.evaluate(() => { (window as any).chat.failing = false })
  await expect.poll(() => ask(page, 'next_step', { intent: 'teach', course: 'Test' }), { timeout: 15_000 }).toMatch(/right/i)
})

test('works when the chat passes on only the text', async ({ page }) => {
  await expect((await open(page, 'choice', '&drop')).getByText('It halves')).toBeVisible()
})

test('every kind of answer can be given and is judged', async ({ page }) => {
  let app = await open(page, 'many')
  await app.getByText('TCP').click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Partly right.')

  app = await open(page, 'order')
  for (const t of ['Client sends SYN', 'Server answers SYN-ACK', 'Client sends ACK']) await button(app, new RegExp(`${t}$`)).last().click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Right.')

  app = await open(page, 'sort')
  for (const [group, pick] of [['Velocity', 'Vector'], ['Force', 'Vector'], ['Mass', 'Scalar']] as const) await app.getByRole('group', { name: group }).or(app.getByRole('radiogroup', { name: group })).getByText(pick).click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Right.')

  app = await open(page, 'spot')
  await app.getByText('2x = 16').click()
  await button(app, 'Check').click()
  await expect(app.locator('.verdict')).toContainText('Right.')

  app = await open(page, 'blank')
  await app.getByRole('textbox').fill('Osmosis')
  await page.keyboard.press('Enter')
  await expect(app.locator('.verdict')).toContainText('Right.')
})

test('steering without typing a prompt', async ({ page }) => {
  const app = await open(page, 'plot')
  await button(app, 'Not clear?').click()
  await button(app, 'Save to notes').click()
  await expect(app.getByText('Saved in your notes.')).toBeVisible()
  await button(app, 'Not clear?').click()
  await button(app, 'Simpler').click()
  await expect.poll(async () => (await messages(page)).at(-1)).toContain('more simply')
  await expect(app.getByText('It will appear here in a moment.')).toBeVisible()
})

test('files are read on the screen and reach the teacher', async ({ page }) => {
  const app = await open(page, 'files')
  await app.locator('input[type=file]').first().setInputFiles([{ name: 'week1.md', mimeType: 'text/markdown', buffer: Buffer.from('# Congestion\nTCP halves its window after a loss.') }, { name: 'movie.mp4', mimeType: 'video/mp4', buffer: Buffer.from('xx') }])
  await expect(app.getByText('week1.md')).toBeVisible()
  await expect.poll(() => ask(page, 'read_material', { course: 'Networks', file: 'week1.md' }), { timeout: 10_000 }).toMatch(/halves its window/)
})

test('only the student code deletes everything', async ({ page }) => {
  const app = await open(page, 'files')
  await button(app, 'Delete my data').click()
  await expect(button(app, 'Delete everything')).toBeDisabled()
  await app.getByLabel(/student code/).fill('profx-22222-22222-22222-22222')
  await button(app, 'Delete everything').click()
  await expect(app.getByRole('status')).toContainText('No saved progress')
  const code = await page.evaluate(() => (window as any).student as string)
  await app.getByLabel(/student code/).fill(code)
  await button(app, 'Delete everything').click()
  await expect(app.getByRole('status')).toContainText('is deleted')
  expect(await ask(page, 'next_step', { intent: 'resume' })).toContain('No saved progress')
})

for (const name of [...Object.keys(LESSONS), 'files']) {
  test(`${name}: fits a small phone and passes the accessibility rules`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    // A step that is still fading in has too little contrast for a moment.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const app = await open(page, name)
    await app.locator('main:not(.message)').waitFor()
    await page.waitForTimeout(250)
    expect(await app.locator('html').evaluate((e) => e.scrollWidth - e.clientWidth), 'sideways scrolling').toBeLessThanOrEqual(0)
    const { violations } = await new AxeBuilder({ page }).include('iframe').disableRules(['page-has-heading-one', 'region', 'landmark-one-main']).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 160)).join(' | ')}`)).toEqual([])
  })
}

test('draws the curve they expect first, then the real one over it', async ({ page }) => {
  const app = await open(page, 'cooling')
  await expect(app.getByText('Real coffee')).toHaveCount(0)
  await expect(app.getByRole('slider', { name: /How fast heat/ })).toHaveCount(0)
  // Typed the way people type: the name stands upright, and no star is left in the formula.
  await expect(app.locator('.formula')).not.toContainText('*')
  await expect(app.locator('.formula mi, .formula mo').filter({ hasText: /^exp$/ })).toHaveCount(1)
  const pad = app.locator('.hand-pad')
  const box = (await pad.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + box.height * 0.12)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.45, { steps: 6 })
  await expect(button(app, 'Show the real one')).toBeDisabled()
  await page.mouse.move(box.x + box.width - 8, box.y + box.height * 0.8, { steps: 6 })
  await page.mouse.up()
  await button(app, 'Show the real one').click()
  await expect(app.locator('.told')).toContainText(/At [\d.]+ minutes you drew/)
  // No line runs through a curve's name, wherever the student drew.
  const crossed = await app.locator('.plot svg').evaluate((svg) => {
    const names = [...svg.querySelectorAll<SVGTextElement>('.curve-name')].map((t) => ({ name: t.textContent, b: t.getBBox() }))
    const lines = [...svg.querySelectorAll<SVGPathElement>('path.curve')].map((p) => { const long = p.getTotalLength(); return Array.from({ length: 600 }, (_, i) => p.getPointAtLength((long * i) / 599)) })
    return { names: names.length, hit: names.filter(({ b }) => lines.some((l) => l.some((p) => p.x > b.x && p.x < b.x + b.width && p.y > b.y + 2 && p.y < b.y + b.height - 2))).map((n) => n.name) }
  })
  expect(crossed).toEqual({ names: 2, hit: [] })
  await expect(app.getByText('Real coffee')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.stringify((window as any).chat))).toContain('drew the curve they expected')
  // The mark for the keyboard sits on the handle, never as a box around the words.
  const slider = app.getByRole('slider', { name: /How fast heat/ })
  await slider.focus()
  await page.keyboard.press('ArrowRight')
  expect(await slider.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('none')
  await button(app, 'Continue').click()
  await expect(app.getByText('When does the coffee lose')).toBeVisible()
})

test('a curve can be drawn with the keyboard alone', async ({ page }) => {
  const app = await open(page, 'cooling')
  const pad = app.locator('.hand-pad')
  await pad.focus()
  for (let i = 0; i < 24; i++) { await page.keyboard.press('ArrowRight'); if (i < 14) await page.keyboard.press('ArrowDown') }
  await expect(pad).toHaveAttribute('aria-valuetext', /at Minutes 60/)
  await button(app, 'Show the real one').click()
  await expect(app.locator('.told')).toBeVisible()
  expect((await new AxeBuilder({ page }).include('iframe').analyze()).violations).toEqual([])
})

test('two misses lead back to the idea underneath, and the end sets sureness against the result', async ({ page }) => {
  const app = await open(page, 'roots')
  await app.getByRole('textbox').fill('1')
  await button(app, 'Certain').click()
  await expect(app.locator('.root')).toHaveCount(0)
  await button(app, 'Continue').click()
  await app.getByRole('textbox').fill('9')
  await button(app, 'Fairly sure').click()
  await expect(app.locator('.root')).toContainText('Limits')
  await button(app, 'Go there first').click()
  expect((await messages(page)).join()).toContain('Check me on Limits first.')
  await button(app, 'Continue').click()
  await expect(app.locator('.sureness')).toContainText('You were certain about one that was not right')
})
