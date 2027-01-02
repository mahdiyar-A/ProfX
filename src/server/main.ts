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
import { hear } from './hear.ts'
import { recordings, speechEar } from './recordings.ts'
import { partsFor, speechKit } from './speech-kit.ts'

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
} else if (process.argv[2] === '--hear') {
  // A second process that only writes one recording. It ends when the ProfX that started it is gone.
  process.stdin.resume().on('error', () => process.exit()).on('close', () => process.exit())
  await hear(process.argv[3]!, process.argv[4]!, Number(process.argv[5]), (h) => { process.stdout.write(`${JSON.stringify(h)}\n`) }, process.argv[6]?.split('/').filter(Boolean))
  process.stdin.destroy()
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
  const parts = partsFor()
  const kit = parts && speechKit(home, parts)
  const spoken = recordings({ home, store, code, kit, ear: speechEar(kit?.dir ?? '') })
  serveStdio(() => buildServer({ store, screens: pages, local: { code, open: openPaths, folders, recordings: spoken } }))
  // What was not finished last time goes on.
  spoken.wake()
  process.stdin.on('end', spoken.close)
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
