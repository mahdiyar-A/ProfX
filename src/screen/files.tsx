/** The files screen. Reads files here, in the chat, and sends only their words and small page pictures. */
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import { clock, type ReadFile, type Warning } from '../shared/material.ts'
import { LIMITS, readFile, type PdfLib } from '../shared/read-file.ts'
import { call, connect, insist, read, say } from './host.ts'
import './theme.css'

// Chats block background workers, so pdf.js runs right here.
;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfWorker

type Row = { key: string; name: string; state: 'waiting' | 'reading' | 'saved' | 'problem'; text: string }
type Saved = { file: string; name: string; pages: number; note?: string }
const TYPES = '.pdf,.pptx,.docx,.md,.txt,.csv,.ipynb,.vtt,.srt,.html,.py,.java,.c,.h,.cpp,.js,.ts,.sql,.r,.hs,.s,.asm,.tex'
const PROBLEM: Partial<Record<Warning, string>> = {
  no_text: 'This is a picture of text. Attach it to the chat and your teacher reads it there.',
  empty: 'This file is empty.',
  unreadable: 'This file is locked, damaged or of a type that cannot be read.',
  too_large: 'This file is too large.',
  no_speech: 'No words were found in this transcript.',
}
const SOUND = /\.(mp3|m4a|wav|aac|ogg|opus|flac|mp4|webm)$/i
const MOST = 40
const PICTURES = { pages: 60, bytes: 5_000_000, width: 900 }

/** A whole textbook is too big for one message with the place of every line, so it goes without. The words stay. */
async function send(upload: string, course: string, file: ReadFile): Promise<Saved> {
  const light = JSON.stringify(file.pages).length > 3_000_000 ? { ...file, pages: file.pages.map((p) => ({ ...p, lines: [] })) } : file
  return insist(() => call<Saved>('save_pages', { upload, course, file: light }), 3)
}

/** Small pictures of the pages, so a lesson can show the real page. Nice to have: a failure here changes nothing. */
async function sendPictures(upload: string, saved: Saved, file: File, stopped: () => boolean): Promise<void> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const task = pdf.getDocument({ data: bytes, useWorkerFetch: false })
  try {
    const doc = await task.promise
    let sent = 0
    for (let n = 1; n <= Math.min(doc.numPages, PICTURES.pages) && sent < PICTURES.bytes && !stopped(); n++) {
      const page = await doc.getPage(n)
      const canvas = document.createElement('canvas')
      const viewport = page.getViewport({ scale: PICTURES.width / page.getViewport({ scale: 1 }).width })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      const image = canvas.toDataURL('image/webp', 0.6)
      if (image.length < 390_000) { await call('save_page_image', { upload, file: saved.file, page: n, image }); sent += image.length }
      page.cleanup()
    }
  } finally {
    await task.destroy()
  }
}

function Files({ upload, course, needsCode }: { upload: string; course: string; needsCode: boolean }) {
  const [code, setCode] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [told, setTold] = useState<string>()
  const [asking, setAsking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const deleted = useRef(false)
  const update = (key: string, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))

  const take = async (list: File[]) => {
    if (!list.length) return
    if (busy) return setTold('Those were not added. Wait until the first files are read, then add them again.')
    setTold(list.length > MOST ? `Only ${MOST} at a time. ${list.length - MOST} were not added, so add them next.` : undefined)
    deleted.current = false
    setBusy(true)
    const jobs = list.slice(0, MOST).map((file) => ({ file, key: crypto.randomUUID() }))
    setRows((all) => [...all, ...jobs.map((j) => ({ key: j.key, name: j.file.name, state: 'waiting' as const, text: 'Waiting' }))])
    const pictures: (() => Promise<void>)[] = []
    for (const { file, key } of jobs) {
      if (SOUND.test(file.name)) { update(key, { state: 'problem', text: 'Add the transcript of this recording (.txt, .vtt or .srt), or tell your teacher where the file is on your computer.' }); continue }
      update(key, { state: 'reading', text: 'Reading' })
      try {
        const bytes = file.size > LIMITS.bytes ? new Uint8Array() : new Uint8Array(await file.arrayBuffer())
        const result: ReadFile = file.size > LIMITS.bytes ? { name: file.name, kind: 'other', pages: [], warnings: ['too_large'] } : await readFile(file.name, bytes, pdf as unknown as PdfLib)
        const problem = result.warnings.map((w) => PROBLEM[w]).find(Boolean)
        if (problem || !result.pages.length) { update(key, { state: 'problem', text: problem ?? 'No words were found in this file.' }); continue }
        const saved = await send(upload, course, result)
        update(key, { state: 'saved', text: saved.note ?? `${saved.pages} page${saved.pages === 1 ? '' : 's'}` })
        if (result.kind === 'pdf' && !saved.note) pictures.push(() => sendPictures(upload, saved, file, () => deleted.current))
      } catch (error) {
        update(key, { state: 'problem', text: error instanceof Error && error.message.length < 160 ? error.message : 'This file could not be saved. Try it again.' })
      }
    }
    setBusy(false)
    for (const p of pictures) if (!deleted.current) await p().catch(() => undefined)
  }

  const saved = rows.filter((r) => r.state === 'saved')
  const start = async () => {
    const words = `I added ${saved.length === 1 ? `"${saved[0]!.name}"` : `${saved.length} files`}${course === 'General' ? '' : ` to ${course}`}. Where do we start?`
    setTold((await say(words)) ? 'Your teacher is reading. Continue in the chat.' : `Say this in the chat: ${words}`)
  }
  const forget = async () => {
    deleted.current = true
    try {
      await call('delete_everything', { sure: true, ...(needsCode && { student: code.trim() }) })
      setRows([])
      setTold('Everything ProfX saved about you is deleted.')
      setAsking(false)
    } catch (error) {
      deleted.current = false
      setTold(error instanceof Error && error.message.length < 200 ? error.message : 'That did not work. Try again in a moment.')
    }
  }

  return (
    <main className="files" onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]) }}>
      <h1>{course === 'General' ? 'Add your material' : `Add material to ${course}`}</h1>
      <div className={over ? 'drop over' : 'drop'}>
        <button className="main" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Reading…' : rows.length ? 'Add more files' : 'Choose files'}</button>
        <p className="quiet-text">PDF, PowerPoint, Word, notes, code or a lecture transcript. Files are read here. Their words and small page pictures are saved, the files are not.</p>
        <input ref={input} type="file" multiple accept={TYPES} hidden onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = '' }} />
      </div>
      {rows.length > 0 && <ul className="file-list" aria-live="polite">{rows.map((r) => <li key={r.key} className={r.state}><span className="file-name">{r.name}</span><span className="file-state">{r.text}</span></li>)}</ul>}
      {told && <p role="status">{told}</p>}
      <div className="foot">
        {asking
          ? <div className="more-open"><p>Delete every file, lesson, note and result? This cannot be undone.</p>{needsCode && <label>Your student code, to be sure it is you <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="profx-" autoComplete="off" /></label>}<button className="soft" disabled={needsCode && !code.trim()} onClick={forget}>Delete everything</button><button className="quiet" onClick={() => setAsking(false)}>Keep it</button></div>
          : <button className="quiet" disabled={busy} onClick={() => setAsking(true)}>Delete my data</button>}
        {saved.length > 0 && !busy && !asking && <button className="main" onClick={start}>Start learning</button>}
      </div>
    </main>
  )
}

