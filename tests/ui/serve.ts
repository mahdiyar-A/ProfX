/** Serves the test chat and the real ProfX server from one address. */
import { readFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { build } from 'esbuild'
import { startHttp } from '../../src/server/http.ts'
import { Room } from '../../src/server/room.ts'
import { sqliteStore } from '../../src/server/store.ts'
import { LESSONS } from './lessons.ts'

const store = sqliteStore(process.env.PROFX_DB ?? ':memory:')
const screens = { lesson: readFileSync('dist/screens/lesson.html', 'utf8'), files: readFileSync('dist/screens/files.html', 'utf8') }
await startHttp({ store, screens }, { port: Number(process.env.PORT ?? 4310) + 1, host: '127.0.0.1', perMinute: 100_000 })
const host = (await build({ entryPoints: ['tests/ui/host.ts'], bundle: true, format: 'esm', write: false })).outputFiles[0]!.text
const page = readFileSync('tests/ui/host.html', 'utf8').replace(/<script.*<\/script>/, () => `<script type="module" src="/host.js"></script>`)

createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://x')
  if (url.pathname === '/mcp') return void req.pipe(request({ port: Number(process.env.PORT ?? 4310) + 1, host: '127.0.0.1', agent: false, path: '/mcp', method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res) }).on('error', () => res.destroy()))
  if (url.pathname === '/host.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(host)
  if (url.pathname === '/open') {
    const name = url.searchParams.get('lesson')!
    const student = (await Room.open(store, undefined)).code
    const body = name === 'files' ? { tool: 'add_files', args: { student, course: 'Networks' } } : { tool: 'teach', args: { student, course: 'Test', ...(url.searchParams.get('goes') === null && { more: false }), ...LESSONS[name] } }
    return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  }
  res.writeHead(200, { 'content-type': 'text/html' }).end(page)
}).listen(Number(process.env.PORT ?? 4310), '127.0.0.1', () => console.log('ready'))
