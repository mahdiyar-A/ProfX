/** The one place that talks to the chat around us. Hosts drop messages and data, so everything here has a fallback. */
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps'

export type ToolText = { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean }

export const app = new App({ name: 'ProfX', version: '0.1.0' }, { availableDisplayModes: ['inline', 'fullscreen'] })

export const textOf = (r: ToolText) => (r.content ?? []).map((c) => c.text ?? '').join('\n')

/** Reads a value the server sent, from the data if it arrived and from the text if it did not. */
export function read(result: ToolText, name: string): string | undefined {
  const data = result.structuredContent as Record<string, unknown> | undefined
  return typeof data?.[name] === 'string' ? (data[name] as string) : new RegExp(`^${name}: (.+)$`, 'm').exec(textOf(result))?.[1]?.trim()
}

export async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const r = (await app.callServerTool({ name, arguments: args }, { timeout: 30_000 })) as ToolText
  if (r.isError) throw new Error(textOf(r) || 'Something went wrong.')
  return (r.structuredContent ?? JSON.parse(textOf(r))) as T
}

/** Tries again after a short wait, for the moment a phone changes network. */
export async function insist<T>(run: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run()
    } catch (error) {
      if (i >= tries) throw error
      await new Promise((r) => setTimeout(r, 600 * 2 ** i))
    }
  }
}

/** Puts words in the chat as the student. False when the chat did not take them, so we can show them to copy. */
export async function say(text: string): Promise<boolean> {
  try {
    const r = await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] })
    return !r.isError
  } catch {
    return false
  }
}

/** Quietly keeps the teacher informed. Not every chat passes this on, and nothing depends on it. */
export function tell(text: string): void {
  app.updateModelContext({ content: [{ type: 'text', text }] }).catch(() => undefined)
}

export async function fullscreen(on: boolean): Promise<boolean> {
  try {
    return (await app.requestDisplayMode({ mode: on ? 'fullscreen' : 'inline' })).mode === (on ? 'fullscreen' : 'inline')
  } catch {
    return false
  }
}

function dress(c: McpUiHostContext | undefined): void {
  if (!c) return
  if (c.theme) applyDocumentTheme(c.theme)
  if (c.styles?.variables) applyHostStyleVariables(c.styles.variables)
  if (c.styles?.css?.fonts) applyHostFonts(c.styles.css.fonts)
  if (c.safeAreaInsets) for (const [side, px] of Object.entries(c.safeAreaInsets)) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`)
}

/** Handlers go on before connecting, because the first result can arrive straight away. */
export async function connect(onResult: (r: ToolText) => void, onContext: (c: McpUiHostContext) => void = () => undefined): Promise<void> {
  app.ontoolresult = (r) => onResult(r as ToolText)
  app.onhostcontextchanged = (c) => { dress(c); onContext(c) }
  await app.connect()
  const c = app.getHostContext()
  dress(c)
  if (c) onContext(c)
}
