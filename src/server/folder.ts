/**
 * The student's own folder, with one part for each course: materials (their files) and saved (cheat sheets and lessons they keep).
 * Only on their own computer and only after they said yes. Nothing of theirs is ever overwritten, moved or deleted.
 */
import { constants } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import type { ReadFile } from '../shared/material.ts'
import { allowed, COURSE_FILES, openPaths } from './open-files.ts'
import { Problem } from './room.ts'

type Saved = { root?: string; /** They were asked, or said no. */ asked?: boolean; /** Course to folder name. */ dirs: Record<string, string>; /** Files already read, by path, with size and time. */ seen: Record<string, string>; /** What each of them is saved as in ProfX. */ ids: Record<string, string>; /** Pages written, by lesson. */ pages: Record<string, { name: string; sign: string }>; /** Added before they answered. */ pending: { course: string; path: string }[] }

const MOST_COPIED = 200_000_000
const AT_ONCE = 10
const inside = (root: string, path: string) => { const r = relative(root, path); return !!r && !r.startsWith('..') && resolve(root, r) === resolve(path) }
const sign = async (path: string) => { const s = await stat(path); return `${s.size}:${Math.round(s.mtimeMs)}` }

/** A name every system accepts. A course can be called anything, so it never decides where a file goes. */
export function safeName(name: string): string {
  const s = name.normalize('NFC').replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/^[. ]+|[. ]+$/g, '')
  return !s || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? `Course ${s}`.trim() : s
}

