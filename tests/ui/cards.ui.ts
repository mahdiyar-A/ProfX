/** One slide on each card in the chat: the newest takes answers, a quiz opens large, and finished work can be saved. */
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { LETTERS, shuffled } from '../../src/shared/score.ts'

const ready = async (page: Page, query: string): Promise<FrameLocator> => {
  await page.goto(`/?${query}`)
  const app = page.frameLocator('iframe')
  await app.locator('main:not(.message)').waitFor()
  return app
}
const button = (app: FrameLocator, name: string) => app.getByRole('button', { name, exact: true })
const chat = (page: Page) => page.evaluate(() => (window as any).chat as { messages: string[]; files: { name: string; text: string }[]; mode: string })
const call = (page: Page, tool: string, args: object) => page.evaluate(async ([tool, args]) => { const r = await (window as any).client.callTool({ name: tool, arguments: args }); return { data: r.structuredContent as any, text: r.content.map((c: any) => c.text).join('\n') as string } }, [tool, args] as const)
const here = (page: Page) => page.evaluate(() => ({ lesson: (window as any).result.structuredContent.lesson as string, card: (window as any).result.structuredContent.card as string, student: (window as any).student as string }))

test('a slide ends with Next, not with a score, and asks for the following card', async ({ page }) => {
  const app = await ready(page, 'lesson=choice&goes')
  await expect(button(app, 'Next')).toHaveCount(0)
  await app.getByText('It halves').click()
  await button(app, 'Check').click()
  await expect(button(app, 'Continue')).toHaveCount(0)
  await expect(app.getByText(/on your own/)).toHaveCount(0)
  await button(app, 'Next').click()
  await expect.poll(async () => (await chat(page)).messages.at(-1)).toContain('Next, please.')
  await expect(app.getByText('The next one comes on a new card below.')).toBeVisible()
})

test('an older card can be read but takes no answer, and the newest one does', async ({ page }) => {
  test.slow()
  const app = await ready(page, 'lesson=choice&goes')
  const { lesson, student } = await here(page)
  const made = await call(page, 'teach', { student, lesson, title: 'choice', course: 'Test', steps: [{ kind: 'check', say: 'The second slide.', question: { ask: 'What is half of 40?', because: 'b', answer: { type: 'number', value: '20' } } }] })
  await expect(app.getByText('This is an earlier card.')).toBeVisible({ timeout: 20_000 })
  await expect(app.getByText('It halves')).toBeVisible()
  await expect(app.getByRole('radio').first()).toBeDisabled()
  for (const name of ['Check', 'Next', 'Continue', 'Not clear?']) await expect(button(app, name)).toHaveCount(0)
  const newest = await ready(page, `again=${lesson}&card=${made.data.card}`)
  await expect(newest.getByText('It halves')).toHaveCount(0)
  await newest.getByRole('textbox').fill('20')
  await button(newest, 'Certain').click()
  await expect(newest.locator('.verdict')).toContainText('Right.')
})

test('an answer typed in the chat shows on the card, under the letter they typed', async ({ page }) => {
  const app = await ready(page, 'lesson=choice&goes')
  const { lesson, student } = await here(page)
  const question = (await call(page, 'get_lesson', { lesson })).data.lesson.steps[0].question
  const letter = LETTERS[shuffled(question.answer.options.length, question.id).indexOf(0)]!
  await expect(app.locator('.option').filter({ hasText: 'It halves' }).locator('.place')).toHaveText(letter)
  await call(page, 'grade_answer', { student, lesson, question: question.id, covered: [true], answer: letter })
  await expect(app.locator('.verdict')).toContainText('Right.', { timeout: 20_000 })
  await expect(app.getByRole('radio', { name: /It halves/ })).toBeChecked()
  await expect(button(app, 'Check')).toHaveCount(0)
})

test('a quiz waits for Start, opens large and puts its result in the chat once', async ({ page }) => {
  const app = await ready(page, 'lesson=quiz')
  await expect(app.getByText('First?')).toHaveCount(0)
  await button(app, 'Start quiz').click()
  await expect.poll(async () => (await chat(page)).mode).toBe('fullscreen')
  for (const [i, answer] of ['20', '20', '3'].entries()) {
    await app.getByRole('textbox').fill(answer)
    await button(app, 'Certain').click()
    if (i < 2) expect((await chat(page)).messages).toEqual([])
    await button(app, 'Continue').click()
  }
  await expect(app.getByText('Your result is in the chat.')).toBeVisible()
  await expect.poll(async () => (await chat(page)).messages).toEqual([expect.stringMatching(/I finished "Quick quiz": 2 of 3 right on my own\. To work on: "Third\?"\.[\s\S]*\(ProfX lesson /)])
  await button(app, 'Back to the chat').click()
  await expect.poll(async () => (await chat(page)).mode).toBe('inline')
  // Opened again it is only there to read.
  const again = await ready(page, `again=${(await here(page)).lesson}`)
  await expect(again.getByRole('heading', { level: 1 })).toHaveText('2 of 3 on your own')
  await page.waitForTimeout(500)
  expect((await chat(page)).messages).toEqual([])
})

test('a finished lesson and a sheet can be saved, where the chat allows it', async ({ page }) => {
  let app = await ready(page, 'lesson=choice')
  await app.getByText('It halves').click()
  await button(app, 'Check').click()
  await button(app, 'Continue').click()
  await button(app, 'Download').click()
  await expect(app.getByText('Saved. Open it and print it')).toBeVisible()
  const { files } = await chat(page)
  expect(files[0]!.name).toBe('choice.html')
  expect(files[0]!.text).toContain('It halves')
  app = await ready(page, 'lesson=sheet')
  await expect(button(app, 'Download')).toBeVisible()
  app = await ready(page, 'lesson=sheet&nofiles')
  await expect(button(app, 'Download')).toHaveCount(0)
})

test('a half answer in their own words hides the model answer until they ask for it', async ({ page }) => {
  const app = await ready(page, 'lesson=explain&goes')
  const { lesson, student } = await here(page)
  await app.getByRole('textbox').fill('It is about loss')
  await button(app, 'Send to my teacher').click()
  const question = (await call(page, 'get_lesson', { lesson })).data.lesson.steps[0].question
  await call(page, 'grade_answer', { student, lesson, question: question.id, covered: question.answer.points.map((_: unknown, i: number) => i === 0) })
  await expect(app.locator('.verdict')).toContainText('Partly right.', { timeout: 20_000 })
  await expect(app.getByText('That is how it works.')).toHaveCount(0)
  await button(app, 'Show a model answer').click()
  await expect(app.getByText('That is how it works.')).toBeVisible()
})

test('the last page says what comes next and why', async ({ page }) => {
  await ready(page, 'lesson=choice')
  const { student } = await here(page)
  await call(page, 'save_ideas', { student, course: 'Next', ideas: [{ name: 'This one', gist: 'g' }, { name: 'After this', gist: 'g' }] })
  const step = (ask: string) => ({ kind: 'check', say: 'x', question: { ask, because: 'b', newContext: true, answer: { type: 'number', value: '20' } } })
  const made = await call(page, 'teach', { student, title: 'This one', course: 'Next', ideas: ['This one'], more: false, steps: [step('One?'), step('Two?'), step('Three?')] })
  const app = await ready(page, `again=${made.data.lesson}&card=${made.data.card}`)
  for (let i = 0; i < 3; i++) {
    await app.getByRole('textbox').fill('20')
    await button(app, 'Certain').click()
    await button(app, 'Continue').click()
  }
  await expect(app.getByText(/Next is After this/)).toBeVisible()
})
