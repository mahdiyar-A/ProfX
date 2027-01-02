/** Opens files and folders the student named on their own computer. Never used by the hosted server. */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { readdir, readFile as readBytes, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import './pdf-shapes.ts'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import type { ReadFile } from '../shared/material.ts'
import { readFile, type PdfLib } from '../shared/read-file.ts'

// The packaged server is one file, so pdf.js cannot look for its worker next to it.
;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfWorker

/** Turned into text in the background, so they are only named here and never loaded whole. */
export const RECORDINGS = ['.mp3', '.m4a', '.wav', '.aac', '.ogg', '.opus', '.flac', '.mp4', '.webm']
export const COURSE_FILES = new Set([...RECORDINGS, '.vtt', '.srt', '.pdf', '.pptx', '.docx', '.md', '.markdown', '.txt', '.csv', '.ipynb', '.html', '.py', '.java', '.c', '.h', '.cpp', '.js', '.ts', '.sql', '.r', '.hs', '.s', '.asm', '.tex'])
const MAX_FILES = 60
/** Slide decks full of video are huge, but only their words are opened. */
const MOST_BYTES = 1_000_000_000

/** Documents only, inside the home folder, nothing hidden. A chat model asks for these paths, so they are not trusted. */
export async function allowed(path: string): Promise<string | undefined> {
  // A network path would send this computer's sign-in to whoever owns the address, so it is refused before it is touched.
  if (/^[\\/]{2}/.test(path.trim())) return undefined
  const real = await realpath(resolve(path)).catch(() => undefined)
  if (!real) return undefined
  const inside = relative(await realpath(homedir()), real)
  return inside && !inside.startsWith('..') && !isAbsolute(inside) && !inside.split(sep).some((p) => p.startsWith('.') || p === 'AppData' || p === 'node_modules') ? real : undefined
}

async function collect(path: string, found: string[], depth = 0): Promise<void> {
  if (found.length > MAX_FILES || depth > 4) return
  const info = await stat(path)
  if (info.isFile()) {
    if (COURSE_FILES.has(extname(path).toLowerCase())) found.push(path)
    return
  }
  const entries = await readdir(path, { withFileTypes: true })
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue
    if (e.isDirectory() || e.isFile()) await collect(join(path, e.name), found, depth + 1)
  }
}

export async function openPaths(paths: string[]): Promise<{ files: ReadFile[]; notes: string[]; /** Where each file is, in the same order. */ from: string[] }> {
  const notes: string[] = []
  const found: string[] = []
  for (const path of paths) {
    const real = await allowed(path)
    if (!real) notes.push(`"${path}" could not be opened. It must exist, in a normal folder of their own such as Downloads or Documents, not a system or hidden one. Ask where it is, or ask them to move it there.`)
    else await collect(real, found).catch(() => notes.push(`"${path}" could not be read.`))
  }
  const list = [...new Set(found)]
  if (!list.length && !notes.length) notes.push('There were no course files there (PDF, PowerPoint, Word, Markdown, text, notebooks, code, recordings or transcripts).')
  if (list.length > MAX_FILES) notes.push(`Only the first ${MAX_FILES} files were read. Add a smaller folder for the rest.`)
  const files: ReadFile[] = []
  const from: string[] = []
  // One locked file, or one that is only in the cloud, must not stop the others.
  for (const path of list.slice(0, MAX_FILES)) try {
    if (RECORDINGS.includes(extname(path).toLowerCase())) {
      // The sound itself is its name in ProfX, so the same recording is written once wherever it lies.
      const hash = createHash('sha256')
      await pipeline(createReadStream(path), hash)
      files.push({ name: basename(path), kind: 'recording', pages: [], warnings: [], id: hash.digest('hex').slice(0, 24), recording: { path, upTo: 0, state: 'waiting' } })
      from.push(path)
      continue
    }
    const { size } = await stat(path)
    files.push(size > MOST_BYTES ? { name: basename(path), kind: 'other', pages: [], warnings: ['too_large'] } : await readFile(basename(path), new Uint8Array(await readBytes(path)), pdf as unknown as PdfLib, MOST_BYTES))
    from.push(path)
  } catch {
    notes.push(`"${basename(path)}" could not be read. It may be open in another program or only in the cloud.`)
  }
  return { files, notes, from }
}