/** `home` is where ProfX keeps its own data. */
export function courseFolders(home: string) {
  const file = join(home, 'folder.json')
  /** Their no has a file of its own, so nothing another chat writes can undo it. */
  const off = join(home, 'folder-off')
  const refused = () => stat(off).then(() => true, () => false)
  const load = async (): Promise<Saved> => ({ dirs: {}, seen: {}, ids: {}, pages: {}, pending: [], ...(await readFile(file, 'utf8').then((t) => JSON.parse(t) as Partial<Saved>).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT' || e instanceof SyntaxError) return {}; throw e })) })
  const keep = async (s: Saved) => { const next = `${file}.${process.pid}`; await writeFile(next, JSON.stringify(s), { mode: 0o600 }); await rename(next, file) }
  /** Copying can take a while and their answer may come meanwhile, here or in another chat. Only what this call found is added to it. */
  const merge = async (s: Saved) => { const now = await load(); await keep({ ...now, dirs: { ...now.dirs, ...s.dirs }, seen: { ...now.seen, ...s.seen }, ids: { ...now.ids, ...s.ids }, pages: { ...now.pages, ...s.pages } }) }
  let last: Promise<unknown> = Promise.resolve()
  /** One at a time. */
  const turn = <A extends unknown[], R>(run: (...a: A) => Promise<R>) => (...a: A): Promise<R> => { const mine = last.then(() => run(...a)); last = mine.catch(() => undefined); return mine }
  /** Checked at every use: a link put in its place later could lead anywhere. */
  const rootOf = async (s: Saved) => (s.root && !(await refused()) ? allowed(s.root) : undefined)

  async function dir(s: Saved, root: string, course: string, part: 'materials' | 'saved', make: boolean): Promise<string | undefined> {
    if (!Object.hasOwn(s.dirs, course)) {
      const base = safeName(course)
      const taken = new Set(Object.values(s.dirs).map((d) => d.toLowerCase()))
      let name = base
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`
      s.dirs[course] = name
    }
    const path = join(root, s.dirs[course]!, part)
    const course_ = dirname(path)
    // Each level is checked before the next is made, so nothing is created behind a link.
    for (const level of [course_, path]) {
      if (make) await mkdir(level).catch(() => undefined)
      const real = await allowed(level)
      if (!real || !inside(root, real) || !(await stat(real)).isDirectory()) return undefined
    }
    return path
  }

  async function copy(s: Saved, root: string, course: string, paths: string[], id: Record<string, string> = {}): Promise<string[]> {
    const notes: string[] = []
    const to = await dir(s, root, course, 'materials', true)
    if (!to) return ['Their course folder could not be used, so nothing was copied there.']
    for (const path of paths) {
      try {
        const real = await allowed(path)
        if (!real || !COURSE_FILES.has(extname(real).toLowerCase())) continue
        if (inside(root, real)) { s.seen[real] = await sign(real); if (id[path]) s.ids[real] = id[path]; continue }
        if ((await stat(real)).size > MOST_COPIED) { notes.push(`"${basename(real)}" is very large, so it was not copied.`); continue }
        const [ext, bytes] = [extname(real), await readFile(real)]
        // Another file can have the same name, such as week1.pdf from the lab and from the lecture.
        for (let n = 1; ; n++) {
          const target = join(to, n === 1 ? basename(real) : `${basename(real, ext)} (${n})${ext}`)
          if (await copyFile(real, target, constants.COPYFILE_EXCL).then(() => true, (e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST' || n > 99) throw e; return false })) {
            s.seen[target] = await sign(target)
            if (id[path]) s.ids[target] = id[path]
            break
          }
          if ((await readFile(target).catch(() => undefined))?.equals(bytes)) break
        }
      } catch {
        notes.push(`"${basename(path)}" could not be copied.`)
      }
    }
    return notes
  }

  return {
    /** Yes: makes the folder and brings in what was added before they answered. */
    allow: turn(async (where: string | undefined, courses: string[]): Promise<{ root: string; notes: string[] }> => {
      const s = await load()
      const wanted = resolve(where?.trim().replace(/^~(?=$|[\\/])/, homedir()) ?? s.root ?? join(homedir(), 'ProfX'))
      if (/^[\\/]{2}/.test(where?.trim() ?? '')) throw new Problem('That is on another computer. Choose a folder inside their home folder.')
      const root = (await allowed(dirname(wanted))) ?? (dirname(wanted) === resolve(homedir()) ? dirname(wanted) : undefined)
      if (!root || basename(wanted).startsWith('.') || basename(wanted) === 'AppData') throw new Problem('That place cannot be used. Choose a folder inside their home folder, where the folder above it already exists.')
      await mkdir(wanted).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw new Problem('That folder could not be made there.') })
      const real = await allowed(wanted)
      if (!real || !(await stat(real)).isDirectory()) throw new Problem('That place cannot be used. Choose a folder inside their home folder.')
      if (s.root && s.root !== real) Object.assign(s, { dirs: {}, seen: {}, ids: {}, pages: {} })
      Object.assign(s, { root: real, asked: true })
      const notes: string[] = []
      for (const course of courses) if (!(await dir(s, real, course, 'materials', true))) notes.push(`There is no folder for "${course}": something else with that name is in the way.`)
      for (const [course, list] of Map.groupBy(s.pending, (p) => p.course)) notes.push(...(await copy(s, real, course, list.map((p) => p.path))))
      s.pending = []
      await keep(s)
      await rm(off, { force: true })
      return { root: real, notes }
    }),
    /** No: nothing more is written, and what is there stays. */
    refuse: turn(async (): Promise<void> => { await writeFile(off, ''); await keep({ ...(await load()), asked: true, pending: [] }) }),
    /** After files were added. Copies them, or says once that a folder is possible. */
    added: turn(async (course: string, paths: string[], ids: string[] = []): Promise<string[]> => {
      const s = await load()
      if (course === 'General' || (await refused())) return []
      if (!s.root) {
        s.pending = [...s.pending, ...paths.map((path) => ({ course, path }))].slice(-200)
        const first = !s.asked
        s.asked = true
        await keep(s)
        return first ? [`Ask once, in one sentence: shall ProfX keep a folder on their computer with one part for each course, ${join(homedir(), 'ProfX')}, with copies of these files and the sheets and lessons they keep? Call course_folder with their answer.`] : []
      }
      const root = await rootOf(s)
      if (!root) return [`Their ProfX folder is not at ${s.root} any more, so nothing was copied. Everything is still saved in ProfX. If they moved it, call course_folder with the new place.`]
      const notes = await copy(s, root, course, paths, Object.fromEntries(paths.map((p, i) => [p, ids[i] ?? ''])))
      await merge(s)
      return [...notes, `The other copies are in ${join(root, s.dirs[course]!, 'materials')}.`.replace(/^The other copies/, notes.length ? 'The other copies' : 'Copies')]
    }),
    /** Files the student put in the course folder themselves since last time. */
    arrived: turn(async (course: string): Promise<{ files: ReadFile[]; /** For each file, what an earlier version of it was saved as. */ was: (string | undefined)[]; notes: string[]; done: (ids: (string | undefined)[]) => Promise<void> }> => {
      const none = { files: [], was: [], notes: [], done: async () => undefined }
      const s = await load()
      const root = await rootOf(s)
      const from = root && course !== 'General' ? await dir(s, root, course, 'materials', false) : undefined
      if (!from) return none
      const fresh: [string, string][] = []
      for (const e of await readdir(from, { withFileTypes: true })) {
        const path = join(from, e.name)
        // A file that is still being written changes again, so it waits for the next time.
        if (!e.isFile() || e.name.startsWith('.') || e.name.startsWith('~$') || !COURSE_FILES.has(extname(e.name).toLowerCase())) continue
        if (Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? 0) < 3000) continue
        const now = await sign(path).catch(() => undefined)
        if (now && s.seen[path] !== now) fresh.push([path, now])
      }
      if (!fresh.length) return none
      const taken = fresh.slice(0, AT_ONCE)
      const { files, notes, from: read } = await openPaths(taken.map(([p]) => p))
      if (fresh.length > taken.length) notes.push(`${fresh.length - taken.length} more new files are in their folder. They are read next time.`)
      return { files, notes, was: read.map((p) => s.ids[p]), done: turn(async (ids) => { await merge({ ...s, seen: Object.fromEntries(taken), ids: Object.fromEntries(read.flatMap((p, i) => (ids[i] ? [[p, ids[i]]] : []))) }) }) }
    }),
    /** Writes a page to read or print. A page the student changed is left alone and the new one goes next to it. */
    save: turn(async (course: string, lesson: string, title: string, html: string): Promise<string | undefined> => {
      const s = await load()
      const root = await rootOf(s)
      const to = root && course !== 'General' ? await dir(s, root, course, 'saved', true) : undefined
      if (!to) return undefined
      const old = s.pages[lesson]
      const mine = old && (await sign(join(to, old.name)).catch(() => '')) === old.sign ? old.name : undefined
      if (mine) await writeFile(join(to, mine), html)
      const base = safeName(title).replace(/^Course(?= |$)/, 'Page')
      let name = mine ?? `${base}.html`
      for (let n = 2; !mine; n++) {
        try { await writeFile(join(to, name), html, { flag: 'wx' }); break } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || n > 99) throw error
          name = `${base} (${n}).html`
        }
      }
      s.pages[lesson] = { name, sign: await sign(join(to, name)) }
      await merge(s)
      return join(to, name)
    }),
  }
}
export type Folders = ReturnType<typeof courseFolders>
