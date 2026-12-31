/** The hosted server: one address that Claude, ChatGPT and other chats connect to. */
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { buildServer, type Setup } from './tools.ts'

const BODY = 4_000_000
// Chats call from a few shared addresses, so one address can be many students.
const PER_MINUTE = 1200

/** A bucket per caller that refills over a minute. */
export function limiter(perMinute: number, now: () => number = Date.now) {
  const buckets = new Map<string, { left: number; at: number }>()
  return (who: string): boolean => {
    const t = now()
    const b = buckets.get(who) ?? { left: perMinute, at: t }
    b.left = Math.min(perMinute, b.left + ((t - b.at) / 60_000) * perMinute)
    b.at = t
    const ok = b.left >= 1
    if (ok) b.left--
    buckets.set(who, b)
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (t - v.at > 60_000) buckets.delete(k)
    return ok
  }
}

/** Claude gives each server its own screen address, worked out from the server's own. */
export const screenDomain = (url: string) => `${createHash('sha256').update(url).digest('hex').slice(0, 32)}.claudemcpcontent.com`

function caller(req: IncomingMessage, behindProxy: boolean): string {
  // The last entry is the one our own proxy added. Earlier ones can be made up by the caller.
  if (process.env.RENDER && req.headers['cf-connecting-ip']) return String(req.headers['cf-connecting-ip'])
  const forwarded = behindProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : ''
  return forwarded || req.socket.remoteAddress || 'unknown'
}

/** Reads the whole request, or nothing if it is too big. */
async function bodyOf(req: IncomingMessage): Promise<Buffer | undefined> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length
    if (size > BODY) return undefined
    parts.push(part)
  }
  return Buffer.concat(parts)
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.writeHead(response.status, Object.fromEntries(response.headers))
  if (!response.body) return void res.end()
  const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
  res.on('close', () => body.destroy())
  body.on('error', () => res.destroy())
  body.pipe(res)
}

export function startHttp(setup: Setup, options: { port: number; publicUrl?: string; host?: string; perMinute?: number }): Promise<Server> {
  const domain = options.publicUrl ? screenDomain(`${options.publicUrl.replace(/\/$/, '')}/mcp`) : undefined
  const handler = createMcpHandler(() => buildServer({ ...setup, ...(domain && { domain }) }), { maxRequestBodySize: BODY, onerror: (e) => console.error('request failed:', e.message) })
  const allow = limiter(options.perMinute ?? PER_MINUTE)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', 'access-control-allow-headers': 'content-type, accept, mcp-session-id, mcp-protocol-version, mcp-method, mcp-name, last-event-id', 'access-control-expose-headers': 'mcp-session-id' }

  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v)
    const path = (req.url ?? '/').split('?')[0]
    if (req.method === 'OPTIONS') return void res.writeHead(204).end()
    if (path === '/health') return void res.writeHead(200, { 'content-type': 'text/plain' }).end('ok')
    if (path !== '/mcp') return void res.writeHead(404, { 'content-type': 'text/plain' }).end('ProfX is a plugin. Add this address plus /mcp to your chat as a connector.')
    if (!allow(caller(req, !!options.publicUrl))) return void res.writeHead(429, { 'content-type': 'text/plain', 'retry-after': '20' }).end('Too many requests. Wait a moment.')
    if (Number(req.headers['content-length'] ?? 0) > BODY) return void res.writeHead(413).end()
    try {
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
      const stop = new AbortController()
      res.on('close', () => stop.abort())
      const body = req.method === 'GET' || req.method === 'HEAD' ? Buffer.alloc(0) : await bodyOf(req)
      if (!body) return void res.writeHead(413, { connection: 'close' }).end()
      // Many messages in one request would slip past the limit above.
      if (body.subarray(0, 100).toString().trimStart().startsWith('[')) return void res.writeHead(400, { 'content-type': 'text/plain' }).end('Send one message per request.')
      const request = new Request('http://localhost/mcp', { method: req.method ?? 'POST', headers, signal: stop.signal, ...(body.length && { body: new Uint8Array(body) }) })
      await send(res, await handler.fetch(request))
    } catch (error) {
      console.error('request failed:', error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  return new Promise((done) => server.listen(options.port, options.host ?? '0.0.0.0', () => done(server)))
}
