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
  expect((await messages(page)).at(-1)).toContain('loss means the queue is full')
  await button(app, 'Continue').click()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('0 of 4 on your own')
  await button(app, 'What next?').click()
  expect((await messages(page)).at(-1)).toContain('What should I do next?')

  const plan = await ask(page, 'next_step', { intent: 'teach', course: 'Test' })
  expect(plan).toMatch(/mixes up loss and success/)
})

test('coming back opens where the student stopped', async ({ page }) => {
  const app = await open(page, 'exam')
  await app.getByText('It halves').click()
  await button(app, 'Fairly sure').click()
  await expect(app.getByText('You see how it went at the end')).toBeVisible()
  await expect(app.locator('.verdict')).toHaveCount(0)
  await page.waitForTimeout(500)
  const id = await page.evaluate(() => (window as any).result.structuredContent.lesson as string)
  await page.goto(`/?again=${id}`)
  await expect(page.frameLocator('iframe').getByText('What is half of 40?')).toBeVisible()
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
  expect((await messages(page)).at(-1)).toContain('more simply')
})

test('files are read on the screen and reach the teacher', async ({ page }) => {
  const app = await open(page, 'files')
  await app.locator('input[type=file]').first().setInputFiles([{ name: 'week1.md', mimeType: 'text/markdown', buffer: Buffer.from('# Congestion\nTCP halves its window after a loss.') }, { name: 'movie.mp4', mimeType: 'video/mp4', buffer: Buffer.from('xx') }])
  await expect(app.getByText('week1.md')).toBeVisible()
  await expect.poll(() => ask(page, 'read_material', { course: 'Networks', file: 'week1.md' }), { timeout: 10_000 }).toMatch(/halves its window/)
})

for (const name of [...Object.keys(LESSONS), 'files']) {
  test(`${name}: fits a small phone and passes the accessibility rules`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    const app = await open(page, name)
    await app.locator('main:not(.message)').waitFor()
    await page.waitForTimeout(250)
    expect(await app.locator('html').evaluate((e) => e.scrollWidth - e.clientWidth), 'sideways scrolling').toBeLessThanOrEqual(0)
    const { violations } = await new AxeBuilder({ page }).include('iframe').disableRules(['page-has-heading-one', 'region', 'landmark-one-main']).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 160)).join(' | ')}`)).toEqual([])
  })
}
