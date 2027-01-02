/**
 * Puts the built server into the plugin and makes the files people install.
 *   npm run package                         plugin and desktop extension that run on this computer
 *   npm run package -- https://host/mcp     also a plugin that uses the hosted server, for chats in the browser and on phones
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { zipSync } from 'fflate'

const files = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
const pack = (dir, change = {}) => Object.fromEntries(files(dir).map((f) => [relative(dir, f).replaceAll('\\', '/'), readFileSync(f)]).concat(Object.entries(change).map(([name, text]) => [name, Buffer.from(text)])))
const json = (value) => `${JSON.stringify(value, null, 2)}\n`

rmSync('plugin/server', { recursive: true, force: true })
mkdirSync('plugin/server/screens', { recursive: true })
cpSync('dist/profx.js', 'plugin/server/profx.js')
cpSync('dist/screens', 'plugin/server/screens', { recursive: true })
cpSync('vendor/heart/data', 'plugin/server/voice', { recursive: true })
// The server is an ES module, wherever it is unpacked.
writeFileSync('plugin/server/package.json', json({ type: 'module' }))

// The bundles drop most licence texts, and the licences ask that they come along.
const licences = Object.entries(JSON.parse(readFileSync('package-lock.json', 'utf8')).packages).filter(([path, p]) => path && !p.dev && existsSync(path)).map(([path, p]) => {
  const texts = readdirSync(path).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f)).map((f) => readFileSync(join(path, f), 'utf8').trim())
  return `${path.split('node_modules/').at(-1)} ${p.version} (${p.license ?? 'see below'})\n\n${texts.join('\n\n')}`
})
writeFileSync('plugin/server/NOTICES.txt', `ProfX includes or downloads the work of others, under their own licences.

Downloaded onto the student's computer, only after their yes, to turn recordings into text. Not included in ProfX:
- Parakeet Redux, a speech model by Moondream, made from Parakeet TDT 0.6B v3 by NVIDIA and converted for sherpa-onnx. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
- sherpa-onnx. Apache-2.0, https://github.com/k2-fsa/sherpa-onnx
- FFmpeg, run as a program of its own. GPL-3.0, https://ffmpeg.org, built by https://github.com/eugeneware/ffmpeg-static

Included:

Heart, the voice that reads aloud, from mesm-tts

${['NOTICE', 'LICENSE'].map((f) => readFileSync(join('vendor/heart', f), 'utf8').trim()).join('\n\n')}

---

${licences.join('\n\n---\n\n')}
`)

// The bundle can fail to start even when every test passes on the source, so the packaged server has to answer once.
const hello = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'package', version: '1' } } }
const home = mkdtempSync(join(tmpdir(), 'profx-package-'))
const answer = execFileSync('node', ['plugin/server/profx.js', '--stdio'], { input: `${JSON.stringify(hello)}\n`, env: { ...process.env, PROFX_HOME: home }, timeout: 20_000, encoding: 'utf8' })
if (!answer.includes('"serverInfo"')) throw new Error('The packaged server did not answer.')

// The line at the start of a chat runs everywhere, so with nothing saved it has to be silent.
if (execFileSync('node', ['plugin/server/profx.js', '--hello'], { env: { ...process.env, PROFX_HOME: home }, timeout: 20_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) throw new Error('The start line is not silent for a new student.')

const about = JSON.parse(readFileSync('plugin/.claude-plugin/plugin.json', 'utf8'))
rmSync('release', { recursive: true, force: true })
mkdirSync('release', { recursive: true })
writeFileSync('release/profx-plugin.zip', zipSync(pack('plugin')))

const extension = {
  manifest_version: '0.3', name: about.name, display_name: 'ProfX', version: about.version, description: about.description, author: about.author, license: about.license,
  server: { type: 'node', entry_point: 'server/profx.js', mcp_config: { command: 'node', args: ['${__dirname}/server/profx.js', '--stdio'], env: {} } },
  compatibility: { runtimes: { node: '>=22.13.0' } },
}
const server = Object.fromEntries(Object.entries(pack('plugin')).filter(([name]) => name.startsWith('server/')))
writeFileSync('release/profx.mcpb', zipSync({ 'manifest.json': Buffer.from(json(extension)), ...server }))

const url = process.argv[2]
if (url) {
  const hosted = Object.fromEntries(Object.entries(pack('plugin', { '.mcp.json': json({ mcpServers: { profx: { type: 'http', url } } }) })).filter(([name]) => !name.startsWith('server/') && !name.startsWith('hooks/')))
  writeFileSync('release/profx-plugin-hosted.zip', zipSync(hosted))
}
console.log(readdirSync('release').map((f) => `release/${f}`).join('\n'))
