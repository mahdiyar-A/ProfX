/** Pictures of every lesson at phone and chat width, for looking at. Run with SHOTS=1. */
import { test } from '@playwright/test'
import { LESSONS } from './lessons.ts'

test.skip(!process.env.SHOTS, 'only when asked')
for (const name of (process.env.SHOTS ?? '').split(',').flatMap((n) => (n === '1' ? [...Object.keys(LESSONS), 'files'] : n))) {
  for (const [width, theme] of [[360, 'light'], [760, 'dark']] as const) {
    test(`${name} ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 })
      await page.goto(`/?lesson=${name}&theme=${theme}`)
      await page.frameLocator('iframe').locator('main:not(.message)').waitFor()
      await page.waitForTimeout(500)
      await page.screenshot({ path: `.local/shots/${name}-${width}-${theme}.png`, fullPage: true })
    })
  }
}
