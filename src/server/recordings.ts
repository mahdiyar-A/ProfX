/**
 * Turns the student's recordings into text with times, on their own computer and in the background.
 * What is written is saved piece by piece, so a crash, a stop or a closed laptop only costs the last few seconds.
 */
import { execFile, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { clock, type Recording } from '../shared/material.ts'
import { LOCAL, type Heard } from './hear.ts'
import { allowed } from './open-files.ts'
import { Room, type SavedFile } from './room.ts'
import type { SpeechKit } from './speech-kit.ts'
import type { Store } from './store.ts'

/** How the sound is opened and heard. Tests put something simple here. */
export type Ear = {
  /** Its length in seconds, or nothing when it cannot be opened or has no sound. */
  length(path: string): Promise<number | undefined>
  hear(path: string, from: number, signal: AbortSignal, /** Words that may be said in it. */ words: string[]): AsyncIterable<Heard>
}

const TRIES = 3
const TRANSCRIPT = 'Ask for a transcript of it instead (.txt, .vtt or .srt): many lecture systems, such as Zoom, Teams and Panopto, can save one. add_files reads that with no download.'
const LANGUAGES = 'It knows English, French, Spanish, German and 21 other European languages. In any other language it writes nonsense, so ask for a transcript of such a lecture instead.'
const MEANWHILE = 'Do now: say in one line that it is running, then teach something that does not need it, or ask what they remember from it. Do not wait, and do not call this again for the same file: read_material shows how far it is.'

/** The real thing: a second process of this same program. */
export function speechEar(dir: string): Ear {
  return {
    length: (path) => new Promise((done) => {
      // Asked to convert nothing, it says what the file is and stops.
      execFile(join(dir, 'ffmpeg.exe'), ['-hide_banner', '-nostdin', ...LOCAL, '-i', path], { windowsHide: true, timeout: 20_000 }, (_, __, said) => {
        const time = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(said)
        done(time && /Stream #.*Audio:/.test(said) ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : undefined)
      })
    }),
    async *hear(path, from, signal, words) {
      const child = spawn(process.execPath, [process.argv[1]!, '--hear', dir, path, String(from), words.join('/')], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
      const stop = () => child.kill()
      signal.addEventListener('abort', stop)
      const gone = new Promise<string>((done) => { child.once('exit', (code, by) => done(String(by ?? code))); child.once('error', (e) => done(e.message)) })
      try {
        for await (const line of createInterface({ input: child.stdout })) yield JSON.parse(line) as Heard
        if (!signal.aborted) console.error('recordings: the speech process ended with', await gone)
      } finally {
        signal.removeEventListener('abort', stop)
        stop()
      }
    },
  }
}

type Spoken = SavedFile & { recording: Recording }
const isRecording = (f: SavedFile): f is Spoken => !!f.recording
const BROKEN = 'it could not be opened. It may be damaged, or have no sound in it.'

const minutes = (seconds: number) => { const m = Math.max(1, Math.round(seconds / 60)); return `${m} minute${m === 1 ? '' : 's'}` }

/** How far a recording is, from what is really written. */
export function howFar(f: Pick<SavedFile, 'name' | 'pageCount'> & { recording: Recording }): string {
  const { recording: r, name } = f
  const all = r.seconds ? ` of ${clock(r.seconds)}` : ''
  if (r.state === 'done') return !f.pageCount ? `"${name}" has no words in it: nobody could be heard. Say so, and ask for a better recording or a transcript.` : r.seconds && r.upTo < r.seconds - 5 ? `"${name}" is written up to ${clock(r.upTo)}${all}: the file breaks off there.` : `"${name}" is written, all ${minutes(r.upTo)} of it.`
  const ready = r.upTo ? `ready up to ${clock(r.upTo)}${all}` : `nothing${all} is ready yet`
  if (r.state === 'stopped') return `"${name}" was stopped: ${ready}. To go on, call add_files with it again.`
  if (r.state === 'failed') return `"${name}" could not be written${r.upTo ? ' to the end' : ''}: ${r.why}${r.upTo ? ` It is ${ready}.` : ''}`
  return `"${name}" is being written in the background: ${ready}.`
}

export function recordings(setup: { home: string; store: Store; code: string; /** Nothing when this computer cannot do it. */ kit: SpeechKit | undefined; ear: Ear; /** How long to wait for another chat that is already at it. */ patience?: number }) {
  const { home, store, code, kit, ear, patience = 5000 } = setup
  const folder = join(home, 'speech')
  const room = () => Room.start(store, code)
  const closing = new AbortController()
  const answer = async (): Promise<'yes' | 'no' | undefined> => { const a = await readFile(join(folder, 'answer'), 'utf8').catch(() => ''); return a === 'yes' || a === 'no' ? a : undefined }
  const all = async () => (await (await room()).files()).filter(isRecording)
  /** The one being written here. */
  let current: { id: string; stop: AbortController } | undefined
  let trouble: string | undefined
  let working = false
  let again = false

  /** Every open chat runs its own ProfX, and only one of them may write. The system lets go of this lock by itself when a process dies. */
  function lock(): (() => void) | undefined {
    mkdirSync(folder, { recursive: true })
    const db = new DatabaseSync(join(folder, 'lock.db'))
    try {
      db.exec('begin exclusive')
      return () => db.close()
    } catch {
      db.close()
      return undefined
    }
  }

  async function write(file: Spoken): Promise<void> {
    const r = await room()
    const fail = (why: string) => r.setRecording(file.id, () => ({ state: 'failed', why }))
    if (!(await allowed(file.recording.path))) return void (await fail('the file is not where it was. Ask where it is now, and add it again.'))
    const seconds = file.recording.seconds ?? (await ear.length(file.recording.path))
    if (!seconds) return void (await fail(BROKEN))
    const { words } = await r.terms(file.course)
    let now = await r.setRecording(file.id, () => ({ seconds }))
    for (let tries = 0; tries < TRIES && !closing.signal.aborted && now?.recording?.state === 'waiting'; ) {
      const stop = new AbortController()
      current = { id: file.id, stop }
      const from = now.recording.upTo
      for await (const h of ear.hear(now.recording.path, from, AbortSignal.any([stop.signal, closing.signal]), tries ? [] : words)) {
        now = h.upTo === 0 ? await fail(BROKEN) : await r.addSpeech(file.id, h.upTo, h.lines, h.end)
        // Stopped or deleted meanwhile, in this chat or another one.
        if (now?.recording?.state !== 'waiting' || (await answer()) !== 'yes') break
      }
      current = undefined
      if ((await answer()) !== 'yes') return
      now = (await r.files()).find((f) => f.id === file.id)
      // It died in the middle. It may go on from there, but not forever at the same spot.
      tries = (now?.recording?.upTo ?? 0) > from ? 0 : tries + 1
      if (tries === TRIES && now?.recording?.state === 'waiting') await fail('the speech program stopped several times at the same place. This computer may be low on memory: close other programs and add it again.')
    }
  }

  async function work(): Promise<void> {
    for (let tries = 0; kit && !closing.signal.aborted && (await answer()) === 'yes'; ) {
      const next = (await all()).find((f) => f.recording.state === 'waiting')
      if (!next && (await kit.ready())) return
      const free = lock()
      if (!free) { await sleep(patience, undefined, { signal: closing.signal, ref: false }); continue }
      try {
        if (!(await kit.ready())) {
          await kit.fetch(closing.signal)
          trouble = undefined
        } else if (next) await write(next)
        tries = 0
      } catch (error) {
        if (closing.signal.aborted) return
        console.error('recordings:', error)
        trouble = error instanceof Error ? error.message : String(error)
        if (++tries === TRIES) return
      } finally {
        free()
      }
      if (tries) await sleep(patience * tries, undefined, { signal: closing.signal, ref: false })
    }
  }

  /** Starts the work if there is any. Never waited for. */
  function wake(): void {
    again = true
    if (working) return
    working = true
    void (async () => {
      while (again) {
        again = false
        await work().catch((e: unknown) => { if (!closing.signal.aborted) console.error('recordings:', e) })
      }
      working = false
    })()
  }

  /** What to say about recordings that were just added, and what to do next. */
  async function tell(files: SavedFile[]): Promise<string> {
    const names = files.map((f) => `"${f.name}"`).join(', ')
    if (!kit) return `Not started: ${names}. ProfX cannot turn speech into text on this kind of computer. ${TRANSCRIPT}`
    const said = await answer()
    if (said === 'no') return `Not started: ${names}. They said no to the download. ${TRANSCRIPT} If they changed their mind, call speech_setup.`
    if (!said) return [
      `Not started: ${names}. Turning it into text needs a one-time download (about ${kit.megabytes} MB) that stays on their computer.`,
      'If they already said yes to a download, call speech_setup now. If they said the lecture is in a language it does not know, do not ask. Otherwise ask once, in two or three short sentences: may ProfX download that and write the recording into text? It happens on their computer, and the recording never leaves it. Add that they should only record where that is allowed. Then call speech_setup with their answer, and it starts by itself.',
      LANGUAGES,
      `If no: ${TRANSCRIPT}`,
    ].join('\n')
    if (!(await kit.ready())) return `Waiting: ${names}. The download it needs is at ${await kit.share()}%${trouble ? ` and had a problem, so it is tried again now (${trouble})` : ''}. It starts by itself after that.\n${MEANWHILE}`
    return [...files.filter(isRecording).map(howFar), files.some((f) => f.recording!.state === 'waiting') ? MEANWHILE : files.some((f) => f.recording!.state === 'done') ? 'Now call read_material.' : TRANSCRIPT].join('\n')
  }

  return {
    wake,
    /** Files that were just saved, new or again. One that had stopped goes on. */
    async added(files: SavedFile[], paths: string[]): Promise<string> {
      const r = await room()
      const now: SavedFile[] = []
      const ready = (await answer()) === 'yes' && !!(await kit?.ready())
      for (const [i, f] of files.entries()) {
        let seconds = f.recording!.seconds
        const path = paths[i]!
        const broken = ready && !seconds && !(seconds = await ear.length(path))
        now.push((await r.setRecording(f.id, (old) => (old.state === 'done' ? {} : { path, state: broken ? 'failed' : 'waiting', why: broken ? BROKEN : '', ...(seconds && { seconds }) }))) ?? f)
      }
      const text = await tell(now)
      wake()
      return text
    },
    async allow(yes: boolean): Promise<string> {
      mkdirSync(folder, { recursive: true })
      await writeFile(join(folder, 'answer'), yes ? 'yes' : 'no')
      if (!yes) {
        current?.stop.abort()
        return `Nothing is downloaded or written. What was already written stays. ${TRANSCRIPT} Do not offer the download again.`
      }
      if (!kit) return `ProfX cannot turn speech into text on this kind of computer. ${TRANSCRIPT}`
      const waiting = (await all()).filter((f) => f.recording.state === 'waiting')
      const ready = await kit.ready()
      wake()
      return [`${ready ? 'Started' : `The download has started (about ${kit.megabytes} MB)`}.`, waiting.length && `${ready ? '' : 'After it, by itself: '}${waiting.map((f) => `"${f.name}"`).join(', ')}.`, MEANWHILE].filter(Boolean).join('\n')
    },
    async stop(id: string): Promise<void> {
      await (await room()).setRecording(id, (r) => (r.state === 'waiting' ? { state: 'stopped' } : {}))
      if (current?.id === id) current.stop.abort()
    },
    /** For read_material: every recording that is not finished. */
    async open(course?: string): Promise<string[]> {
      const files = (await all()).filter((f) => f.recording.state !== 'done' && (!course || f.course === course))
      const held = files.length > 0 && (!kit || (await answer()) !== 'yes')
      const loading = !held && files.some((f) => f.recording.state === 'waiting') && !!kit && !(await kit.ready())
      return [
        ...files.map((f) => (held || loading ? `"${f.name}": ${f.recording.upTo ? `ready up to ${clock(f.recording.upTo)}` : 'nothing of it is ready yet'}.` : howFar(f))),
        ...(held ? [kit ? 'Recordings are only written after a yes to the download: speech_setup.' : TRANSCRIPT] : []),
        ...(loading ? [`The download for recordings is at ${await kit!.share()}%.${trouble && !working ? ` It stopped: ${trouble} Call speech_setup again to go on.` : ''}`] : []),
      ]
    },
    /** For the card. */
    async status() {
      const ready = !!(await kit?.ready())
      return { loading: ready || !kit || (await answer()) !== 'yes' ? null : await kit.share(), list: (await all()).filter((f) => f.recording.state !== 'done' || f.id === current?.id).slice(-20).map((f) => ({ id: f.id, name: f.name, ...f.recording, path: undefined })) }
    },
    close: () => closing.abort(),
  }
}
export type Recordings = ReturnType<typeof recordings>