type Spoken = { id: string; name: string; upTo: number; seconds?: number; state: string }
/** How far each recording is, and a way to stop it. */
function Recordings() {
  const [now, setNow] = useState<{ loading: number | null; list: Spoken[] }>()
  useEffect(() => {
    let live = true
    const look = async () => {
      const s = await call<{ loading: number | null; list: Spoken[] }>('recording_status', {}).catch(() => undefined)
      if (!live) return
      if (s) setNow(s)
      if (!s || s.list.some((r) => r.state === 'waiting')) setTimeout(look, 4000)
    }
    void look()
    return () => { live = false }
  }, [])
  const stop = async (id: string) => { await call('stop_recording', { id }).catch(() => undefined); setNow((s) => s && { ...s, list: s.list.map((r) => (r.id === id ? { ...r, state: 'stopped' } : r)) }) }
  const words = (r: Spoken) => r.state === 'stopped' ? `Stopped at ${clock(r.upTo)}` : r.state === 'failed' ? 'Could not be finished. Your teacher can tell you why.' : now?.loading != null ? `Waiting for the download: ${now.loading}%` : r.seconds ? `${clock(r.upTo)} of ${clock(r.seconds)}` : 'Waiting'
  return (
    <main className="files">
      <h1>Your recordings</h1>
      {now && !now.list.length && <p>Everything is written. Continue in the chat.</p>}
      <ul className="file-list">{now?.list.map((r) => (
        <li key={r.id} className={r.state === 'failed' ? 'problem' : undefined}>
          <span className="file-name">{r.name}</span>
          <span className="file-state">{words(r)}{r.state === 'waiting' && <> <button className="quiet" aria-label={`Stop ${r.name}`} onClick={() => stop(r.id)}>Stop</button></>}</span>
          {r.state === 'waiting' && !!r.seconds && <progress value={r.upTo} max={r.seconds} aria-label={`How much of ${r.name} is written`} />}
        </li>
      ))}</ul>
      <p className="quiet-text">This happens on your computer. What is ready can be used already, so continue in the chat.</p>
    </main>
  )
}

function Screen() {
  const [recordings, setRecordings] = useState(false)
  const [open, setOpen] = useState<{ upload: string; course: string; needsCode: boolean }>()
  const [text, setText] = useState('One moment.')
  useEffect(() => {
    connect((r) => {
      const upload = read(r, 'upload')
      if (upload) setOpen({ upload, course: read(r, 'course') ?? 'General', needsCode: read(r, 'code') === 'needed' })
      else if (read(r, 'recordings')) setRecordings(true)
      else setText('Your files are being read. Continue in the chat.')
    }).catch(() => setText('This screen could not connect to the chat. Attach your files to the chat instead.'))
    const t = setTimeout(() => setText('The file picker did not open. Attach your files to the chat instead.'), 45_000)
    return () => clearTimeout(t)
  }, [])
  return recordings ? <Recordings /> : open ? <Files {...open} /> : <main className="message"><p>{text}</p></main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Screen /></StrictMode>)
