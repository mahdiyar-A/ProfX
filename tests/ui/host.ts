/** A stand-in for the chat: same sandbox, same blocked network, real server behind it. */
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const ask = new URLSearchParams(location.search)
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src 'none'; connect-src 'none'; worker-src 'none'; form-action 'none'"
const log = ((window as any).chat = { messages: [] as string[], context: [] as string[], files: [] as { name: string; text: string }[], mode: 'inline', failing: false })

const client = new Client({ name: 'host', version: '1' })
await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', location.origin)))
const again = ask.get('again')
const { tool, args } = again ? { tool: 'show', args: {} as any } : await (await fetch(`/open?lesson=${ask.get('lesson') ?? 'full'}${ask.get('goes') === null ? '' : '&goes'}`)).json()
const result = (again ? { content: [], structuredContent: { lesson: again, ...(ask.get('card') && { card: ask.get('card') }) } } : await client.callTool({ name: tool, arguments: args })) as any
;(window as any).client = client
;(window as any).student = args.student
;(window as any).result = result
const uri = tool === 'add_files' ? 'ui://profx/files.html' : 'ui://profx/lesson.html'
const html = ((await client.readResource({ uri })).contents[0] as { text: string }).text

const frame = document.querySelector('iframe')!
const theme = (ask.get('theme') ?? 'light') as 'light' | 'dark'
document.documentElement.style.colorScheme = theme
document.documentElement.style.background = theme === 'dark' ? '#262624' : '#fff'
const bridge = new AppBridge(null, { name: 'test chat', version: '1' }, { serverTools: {}, ...(ask.get('nofiles') === null && { downloadFile: {} }), message: { text: {} }, updateModelContext: { text: {} } } as any, { hostContext: { theme, displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] } } as any)
bridge.oncalltool = async (p: any) => { if (log.failing) throw new Error('offline'); const r = (await client.callTool(p)) as any; /* On their own computer the list carries ids. */ if (ask.get('mine')) for (const l of r.structuredContent?.shelf ?? []) l.id = ask.get('mine'); return r }
bridge.onmessage = async (p: any) => { log.messages.push(p.content.map((c: any) => c.text).join('')); return {} }
bridge.onupdatemodelcontext = async (p: any) => { log.context.push(p.content?.map((c: any) => c.text).join('')); return {} }
bridge.ondownloadfile = async (p: any) => { log.files.push(...p.contents.map((c: any) => ({ name: decodeURIComponent(c.resource.uri.split('/').pop()), text: c.resource.text }))); return {} }
bridge.onrequestdisplaymode = async (p: any) => { log.mode = p.mode; bridge.setHostContext({ theme, displayMode: p.mode } as any); if (p.mode === 'fullscreen') frame.style.height = '100vh'; return { mode: p.mode } }
bridge.onsizechange = (p: any) => { if (p.height) frame.style.height = `${p.height}px` }
// Some chats pass on only the text. `drop` tests that.
bridge.oninitialized = () => { if (ask.get('silent') === null) void bridge.sendToolResult(ask.get('drop') === null ? result : { content: result.content }) }
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!))
// Some chats give a card a place to keep things.
if (ask.get('same') !== null) frame.sandbox.add('allow-same-origin')
frame.srcdoc = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${CSP}">`)
