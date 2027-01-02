/** Starts ProfX. `--stdio` runs it on the student's own computer; otherwise it is the hosted server. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { startHttp } from './http.ts'
import { newCode, Room } from './room.ts'
import { openStore } from './store.ts'
import { buildServer } from './tools.ts'
import { courseFolders } from './folder.ts'
import { openPaths } from './open-files.ts'

const here = dirname(fileURLToPath(import.meta.url))
const screen = (name: string) => {
  const file = [join(here, 'screens', `${name}.html`), join(here, '../../dist/screens', `${name}.html`)].find(existsSync)
  if (!file) throw new Error(`The ${name} screen is not built. Run: npm run build`)
  return readFileSync(file, 'utf8')
}
const screens = () => ({ lesson: screen('lesson'), files: screen('files') })
const home = process.env.PROFX_HOME ?? join(homedir(), '.profx')
const db = () => {
  mkdirSync(home, { recursive: true })
  return join(home, 'profx.db')
}

if (process.argv.includes('--hello')) {
  // Runs at the start of every chat on their computer, so it reads one line and never gets in the way.
  try {
    const keep = join(home, 'student')
    if (existsSync(keep) && existsSync(join(home, 'profx.db'))) {
      const store = await openStore(undefined, join(home, 'profx.db'))
      const line = await (await Room.start(store, readFileSync(keep, 'utf8').trim())).lastTime()
      if (line) console.log(line)
      await store.close()
    }
  } catch { /* `resume` still works */ }
} else if (process.argv.includes('--stdio')) {
  // Standard output carries the protocol, so nothing else may be printed there.
  console.log = console.error
  const store = await openStore(undefined, db())
  const keep = join(home, 'student')
  if (!existsSync(keep)) writeFileSync(keep, newCode(), { mode: 0o600 })
  const code = readFileSync(keep, 'utf8').trim()
  // The first start has a code but no record yet.
  await Room.start(store, code)
  const folders = courseFolders(home)
  const pages = screens()
  serveStdio(() => buildServer({ store, screens: pages, local: { code, open: openPaths, folders } }))
} else {
  const store = await openStore(process.env.DATABASE_URL, db())
  const port = Number(process.env.PORT ?? 3000)
  const publicUrl = process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL
  await startHttp({ store, screens: screens() }, { port, ...(publicUrl && { publicUrl }) })
  console.log(`ProfX is ready at ${publicUrl ?? `http://localhost:${port}`}/mcp`)
  const tidy = () => store.expire(new Date(Date.now() - 120 * 86_400_000).toISOString()).catch((e: unknown) => console.error('clean-up failed:', e))
  void tidy()
  setInterval(tidy, 86_400_000).unref()
}
