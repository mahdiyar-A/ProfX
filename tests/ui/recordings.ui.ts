/** The card that shows how far recordings are. The speech is played by a stand-in, because the test chat uses the hosted server, which has none. */
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

for (const width of [320, 760]) {
  test(`recordings at ${width}: real progress, a stop, and the accessibility rules`, async ({ page }) => {
    const list = [
      { id: 'a', name: 'Lecture 5 on congestion control, recorded at the back.m4a', upTo: 1080, seconds: 3000, state: 'waiting' },
      { id: 'b', name: 'Lecture 4.mp3', upTo: 0, state: 'failed', why: 'x' },
    ]
    const stopped: string[] = []
    await page.route('**/mcp', async (route) => {
      const asked = route.request().postDataJSON() as { id?: number; method?: string; params?: { name?: string; arguments?: { id?: string } } } | null
      const name = asked?.method === 'tools/call' ? asked.params?.name : undefined
      if (name === 'stop_recording') stopped.push(asked!.params!.arguments!.id!)
      const result = name === 'add_files' ? { content: [{ type: 'text', text: 'recordings: yes\nStarted.' }] }
        : name === 'recording_status' ? { content: [{ type: 'text', text: 'ok' }], structuredContent: { loading: null, list } }
        : name === 'stop_recording' ? { content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true } } : undefined
      return result ? route.fulfill({ json: { jsonrpc: '2.0', id: asked!.id, result } }) : route.continue()
    })
    await page.setViewportSize({ width, height: 700 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/?lesson=files')
    const app = page.frameLocator('iframe')
    await expect(app.getByText('18:00 of 50:00')).toBeVisible()
    await expect(app.getByRole('progressbar')).toHaveJSProperty('position', 0.36)
    await expect(app.getByText('Could not be finished.')).toBeVisible()
    expect((await app.getByText('Lecture 4.mp3').boundingBox())!.width, 'the name fits on a line').toBeGreaterThan(80)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/recordings-${width}.png` })
    expect(await app.locator('html').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    const { violations } = await new AxeBuilder({ page }).include('iframe').disableRules(['page-has-heading-one', 'region', 'landmark-one-main']).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]!.html.slice(0, 160)}`)).toEqual([])
    await app.getByRole('button', { name: /^Stop Lecture 5/ }).click()
    await expect(app.getByText('Stopped at 18:00')).toBeVisible()
    expect(stopped).toEqual(['a'])
  })
}
