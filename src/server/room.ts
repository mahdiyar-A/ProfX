/** Everything ProfX can do for one student, on top of the store. The tools are a thin layer over this. */
import { createHash, randomBytes } from 'node:crypto'
import { checkSteps, Lesson, type Purpose, type Source, type Step } from '../shared/lesson.ts'
import { place, spokenPages, type Line, type Page, type ReadFile, type Recording, type Warning } from '../shared/material.ts'
import { instructionsInside } from '../shared/read-file.ts'
import { guessable, score, typed, type Mark } from '../shared/score.ts'
import { decide, INTENTS, minutesLeft, nextIdea, planPath, rescue, waiting, type Intent, type Mode, type Move, type MoveKind, type Situation } from './brain.ts'
import { HELP, type Help } from './help.ts'
import { plain } from '../shared/words.ts'
import { digest, fold, guessRole, type Digest } from './digest.ts'
import { daysTo, examLines, forSheet, isAbout, planToday, strength, withFindings, type Finding, type FindingInput, type Findings } from './findings.ts'
import { checkQuote, IdeaInput, keyOf, mergeIdeas, timeOf, type Idea } from './ideas.ts'
import { Conflict, type Doc, type Kind, type Store } from './store.ts'
import { alone, bestWay, calibration, falseConfidence, patterns, stateOf, studyHabits, type Attempt, type IdeaState } from './student.ts'
import { repair } from './guide.ts'
import { bare, hardWords } from './terms.ts'
import { sound } from './voice.ts'
import type { Kind as IdeaKind, SituationName } from './teaching.ts'

export type Profile = { goal?: string; language?: string; level?: Situation['level']; /** How they want this course: just explained, to read, or to learn with questions. */ mode?: Mode; likes?: string; access?: string[] }
/** Time runs per course: `until` is when this sitting ends, `deadline` is the test. */
type Times = Record<string, { until?: string; deadline?: string }>
type Student = { seen: string; /** Ideas they read to the end, kept also when the lesson itself is not. */ read?: string[]; profile: Profile; recent: (Situation['recent'][number] & { /** Came with a mark, and the idea that was marked. */ marked?: string; at: string; after?: string; said?: IdeaKind; mode?: Mode })[]; current?: string; /** Ways that did not open an idea before it was put aside. */ tried?: Record<string, MoveKind[]>; times?: Times; /** Said for one course, so it does not colour the others. '' is what they said without naming one. */ facts?: Record<string, Pick<Profile, 'goal' | 'level' | 'mode'> & { at: string }>; /** How words are said, in IPA, learned as they come up. Used in every later chat. */ sounds?: Record<string, string>; /** Words the teacher was asked about once. */ asked?: string[] }
/** Said at most once in a sitting, however long it gets. */
const ONCE: MoveKind[] = ['park_it', 'take_a_break', 'zoom_out']
const ONCE_RULES = ['time is up', 'racing', 'still racing', 'look back', 'tired, nothing new']
/** The last way this idea was explained before the question came. */
const wayTo = (lesson: Lesson, step: Step) => {
  const way = lesson.steps.slice(0, lesson.steps.findIndex((s) => s.id === step.id) + 1).findLast((s) => s.way && s.idea === step.idea)?.way
  return way ? { way } : {}
}
/** Moves older than this belong to another sitting. */
const SITTING = 6 * 3_600_000
/** Its own name first. A short second name may also be the real name of another idea. */
const byName = (ideas: readonly Idea[], key: string) => ideas.find((i) => i.id === key || keyOf(i.name) === key) ?? ideas.find((i) => i.also.some((n) => keyOf(n) === key))
export type SavedLesson = Lesson & {
  course?: string
  ideas: { id: string; name: string }[]
  /** Every card opened for this lesson, oldest first, and the step it starts with. Only the last one takes answers. */
  cards?: { id: string; from: string }[]
  cue?: Cue
  /** The student has heard how this quiz went. */
  debriefed?: boolean
  /** Questions whose answer key was wrong. They no longer count. */
  voided?: string[]
  /** Hints they opened, so leaving and coming back does not make an answer count as their own. */
  hinted?: Record<string, number>
  /** A quiz or exam handed in with questions left blank. */
  handedIn?: boolean
  /** Just explained. Any question in it is an offer, so leaving it is not passing it over. */
  light?: boolean
  /** The step they are on in something they read, or 'end'. */
  place?: string
  /** They said to keep it after finishing. */
  kept?: boolean
  /** The page with their lessons, for one course or all. On their own computer the list is read fresh each time it opens. */
  shelf?: { course?: string; /** As it was then. A page that may be shared shows only this. */ lines: Omit<LessonLine, 'id'>[] }
  /** Answers in the student's own words, waiting for the teacher. */
  waiting: { question: string; answer: string; confidence?: 1 | 2 | 3; hints: number; helped: boolean }[]
  at: string
}
export type Cue = { id: string; step?: string; frame?: number; set?: Record<string, number>; say?: string }
export type SavedFile = Omit<ReadFile, 'pages'> & { id: string; course: string; relayed: boolean; pageCount: number; images: number; at: string }
export type Note = { id: string; text: string; idea?: string; source?: Source; lesson?: string; at: string }
/** `teacher`: an answer still waits for a mark. `done`: nothing is left, so there is nothing to resume. */
export type LessonLine = { id: string; title: string; course: string; at: string; state: 'open' | 'teacher' | 'done'; answered: number; of: number; kept: boolean; sheet: boolean; /** Something to read: `answered` is then the parts they have read. */ read: boolean }
export type StateLine = { id: string; name: string } & IdeaState

/** A message the chat model can act on. Not a crash. */
export class Problem extends Error {}

const ALPHABET = '23456789abcdefghjkmnpqrstvwxyz'
export function newId(length = 20): string {
  // 240 is the largest multiple of 30 under 256, so every letter is equally likely.
  let out = ''
  while (out.length < length) for (const b of randomBytes(length * 2)) if (b < 240 && out.length < length) out += ALPHABET[b % 30]
  return out
}
export const newCode = () => `profx-${newId(20).match(/.{5}/g)!.join('-')}`
const CODE = /^profx(-[2-9a-hjkmnp-tv-z]{5}){4}$/
/** The store never sees the code itself, so a leaked database does not open anyone's progress. */
const ownerOf = (code: string) => createHash('sha256').update(code).digest('hex').slice(0, 40)

const LIMIT = { files: 80, ideas: 400, lessons: 400, lesson: 600_000, steps: 60, attempts: 5000, attemptsPerLesson: 300, lessonBytes: 60_000_000, notes: 500, findings: 60, sounds: 1000, bytes: 60_000_000, imageBytes: 400_000 }
export const SHARED = '*'

/** A visual says what kind of thing is being taught, when the teacher did not. */
const SHOWS: Record<string, IdeaKind> = { plot: 'formula', code: 'code', cells: 'procedure', steps: 'process', system: 'system', compare: 'comparison', timeline: 'history' }
function kindOf(steps: unknown[]): IdeaKind | undefined {
  for (const s of steps as { visual?: { type?: string } }[]) if (s?.visual?.type && SHOWS[s.visual.type]) return SHOWS[s.visual.type]
  return undefined
}

/** The saved file a source points at, if it is one. A page address never is. */
function namedFile(where: string, files: readonly ReadFile[]): ReadFile | undefined {
  if (where.includes('/')) return undefined
  const low = (s: string) => s.toLowerCase()
  const bare = low(where.split(/[,;:(]|\s+p(?:age|\.)?\s*\d/i)[0]!).trim()
  const stem = (s: string) => low(s).replace(/\.[a-z0-9]{1,5}$/, '')
  return files.find((f) => /\.\w+$/.test(f.name) && low(where).includes(low(f.name))) ?? files.find((f) => low(f.name) === bare || stem(f.name) === bare)
}

/** Sure and wrong costs the student most, because nothing makes them look again. */
const cost = (a: Attempt) => (a.result === 'right' ? 0 : a.result === 'partly' ? 1 : a.confidence === 3 ? 3 : 2)
const describe = (lesson: Lesson, a: Attempt) => `"${lesson.steps.flatMap((s) => [s.question, s.rescue?.question]).find((q) => q?.id === a.question)?.ask.slice(0, 160) ?? a.idea}"${a.mistake ? ` (they believe: ${a.mistake})` : ''}${a.confidence === 3 ? ', which they were certain about' : ''}`

/** They asked to read. A question that slips in is taken out, and the teacher is told. */
function onlyReading(settled: { steps: Step[]; problems: string[] }): void {
  const tests = settled.steps.filter((s) => s.question || ['predict', 'try', 'check', 'teachback'].includes(s.kind))
  if (!tests.length) return
  settled.steps = settled.steps.filter((s) => !tests.includes(s))
  settled.problems.push(`They asked to read, without questions, so ${tests.length} part${tests.length === 1 ? ' was' : 's were'} left out. Use explain, example and recap only`)
}

/** Lessons that grow slide by slide. The others are whole when they open. */
const GOES_ON: Purpose[] = ['teach', 'unstick', 'teachback', 'review']
/** Everything in it is answered, but the teacher has not closed it and they have not moved on. */
const goesOn = (l: SavedLesson, current: string | undefined) => !l.complete && !l.light && l.id === current && GOES_ON.includes(l.purpose)
const idsIn = (l: SavedLesson) => l.steps.flatMap((s) => [s.id!, s.question?.id, s.rescue?.question?.id].filter((x) => x !== undefined))

/** Questions nobody answered yet. A first guess only wakes up the topic, so it may stay open. */
function leftIn(l: SavedLesson, attempts: readonly Attempt[]) {
  if (l.handedIn || l.debriefed || l.light) return []
  return l.steps.flatMap((s) => (s.question && s.kind !== 'predict' ? [s.question] : [])).filter((q) => !l.voided?.includes(q.id!) && !l.waiting.some((w) => w.question === q.id) && !attempts.some((a) => a.lesson === l.id && a.question === q.id))
}

export class Room {
  readonly store: Store
  readonly owner: string
  readonly code: string | undefined
  readonly now: () => string
  /** A room lives for one request, and answers are needed several times in it. */
  #attempts: Promise<Attempt[]> | undefined
  private constructor(store: Store, owner: string, code: string | undefined, now: () => string) {
    this.store = store
    this.owner = owner
    this.code = code
    this.now = now
  }

  // -------------------------------------------------------------- who

  static async open(store: Store, code: string | undefined, now = () => new Date().toISOString()): Promise<Room> {
    const given = code?.trim().toLowerCase()
    if (given && !CODE.test(given)) throw new Problem('That student code is not complete. It looks like profx-xxxxx-xxxxx-xxxxx-xxxxx. Copy it exactly. For a new student, call next_step without `student`: it returns a code.')
    const use = given ?? newCode()
    const room = new Room(store, ownerOf(use), use, now)
    const student = await store.get<Student>(room.owner, 'student', room.owner)
    if (given && !student) throw new Problem('No saved progress was found for that code. Check it for a typing mistake, or call next_step without a code to start fresh.')
    // If something else is being saved at this moment, that one matters more than the date.
    await store.put(room.owner, 'student', room.owner, { profile: {}, recent: [], ...student?.value, seen: now() }, student?.rev ?? 'new').catch((e: unknown) => { if (!(e instanceof Conflict)) throw e })
    return room
  }

  /** For the student's own computer, where the code is kept in a file and the first start has no record yet. */
  static async start(store: Store, code: string, now = () => new Date().toISOString()): Promise<Room> {
    const owner = ownerOf(code)
    if (!(await store.get(owner, 'student', owner))) await store.put(owner, 'student', owner, { profile: {}, recent: [], seen: now() }, 'any')
    return Room.open(store, code, now)
  }

  /**
   * The screen has no code. It holds the random id of its lesson or upload, which leads to the right student.
   * A lesson id can end up in a shared chat, so only an upload id (u-...) may add or delete files.
   */
  static async byLink(store: Store, link: string, what: 'lesson' | 'upload', now = () => new Date().toISOString()): Promise<Room> {
    if (link.startsWith('u-') !== (what === 'upload')) throw new Problem('That link cannot be used for this.')
    const owner = await store.get<string>(SHARED, 'link', link)
    if (!owner) throw new Problem('This lesson is no longer saved.')
    return new Room(store, owner.value, undefined, now)
  }
  async link(id: string): Promise<void> {
    await this.store.put(SHARED, 'link', id, this.owner, 'any')
  }

  async student(): Promise<Student> {
    return (await this.store.get<Student>(this.owner, 'student', this.owner))?.value ?? { seen: this.now(), profile: {}, recent: [] }
  }
  async learnAbout(profile: Profile, course = ''): Promise<void> {
    const { goal, level, mode, ...person } = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined)) as Profile
    const fact = { ...(goal && { goal }), ...(level && { level }), ...(mode && { mode }) }
    await this.change<Student>('student', this.owner, (s) => ({ ...s, profile: { ...s.profile, ...person }, ...((goal || level || mode) && { facts: { ...s.facts, [course]: { ...s.facts?.[course], ...fact, at: this.now() } } }) }))
  }
  /** Keeps how words are said. A name of two words is kept as two. Returns what could not be used. */
  async learnSounds(given: Record<string, string>): Promise<string[]> {
    const refused: string[] = []
    const good = Object.entries(given).flatMap(([name, ipa]) => {
      const words = name.trim().split(/[\s-]+/)
      const parts = words.length > 1 ? ipa.trim().split(/[\s-]+/) : [ipa]
      if (words.length === parts.length && words.every((w, i) => /^[\p{L}\p{M}'’]+$/u.test(w) && sound(parts[i]!))) return words.map((w, i) => [bare(w), parts[i]!] as const)
      refused.push(name)
      return []
    })
    if (good.length) await this.change<Student>('student', this.owner, (s) => {
      const fresh = Object.fromEntries(good)
      return { ...s, sounds: Object.fromEntries([...Object.entries(s.sounds ?? {}).filter(([w]) => !Object.hasOwn(fresh, w)), ...good].slice(-LIMIT.sounds)) }
    })
    return refused
  }
  /** Hard words nobody gave the sounds of. Each is asked about once. */
  async newWords(texts: string[], ideas: string[]): Promise<string[]> {
    const { sounds, asked } = await this.student()
    const words = hardWords(texts, ideas, new Set([...Object.keys(sounds ?? {}), ...(asked ?? [])])).slice(0, 8)
    if (words.length) await this.change<Student>('student', this.owner, (s) => ({ ...s, asked: [...(s.asked ?? []), ...words].slice(-LIMIT.sounds) }))
    return words
  }
  /** The terms of a course. `names`: the main ones, to read. `words`: every word a lecture in it may use, the likeliest first. */
  async terms(course: string): Promise<{ names: string[]; words: string[] }> {
    const files = (await this.material(course)).files.filter((f) => f.kind !== 'recording')
    const names = [...new Set([...(await this.ideas(course)).flatMap((i) => [i.name, ...i.also]), ...digest(files).files.flatMap((f) => f.terms.map((t) => t.term))])]
    const count = new Map<string, number>()
    for (const f of files) for (const p of f.pages) for (const [w] of p.text.matchAll(/\p{L}{5,}/gu)) count.set(w, (count.get(w) ?? 0) + 1)
    return { names: names.slice(0, 60), words: [...new Set([...names.flatMap((n) => n.match(/\p{L}{5,}/gu) ?? []), ...[...count].sort((a, b) => b[1] - a[1]).map(([w]) => w)])].slice(0, 1500) }
  }
  /** What is known about them for this course. A beginner in one subject may be strong in another. */
  async about(course = ''): Promise<Profile> {
    const { profile: { goal: _goal, level: _level, mode: _mode, ...person }, facts, times } = await this.student()
    const loose = facts?.['']
    const { at: _at, ...said }: Profile & { at: string } = { at: '', ...(loose && (!course || Date.parse(this.now()) - Date.parse(loose.at) < SITTING) && loose), ...facts?.[course] }
    // That exam is over, and so is the goal that was set for it.
    const own = facts?.[course]
    const done = Date.parse(times?.[course]?.deadline ?? '')
    // Chosen the same way in two courses, it is how this person likes it. A new course starts there.
    const chosen = Object.entries(facts ?? {}).flatMap(([c, f]) => (c && f.mode ? [f.mode] : []))
    if (!said.mode && chosen.length > 1 && chosen.every((m) => m === chosen[0])) said.mode = chosen[0]!
    if (own && Date.parse(own.at) <= done && done < Date.parse(this.now())) delete (said as Profile).goal
    return { ...person, ...said }
  }
  /** What belongs to the person and what shows only in this course, read from their answers each time. */
  /** The way of explaining that worked best for this student, for this kind of idea. */
  async bestWay(kind: IdeaKind) {
    const [attempts, ideas] = await Promise.all([this.attempts(), this.ideas()])
    const alike = new Set(ideas.filter((i) => i.kind === kind).map((i) => i.id))
    return bestWay(attempts.filter((a) => alike.has(a.idea)))
  }
  /** Ideas on the map that a new question uses by name, although nothing explained them yet. Only the map is checked, so ordinary words never come up. */
  async unexplained(lesson: SavedLesson): Promise<{ step: number; names: string[] }[]> {
    const from = Math.max(0, lesson.steps.findIndex((s) => s.id === lesson.cards?.at(-1)?.from))
    const seen = new Set((await this.attempts()).map((a) => a.idea))
    const fresh = (await this.ideas(lesson.course)).filter((i) => !seen.has(i.id) && keyOf(i.name).length > 3)
    const has = (text: string, i: Idea) => `-${keyOf(text)}-`.includes(`-${keyOf(i.name)}-`)
    return lesson.steps.flatMap((s, at) => {
      if (at < from || !s.question) return []
      const before = [...lesson.steps.slice(0, at).map((x) => JSON.stringify([x.title, x.say, x.lines, x.question?.because])), s.title ?? '', s.say, JSON.stringify(s.lines)].join(' ')
      const names = fresh.filter((i) => has(s.question!.ask, i) && !has(before, i)).map((i) => i.name)
      return names.length ? [{ step: at + 1, names }] : []
    })
  }
  /** One line for the start of a new chat: where they stopped, when that was not long ago. */
  async lastTime(): Promise<string | undefined> {
    const last = (await this.lessonLines())[0]
    const at = Math.max(Date.parse(last?.at ?? ''), ...(await this.attempts()).filter((a) => a.lesson === last?.id).map((a) => Date.parse(a.at)))
    const days = Math.floor((Date.parse(this.now()) - at) / 86_400_000)
    if (!last || !(days < 14)) return undefined
    return `ProfX: this student's last lesson was "${last.title}" in ${last.course}, ${days ? `${days} day${days === 1 ? '' : 's'} ago` : 'today'}, ${last.state === 'done' ? 'finished' : `${last.answered} of ${last.of} done`}. If they greet you or want to study, open with that in one line and offer to go on: call next_step with intent resume. If they came for something else, do not mention it.`
  }
  async habits(course?: string) {
    const [attempts, ideas] = await Promise.all([this.attempts(), this.ideas()])
    const courses = new Map(ideas.map((i) => [i.id, i.courses]))
    return studyHabits(attempts, (id) => courses.get(id) ?? [], course)
  }
  forget(): Promise<void> {
    return this.store.forget(this.owner)
  }

  /** Read, change, write, and try again if someone else wrote in between. */
  private async change<T>(kind: Kind, id: string, edit: (value: T) => T): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const doc: Doc<T> | undefined = await this.store.get<T>(this.owner, kind, id)
      if (!doc) throw new Problem(`There is no saved ${kind} with the id "${id}".`)
      const value = edit(doc.value)
      try {
        await this.store.put(this.owner, kind, id, value, doc.rev)
        return value
      } catch (error) {
        if (!(error instanceof Conflict) || attempt >= 4) throw error
      }
    }
  }
  private async values<T>(kind: Kind): Promise<T[]> {
    return (await this.store.list<T>(this.owner, kind)).map((d) => d.value)
  }

  /** Old lessons make room for new ones. What the student showed in them is kept. */
  private async keepLesson(lesson: SavedLesson): Promise<void> {
    const size = JSON.stringify(lesson).length
    if (size > LIMIT.lesson) throw new Problem('That lesson is too big. Send fewer or shorter steps.')
    const all = await this.store.sizes(this.owner, 'lesson')
    let bytes = all.reduce((sum, l) => sum + l.bytes, size)
    while (all.length >= LIMIT.lessons || (all.length && bytes > LIMIT.lessonBytes)) {
      // A page drawn from what is saved can be drawn again. A lesson cannot.
      const [old] = all.splice(Math.max(0, all.findIndex((l) => l.id.startsWith('p-'))), 1) as [(typeof all)[number]]
      bytes -= old.bytes
      await this.store.remove(this.owner, 'lesson', old.id)
      await this.store.remove(SHARED, 'link', old.id)
    }
    await this.store.put(this.owner, 'lesson', lesson.id, lesson, 'new')
    await this.link(lesson.id)
  }

  // -------------------------------------------------------------- material

  /** The spelling already in use, because another chat may write "soci1043" for "SOCI 1043". */
  async courseName(name: string): Promise<string> {
    const same = (s: string) => keyOf(s).replaceAll('-', '')
    const [files, ideas, found] = await Promise.all([this.files(), this.ideas(), this.store.sizes(this.owner, 'findings')])
    const used = [...files.map((f) => f.course), ...ideas.flatMap((i) => i.courses), ...found.map((f) => f.id)]
    return used.find((c) => c === name) ?? used.find((c) => same(c) === same(name)) ?? name
  }
  /** Files for this course, and those saved without naming one. */
  async filesFor(course?: string): Promise<SavedFile[]> {
    return (await this.files()).filter((f) => !course || f.course === course || f.course === 'General')
  }

  files(): Promise<SavedFile[]> {
    return this.values<SavedFile>('file')
  }
  async pages(file: SavedFile): Promise<Page[]> {
    return (await this.store.get<Page[]>(this.owner, 'pages', file.id))?.value ?? []
  }
  async material(course?: string): Promise<{ files: ReadFile[]; relayed: Set<string> }> {
    const saved = (await this.files()).filter((f) => !course || f.course === course)
    const files = await Promise.all(saved.map(async (f) => ({ name: f.name, kind: f.kind, warnings: f.warnings, pages: await this.pages(f) })))
    return { files, relayed: new Set(saved.filter((f) => f.relayed).map((f) => f.name)) }
  }

  /** `instead`: an earlier version of the same file, which this one replaces under the same name. */
  async saveFile(file: ReadFile, course: string, relayed: boolean, instead?: string): Promise<{ file: SavedFile; note?: string }> {
    const before = await this.files()
    const old = file.pages.length ? before.find((f) => f.id === instead) : undefined
    const all = before.filter((f) => f !== old)
    const body = JSON.stringify(file.pages)
    // Two scans without text look the same from here, so then the name tells them apart.
    const id = file.id ?? createHash('sha256').update(file.pages.some((p) => p.text.trim()) ? body : `${file.name}:${body}`).digest('hex').slice(0, 24)
    const same = all.find((f) => f.id === id)
    // Saved before the course was known. Now it is.
    if (same?.course === 'General' && course !== 'General') {
      const file = { ...same, course }
      await this.store.put(this.owner, 'file', id, file, 'any')
      return { file, note: `"${same.name}" was saved without a course and now belongs to "${course}".` }
    }
    if (same) return { file: same, note: same.name === file.name ? `"${file.name}" was already saved.` : `"${file.name}" has the same content as "${same.name}", so it was saved once.` }
    if (all.length >= LIMIT.files) throw new Problem(`There is room for ${LIMIT.files} files. Remove some first.`)
    if ((await this.store.size(this.owner)) + body.length > LIMIT.bytes) throw new Problem('The space for this student is full. Remove some files first.')
    // Two different files can share a name, and quotes point at files by name.
    let name = old?.name ?? file.name
    for (let n = 2; all.some((f) => f.name === name); n++) name = file.name.replace(/(\.[^.]+)?$/, ` (${n})$1`)
    const saved: SavedFile = { id, name, kind: file.kind, warnings: file.warnings, course, relayed, pageCount: file.pages.length, images: 0, at: this.now(), ...(file.recording && { recording: file.recording }) }
    await this.store.put(this.owner, 'pages', id, file.pages, 'any')
    await this.store.put(this.owner, 'file', id, saved, 'any')
    if (old && old.id !== id) {
      await this.store.remove(this.owner, 'file', old.id)
      await this.store.remove(this.owner, 'pages', old.id)
      for (let n = 1; n <= old.pageCount; n++) await this.store.remove(this.owner, 'image', `${old.id}/${n}`)
    }
    return { file: saved }
  }

  /** Changes what is known about a recording. Returns it as it is now, or nothing when they deleted it. */
  async setRecording(id: string, edit: (r: Recording) => Partial<Recording>): Promise<SavedFile | undefined> {
    if (!(await this.store.get(this.owner, 'file', id))) return undefined
    return this.change<SavedFile>('file', id, (f) => (f.recording ? { ...f, recording: { ...f.recording, ...edit(f.recording) } } : f))
  }
  /** Adds what was just written of a recording. The words go in first, so a stop in between only repeats this piece. */
  async addSpeech(id: string, upTo: number, lines: Line[], end = false): Promise<SavedFile | undefined> {
    const saved = (await this.store.get<SavedFile>(this.owner, 'file', id))?.value
    if (!saved?.recording) return undefined
    const from = saved.recording.upTo
    const pages = spokenPages([...(await this.pages(saved)).flatMap((p) => p.lines).filter((l) => (l.at ?? 0) < from), ...lines])
    if (lines.length) await this.store.put(this.owner, 'pages', id, pages, 'any')
    const warnings: Warning[] = end && !pages.length ? ['no_speech'] : instructionsInside(pages) ? ['instructions_inside'] : []
    return this.change<SavedFile>('file', id, (f) => ({ ...f, warnings, pageCount: pages.length, recording: { ...f.recording!, upTo, ...(end && { state: 'done' as const }) } }))
  }

  async savePageImage(file: string, page: number, image: string): Promise<void> {
    if (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > LIMIT.imageBytes) throw new Problem('That is not a page image this server accepts.')
    if ((await this.store.size(this.owner)) + image.length > LIMIT.bytes) return
    const saved = await this.store.get<SavedFile>(this.owner, 'file', file)
    if (!saved || page < 1 || page > Math.max(1, saved.value.pageCount)) throw new Problem('There is no such page.')
    await this.store.put(this.owner, 'image', `${file}/${page}`, image, 'any')
  }

  /** A lesson id only opens the pages its lesson points at. */
  async citedPage(lessonId: string, name: string, n: number): Promise<{ page: Page; image?: string }> {
    const { lesson } = await this.lesson(lessonId)
    const cited = (p: Pick<Step, 'visual' | 'question'> & { sources?: Source[] }) => [...(p.sources ?? []), ...(p.question?.sources ?? []), ...(p.visual?.type === 'page' ? [p.visual] : [])]
    if (!lesson.steps.flatMap((s) => [...cited(s), ...(s.rescue ? cited(s.rescue) : [])]).some((c) => c.file === name && c.page === n)) throw new Problem('This lesson does not use that page.')
    return this.page(name, n)
  }

  async page(name: string, n: number): Promise<{ page: Page; image?: string }> {
    const file = (await this.files()).find((f) => f.name === name)
    const page = file && (await this.pages(file)).find((p) => p.n === n)
    if (!file || !page) throw new Problem(`Page ${n} of "${name}" is not saved.`)
    const image = await this.store.get<string>(this.owner, 'image', `${file.id}/${n}`)
    return { page, ...(image && { image: image.value }) }
  }

  async overview(course?: string): Promise<Digest> {
    return digest((await this.material(course)).files)
  }

  /** Pages holding all the words, best first, with the words around the first hit. */
  async search(query: string, course?: string, limit = 8): Promise<{ file: string; page: number; at?: number; text: string }[]> {
    const terms = keyOf(query).split('-').filter((t) => t.length > 1)
    if (!terms.length) return []
    const { files } = await this.material(course)
    const hits = files.flatMap((f) =>
      f.pages.map((p) => {
        const words = [...p.text.matchAll(/[\p{L}\p{M}\p{N}+#]+/gu)].map((m) => ({ word: fold(plain(m[0])), at: m.index }))
        const on = terms.map((t) => words.filter((w) => w.word.includes(t)))
        const found = on.filter((w) => w.length)
        const count = found.reduce((sum, w) => sum + Math.min(5, w.length), 0)
        return { file: f.name, page: p.n, score: found.length * 10 + count, from: Math.min(...found.map((w) => w[0]!.at)) }
      }).filter((h) => h.score > 0 && h.score >= terms.length * 5).map((h) => ({ ...h, ...timeOf(f.pages.find((p) => p.n === h.page)!, h.from), text: f.pages.find((p) => p.n === h.page)!.text.slice(Math.max(0, h.from - 120), h.from + 280).replace(/\s+/g, ' ').trim() })),
    )
    return hits.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, limit).map(({ file, page, at, text }) => ({ file, page, text, ...(at !== undefined && { at }) }))
  }

  // -------------------------------------------------------------- ideas

  async ideas(course?: string): Promise<Idea[]> {
    const all = await this.values<Idea>('idea')
    const here = course ? all.filter((i) => i.courses.includes(course)).map((i) => ({ ...i, importance: i.byCourse?.[course] ?? i.importance })) : all
    return here.sort((a, b) => b.importance.score - a.importance.score)
  }
  /** The same ideas, with what was found about this course's exam. Only for reading: saving ranks them again from the files. */
  private async weighed(course?: string): Promise<Idea[]> {
    const ideas = await this.ideas(course)
    return course ? withFindings(ideas, (await this.findings(course)).items) : ideas
  }
  /** This course's ideas as weighed for it, then the ones from other courses. */
  private async everyIdea(course?: string): Promise<Idea[]> {
    const here = await this.weighed(course)
    return course ? [...here, ...(await this.ideas()).filter((i) => !i.courses.includes(course))] : here
  }
  attempts(): Promise<Attempt[]> {
    return (this.#attempts ??= this.values<Attempt>('attempt'))
  }

  async saveIdeas(incoming: IdeaInput[], course: string): Promise<{ ideas: Idea[]; notes: string[] }> {
    const old = await this.ideas()
    if (old.length + incoming.length > LIMIT.ideas) throw new Problem(`The map holds up to ${LIMIT.ideas} ideas. Join some smaller ones.`)
    const { files, relayed } = await this.material(course)
    const merged = mergeIdeas(old, incoming, files, relayed, course)
    const before = new Map(old.map((i) => [i.id, JSON.stringify(i)]))
    for (const idea of merged.ideas) if (before.get(idea.id) !== JSON.stringify(idea)) await this.store.put(this.owner, 'idea', idea.id, idea, 'any')
    return { ideas: merged.ideas.filter((i) => i.courses.includes(course)), notes: merged.notes }
  }

  // -------------------------------------------------------------- the exam

  async findings(course: string): Promise<Findings> {
    return (await this.store.get<Findings>(this.owner, 'findings', course))?.value ?? { items: [] }
  }

  /** Saves what a search or the student brought. An empty search is kept too. */
  async saveFindings(course: string, searched: boolean, incoming: FindingInput[]): Promise<{ saved: number; notes: string[] }> {
    if ((await this.store.size(this.owner)) > LIMIT.bytes) throw new Problem('The space for this student is full. Remove some files first.')
    const notes: string[] = []
    const { files, relayed } = incoming.length ? await this.material() : { files: [], relayed: new Set<string>() }
    const ideas = await this.ideas(course)
    const fresh = new Map<string, Finding>()
    for (const f of incoming) {
      const saved = { ...f }
      const file = namedFile(f.where, files)
      if (file) {
        const asked = Number(/\b(?:p|pp|pages?)\b\.?\s*(\d+)/i.exec(f.where)?.[1])
        const page = file.pages.find((p) => p.n === asked) ?? file.pages[0]
        const found = checkQuote({ file: file.name, page: page?.n ?? 1, text: f.says }, files, relayed)
        if (!found.ok) {
          notes.push(`"${f.says.slice(0, 80)}" was not saved: ${found.why}.`)
          continue
        }
        saved.says = found.source.text
        saved.where = `${file.name}, ${place(found.source)}`
      }
      if (f.idea && !ideas.some((i) => isAbout(i, f.idea!))) notes.push(`"${f.idea}" is not on the map of this course yet. It counts once you add it with save_ideas.`)
      const id = createHash('sha256').update(JSON.stringify([keyOf(f.idea ?? ''), plain(saved.says), plain(saved.where)])).digest('hex').slice(0, 24)
      fresh.set(id, { ...saved, id, course, at: this.now() })
    }
    await this.store.put(this.owner, 'findings', course, { items: [] }, 'new').catch((e: unknown) => { if (!(e instanceof Conflict)) throw e })
    await this.change<Findings>('findings', course, (old) => ({
      ...old, ...((searched || !incoming.length) && { looked: this.now() }),
      // When it is full, the weakest and oldest make room.
      items: [...fresh.values(), ...old.items.filter((f) => !fresh.has(f.id))].sort((a, b) => strength(b) - strength(a) || b.at.localeCompare(a.at)).slice(0, LIMIT.findings),
    }))
    return { saved: fresh.size, notes: [...new Set(notes)] }
  }

  /** What may be said about the exam of this course. */
  async exam(course: string): Promise<string[]> {
    const [ideas, known, files] = await Promise.all([this.weighed(course), this.findings(course), this.files()])
    let pastExams = false
    // Only needed to decide whether to look further. A file saved under no course says nothing about this one.
    if (!known.looked) for (const f of files.filter((x) => x.course === course)) pastExams ||= guessRole({ ...f, pages: await this.pages(f) }) === 'past exam'
    return examLines(ideas, known, pastExams)
  }

  /** What is most worth its space on a cheat sheet. */
  async sheet(course?: string, purpose?: 'take_in' | 'review' | 'learn') {
    return forSheet(await this.weighed(course), await this.attempts(), this.now(), purpose === 'take_in' ? 30 : 15, purpose)
  }

  /** Files no idea on the map points at, so a plan never looks complete when it is not. */
  async unread(course?: string): Promise<string[]> {
    const [files, ideas] = await Promise.all([this.files(), this.ideas(course)])
    const used = new Set(ideas.flatMap((i) => i.quotes.map((q) => q.file)))
    return files.filter((f) => (!course || f.course === course) && f.pageCount > 0 && !used.has(f.name)).map((f) => f.name)
  }

  async progress(course?: string): Promise<StateLine[]> {
    const [ideas, attempts] = await Promise.all([this.ideas(course), this.attempts()])
    return ideas.map((i) => ({ id: i.id, name: i.name, ...stateOf(attempts.filter((a) => a.idea === i.id), this.now()) }))
  }

  // -------------------------------------------------------------- the next move

  async next(ask: { intent: Intent; noticed?: SituationName[]; graded?: Situation['graded']; minutes?: number; deadline?: string; topic?: string; idea?: string; course?: string; hasMaterial?: boolean; justAnswered?: boolean; lesson?: string; kind?: IdeaKind; mode?: Mode; /** Only look: nobody acts on this move, so it does not count as made. */ peek?: boolean; /** The idea that was just marked. next_step may be called right after it, for the same answer. */ marked?: string }): Promise<Move> {
    const said = ask.lesson ? (await this.lesson(ask.lesson)).lesson : undefined
    const course = ask.course ?? said?.course
    const [student, every, attempts, files, own] = await Promise.all([this.remember(ask, course), this.everyIdea(course), this.attempts(), this.files(), this.filesFor(course)])
    const { level, mode: wants } = await this.about(course)
    const recent = student.recent.filter((m) => Date.parse(m.at) > Date.parse(this.now()) - SITTING)
    const after = `${attempts.length}:${attempts.at(-1)?.id ?? ''}`
    // The mark already brought a move. Asked again about the same answer, it must come out the same.
    const twice = recent.at(-1)?.after === after && !ask.noticed?.some((n) => n !== 'check_my_work') && ['teach', 'resume', 'unclear', 'quiz', 'exam'].includes(ask.intent) ? recent.at(-1)!.marked : undefined
    if (twice) recent.pop()
    // The answer that was marked says what this is about, unless it is one of the answers in this lesson.
    const on = (!said || attempts.at(-1)?.lesson !== said.id) && (ask.marked ?? (twice && (!(ask.idea ?? ask.topic) || keyOf((ask.idea ?? ask.topic)!) === twice) ? twice : undefined))
    const wanted = on || (ask.idea ?? ask.topic)
    const key = wanted ? keyOf(wanted) : ''
    const mine = ask.course ? every.filter((i) => i.courses.includes(ask.course!)) : every
    // What they showed in one course still counts when another course needs it.
    const asked = key ? (byName(mine, key) ?? byName(every, key)) : undefined
    const all = asked && !mine.includes(asked) ? [...mine, asked] : mine
    // Without a course name, the lesson says which course this is. Another course only when they ask for something in it.
    const here = said && (!asked || asked.courses.includes(said.course ?? '')) ? all.filter((i) => i.courses.includes(said.course ?? '')) : []
    const ideas = here.length ? here : all
    const parked = waiting({ ideas, recent })
    const times = this.time(student, course)
    // With a lesson in hand, the answers in it say what comes next, unless the student moved on to something else.
    // Asking for a quiz means a new one, unless a quiz is what is open.
    const testing = ask.intent === 'quiz' || ask.intent === 'exam'
    const isTest = !!said && !said.debriefed && ['quiz', 'exam'].includes(said.purpose)
    const given = said && (!testing || isTest || rescue({ intent: ask.intent, now: this.now(), ideas, attempts, ...times })) && ['teach', 'unstick', 'assignment', 'resume', 'catchup', 'quiz', 'exam', 'unclear'].includes(ask.intent) && !ask.noticed?.includes('changed_topic') && (asked ? said.ideas.some((i) => i.id === asked.id) : !ask.idea)
      ? [...new Map(attempts.filter((a) => a.lesson === said.id).map((a) => [a.question, a])).values()] : []
    // A parked idea stays parked, or the next step would bring it straight back.
    const answers = given.filter((a) => !parked.has(a.idea) && (!asked || parked.has(asked.id) || a.idea === asked.id))
    const questions = (said?.steps.flatMap((s) => (s.question ? [s.question.id!] : [])) ?? []).filter((q) => !said?.voided?.includes(q))
    const counted = given.filter((a) => questions.includes(a.question))
    const worst = [...counted].sort((a, b) => cost(b) - cost(a))[0]
    // The basic that is being fixed comes before what rests on it.
    const fixing = recent.findLast((m) => m.kind === 'fix_basic')?.idea
    const lost = !!ask.noticed?.some((n) => n === 'dont_know' || n === 'too_hard')
    // An idea is still open when the last answer on it was wrong, even if another idea went well afterwards.
    const open = answers.filter((a) => a.result !== 'right' && answers.findLast((b) => b.idea === a.idea) === a).sort((a, b) => Number(b.idea === fixing) - Number(a.idea === fixing) || cost(b) - cost(a) || b.at.localeCompare(a.at))[0]
    const isWaiting = (q: string) => !!said?.waiting.some((w) => w.question === q)
    const finished = !!said?.handedIn || questions.every((q) => isWaiting(q) || given.some((a) => a.question === q))
    const quizzed = said && isTest && said.complete && (counted.length || said.handedIn) && finished
      ? { right: counted.filter((a) => a.result === 'right').length, of: questions.length, blank: questions.filter((q) => !isWaiting(q) && !counted.some((a) => a.question === q)).length, waiting: questions.some(isWaiting), ...(worst && cost(worst) && { fix: describe(said, worst) }) } : undefined
    const answered = (quizzed && worst && cost(worst) ? worst : open) ?? answers.at(-1)
    // Naming the parked idea again by habit, with the same lesson in hand, is not a request to go back to it.
    const back = said && asked && parked.has(asked.id) ? undefined : asked
    const left = ask.intent === 'resume' && !wanted && !said ? attempts.findLast((a) => !parked.has(a.idea) && ideas.some((i) => i.id === a.idea))?.idea : undefined
    const focus = (answered && ideas.find((i) => i.id === answered.idea)) ?? back ?? ideas.find((i) => i.id === left)
      // "I don't know" before any answer is about the lesson in front of them.
      ?? (lost && said ? ideas.find((i) => !parked.has(i.id) && said.ideas.some((x) => x.id === i.id)) : undefined)
    const lessonOpen = !!said && !on && questions.length > 0 && ['teach', 'resume', 'unclear'].includes(ask.intent) && !ask.noticed?.length && !said.waiting.length && !attempts.some((a) => a.lesson === said.id) && (!wanted || said.ideas.some((i) => i.id === asked?.id))
    // A topic that is not on the map yet is new, however full the map is. For a whole course the topic only describes the request.
    // Coming back is about what is saved, whatever words they use for it.
    const whole = ask.intent === 'resume' || !!ask.course && ['catchup', 'exam', 'map', 'resume', 'cheatsheet'].includes(ask.intent)
    const about = wanted && !whole && !asked && !focus && keyOf(wanted) !== keyOf(ask.course ?? '') && !files.some((f) => keyOf(f.course) === key || keyOf(f.name.replace(/\.[^.]+$/, '')) === key) ? [] : ideas
    const noticed = [...new Set([...(twice ? [] : ask.noticed ?? []), ...((student.profile.access ?? []) as SituationName[])])]
    // Going on without naming anything: what is still open comes first. Coming back, they choose which one.
    const going = !said && !wanted && !ask.noticed?.length && !ask.hasMaterial
    const opened = going && ask.intent === 'resume' ? await this.unfinished(course) : []
    const choose = opened.length > 1 && recent.at(-1)?.rule !== 'which lesson' ? opened : undefined
    const currently = going && ['teach', 'unclear'].includes(ask.intent) && student.current ? await this.lesson(student.current).then((l) => l.lesson, () => undefined) : undefined
    const fresh = currently && (!course || currently.course === course) && Date.parse(this.now()) - Date.parse(currently.at) < 7 * 86_400_000 ? currently : undefined
    const inHand = said ? (['teach', 'resume', 'unclear'].includes(ask.intent) && !on && !ask.noticed?.includes('changed_topic') && (asked ? said.ideas.some((i) => i.id === asked.id) : !ask.idea) ? said : undefined) : opened[0] ? (await this.lesson(opened[0].id)).lesson : fresh
    const test = !!inHand && ['quiz', 'exam'].includes(inHand.purpose)
    // What they have shown another way, or put aside with the teacher, is not a gap.
    const passed = inHand ? leftIn(inHand, attempts).filter((q) => test || !q.idea || !(parked.has(q.idea) || stateOf(attempts.filter((a) => a.idea === q.idea), this.now()).level.startsWith('pr'))) : []
    const begun = !!inHand && (attempts.some((a) => a.lesson === inHand.id) || inHand.waiting.length > 0)
    const skipped = inHand && passed.length && begun && !answered ? { lesson: inHand.id, title: inHand.title, left: passed.length, ...(passed[0]!.idea && { idea: passed[0]!.idea }), ask: passed[0]!.ask.slice(0, 160), asked: recent.filter((m) => m.rule === 'questions passed over' && m.idea === passed[0]!.idea).length, test, picked: !!said } : undefined
    const last = ask.intent === 'resume' && !wanted && !said && !begun ? inHand : undefined
    const unstarted = last && (!course || last.course === course) && ['teach', 'unstick', 'assignment'].includes(last.purpose) && last.steps.some((x) => x.question) && !last.waiting.length && !attempts.some((a) => a.lesson === last.id) && Date.parse(this.now()) - Date.parse(last.at) < 7 * 86_400_000
    // What they say decides. Otherwise a course, files or an exam means studying, and a loose question only wants an answer.
    const { asks }: Help = HELP[ask.intent]
    const loose = asks === 'depends' && !said && !(course || own.length || times.deadline || ask.hasMaterial)
    const mode: Mode = ask.intent === 'read' ? 'read' : ask.mode ?? (asks === 'never' ? 'read' : asks === 'offer' ? 'quick' : wants ?? (said?.purpose === 'read' ? 'read' : asks === 'depends' && (said?.light || loose) ? 'quick' : 'study'))
    const reads = mode === 'read' && ['read', 'teach', 'unclear', 'resume', 'catchup', 'brief'].includes(ask.intent)
    const bookmark = reads && !said && !wanted ? (opened.length ? opened : await this.unfinished(course)).find((l) => l.read) : opened[0]?.read ? opened[0] : undefined
    const was = reads ? await this.readIdeas() : new Set<string>()
    const ahead = reads && !(wanted && !asked) ? planPath(about, attempts, this.now()).path.filter((id) => !was.has(id)) : []
    // What they bring themselves comes before the plan.
    const days = times.deadline && !ask.hasMaterial ? daysTo(times.deadline, this.now()) : 0
    const today = days ? planToday(about, attempts, this.now(), days, times.minutes) : []
    const next = focus?.id ?? nextIdea({ ideas: about, attempts, now: this.now(), recent, ...times, ...(today.length && { plan: { today, last: days === 1 } }) })?.id
    const tried = next && !parked.has(next) ? student.tried?.[next] : undefined
    const wholeCourse = ask.intent === 'teach' && !!ask.course && !!ask.topic && keyOf(ask.topic) === keyOf(ask.course)
    const move = decide({
      now: this.now(), intent: ask.intent, noticed, graded: ask.graded ?? 'unknown', hasMaterial: !!ask.hasMaterial || own.length > 0, attached: !!ask.hasMaterial,
      ideas: about, attempts, recent, quiet: !!ask.peek || (isTest && !finished),
      // Only what they did alone, in this course, says they are past the start.
      level: level ?? (attempts.some((a) => a.result === 'right' && alone(a) && a.confidence !== 1 && about.some((i) => i.id === a.idea)) ? 'some' : 'beginner'),
      justAnswered: !!on || (!!answered && focus?.id === answered.idea), ...(quizzed && { quizzed }), quizOpen: testing && isTest && !finished, lessonOpen, named: !!asked && asked.id === focus?.id && !ask.marked && !twice || (!!(ask.marked || twice) && recent.at(-1)?.rule === 'stays here'),
      mode, ...(bookmark && { bookmark: { lesson: bookmark.id, title: bookmark.title, at: bookmark.answered + 1, of: bookmark.of } }),
      ...(reads && { reading: { next: (asked ? [asked.id] : ahead).slice(0, Math.max(1, Math.min(6, Math.floor(minutesLeft({ ...times, now: this.now() }) / 8)))).map((id) => about.find((i) => i.id === id)?.name ?? id), read: about.filter((i) => was.has(i.id)).length, of: about.length } }),
      ...(choose && { choose }), ...(skipped && { skipped }), ...(unstarted && { unstarted: { id: last.id, title: last.title } }), ...(today.length && { plan: { today, last: days === 1 } }), ...times,
      ...(tried && { tried }), ...(wholeCourse && { wholeCourse }), ...(focus && { focus }), ...(ask.topic && { topic: ask.topic }), ...(ask.kind && { kind: ask.kind }),
    })
    // Asking twice after the same answer gives one move.
    const before = recent.at(-1)
    // Saying "I don't know" again is news, although no answer was saved.
    if (!ask.peek && !(attempts.length && !lost && before?.kind === move.kind && before.idea === move.idea && before.after === after)) await this.change<Student>('student', this.owner, (s) => {
      const moves = [...(twice ? s.recent.slice(0, -1) : s.recent), { ...((ask.marked || on) && { marked: ask.marked || on || undefined }), at: this.now(), after, kind: move.kind as MoveKind, rule: move.rule, ...(move.idea && { idea: move.idea }), ...(move.then && { then: move.then }), ...(ask.kind && { said: ask.kind }), mode }]
      const ways = move.kind === 'park_it' && move.idea ? [...new Set([...(s.tried?.[move.idea] ?? []), ...moves.flatMap((m) => (m.idea === move.idea && m.kind !== 'park_it' ? [m.kind] : []))])] : undefined
      return { ...s, ...(ways && { tried: { ...s.tried, [move.idea!]: ways } }), recent: moves.filter((m, i) => i >= moves.length - 12 || ((ONCE.includes(m.kind) || ONCE_RULES.includes(m.rule ?? '')) && Date.parse(m.at) > Date.parse(this.now()) - SITTING)) }
    })
    if (move.kind === 'debrief' && said && !quizzed?.waiting) await this.change<SavedLesson>('lesson', said.id, (l) => ({ ...l, debriefed: true }))
    return move
  }

  /** Keeps what they said about time and access, so it still holds at the next answer. */
  async remember(ask: { minutes?: number; deadline?: string; noticed?: SituationName[] }, course = ''): Promise<Student> {
    const access = (ask.noticed ?? []).filter((n) => n === 'cannot_see' || n === 'second_language')
    if (ask.minutes === undefined && !ask.deadline && !access.length) return this.student()
    const time = { ...(ask.minutes !== undefined && { until: new Date(Date.parse(this.now()) + ask.minutes * 60_000).toISOString() }), ...(ask.deadline && { deadline: ask.deadline, ...(ask.minutes === undefined && { until: undefined }) }) }
    return this.change<Student>('student', this.owner, (s) => ({
      // A new time limit may end again.
      ...s, ...(ask.minutes !== undefined && { recent: s.recent.filter((m) => m.rule !== 'time is up') }), times: { ...s.times, [course]: { ...s.times?.[course], ...time } },
      ...(access.length && { profile: { ...s.profile, access: [...new Set([...(s.profile.access ?? []), ...access])] } }),
    }))
  }
  /** The course with the next exam, within three weeks. */
  async nearestExam(): Promise<string | undefined> {
    const { times, recent } = await this.student()
    const now = Date.parse(this.now())
    // In the middle of something, "what next" is about that.
    if (recent.some((m) => now - Date.parse(m.at) < 30 * 60_000)) return undefined
    const soon = Object.entries(times ?? {}).flatMap(([course, t]) => (course && t.deadline ? [{ course, left: Date.parse(t.deadline) - now }] : []))
    return soon.filter((x) => x.left > 0 && x.left < 21 * 86_400_000).sort((a, b) => a.left - b.left)[0]?.course
  }
  time(student: Student, course = ''): { minutes?: number; deadline?: string } {
    const now = Date.parse(this.now())
    // What they said for this course first, then what they said without naming one.
    const said = [student.times?.[course], student.times?.['']].filter((t) => t !== undefined)
    const deadline = said.map((t) => t.deadline).find((d) => d && Date.parse(d) > now)
    const left = said.flatMap((t) => (t.until ? [Date.parse(t.until) - now] : [])).filter((ms) => ms > -SITTING)
    const minutes = left.find((ms) => ms > 0) ?? (left.length && !deadline ? 0 : undefined)
    return { ...(minutes !== undefined && { minutes: minutes / 60_000 }), ...(deadline && { deadline }) }
  }

  async plan(course?: string) {
    const [ideas, attempts, student] = await Promise.all([this.weighed(course), this.attempts(), this.student()])
    const time = this.time(student, course)
    const have = minutesLeft({ ...time, now: this.now() })
    const plan = planPath(ideas, attempts, this.now(), Number.isFinite(have) ? have : undefined)
    const name = (id: string) => ideas.find((i) => i.id === id)?.name ?? id
    const days = time.deadline ? daysTo(time.deadline, this.now()) : 0
    const today = days ? planToday(ideas, attempts, this.now(), days, time.minutes) : []
    return { ...(today.length && { today: today.map(name), last: days === 1 }), path: plan.path.map(name), leftOut: plan.leftOut.map((l) => ({ idea: name(l.idea), why: l.why })), minutes: plan.minutes, ...(Number.isFinite(have) && { have: Math.round(have) }) }
  }

  // -------------------------------------------------------------- lessons

  async lesson(id: string): Promise<{ lesson: SavedLesson; rev: number }> {
    const doc = await this.store.get<SavedLesson>(this.owner, 'lesson', id)
    if (!doc) throw new Problem(`There is no saved lesson with the id "${id}".`)
    return { lesson: doc.value, rev: doc.rev }
  }
  lessons(): Promise<SavedLesson[]> {
    return this.values<SavedLesson>('lesson')
  }

  /** Gives every step and question an id and an idea, and replaces quotes by the words really on the page. */
  private async settle(raw: unknown[], fallback: { id: string; name: string }, used: Set<string>): Promise<{ steps: Step[]; problems: string[]; notes: string[]; ideas: { id: string; name: string }[] }> {
    const { steps, problems, broken, ignored } = checkSteps(raw)
    const notes: string[] = ignored.length ? [`Not part of the format, so ignored: ${ignored.slice(0, 8).join(', ')}.`] : []
    // Opening every file is only worth it when a lesson points at one.
    const { files, relayed } = /"sources":\[\{|"type":"page"/.test(JSON.stringify(steps)) ? await this.material() : { files: [], relayed: new Set<string>() }
    const known = await this.ideas()
    const ideas = new Map<string, string>()
    const unique = (want: string | undefined) => {
      let id = want ?? newId(6)
      while (used.has(id)) id = newId(6)
      used.add(id)
      return id
    }
    const ideaOf = (name: string | undefined, or: string) => {
      if (!name) return or
      const key = keyOf(name) || or
      const found = known.find((i) => i.id === key || [i.name, ...i.also].some((n) => keyOf(n) === key))
      ideas.set(found?.id ?? key, found?.name ?? name)
      return found?.id ?? key
    }
    const real = (sources: Source[]) =>
      sources.flatMap((s) => {
        const found = checkQuote(s, files, relayed)
        if (found.ok) return [found.source]
        notes.push(`A quote was removed: ${found.why}.`)
        return []
      })
    const settled = steps.map((step): Step => {
      const idea = ideaOf(step.idea, fallback.id)
      const part = <T extends Pick<Step, 'visual' | 'question'>>(p: T): T => {
        const out = { ...p }
        if (out.question) out.question = { ...out.question, id: unique(out.question.id), idea: ideaOf(out.question.idea, idea), sources: real(out.question.sources) }
        if (out.visual?.type === 'page') {
          const v = out.visual
          const marks = real(v.marks.map((text) => ({ file: v.file, page: v.page, text })))
          const file = files.find((f) => f.name.toLowerCase() === v.file.toLowerCase())
          const page = marks[0]?.page ?? v.page
          if (file?.pages.some((p) => p.n === page)) out.visual = { ...v, file: file.name, page, marks: marks.filter((m) => m.page === page).map((m) => m.text) }
          else {
            notes.push(`The page view was removed: page ${v.page} of "${v.file}" is not saved.`)
            delete out.visual
          }
        }
        return out
      }
      const done = part({ ...step, id: unique(step.id), idea, sources: real(step.sources) })
      return done.rescue ? { ...done, rescue: part(done.rescue) } : done
    })
    return { steps: settled, problems: [...problems.map((p) => `${p.at}: ${p.problem}`), ...repair(broken).map((r) => `The right format: ${r}`)], notes: [...new Set(notes)], ideas: [...ideas].map(([id, name]) => ({ id, name })) }
  }

  async teach(input: { /** An open lesson this continues, on a card of its own. */ lesson?: string; title: string; why?: string; purpose: Purpose; course?: string; language?: string; minutes?: number; ideas: (string | IdeaInput)[]; steps: unknown[]; /** Left out: a lesson goes on until it is closed, anything else is whole at once. */ complete?: boolean }): Promise<{ lesson: SavedLesson; problems: string[]; notes: string[] }> {
    const before = input.lesson ? (await this.lesson(input.lesson)).lesson : undefined
    // A quiz keeps its own score, and a full lesson has no room left.
    // Something explained in passing may turn into a lesson.
    const joins = (p: Purpose) => p === 'brief' || GOES_ON.includes(p)
    const open = before && joins(before.purpose) && joins(input.purpose) && before.steps.length + input.steps.length <= LIMIT.steps ? before : undefined
    const course = input.course ?? open?.course ?? 'General'
    const known = await this.ideas()
    // What the teacher called it a moment ago says more than the visual does.
    const kind = (await this.student()).recent.at(-1)?.said ?? kindOf(input.steps)
    // An idea named in a lesson joins the map, so progress on it is kept from the first answer.
    const inline = input.ideas.filter((i) => typeof i !== 'string')
    const bare = input.ideas.filter((i) => typeof i === 'string').filter((n) => !known.some((k) => [k.name, ...k.also].some((x) => keyOf(x) === keyOf(n))))
    const fresh = [...inline, ...bare.map((n) => IdeaInput.parse({ name: n.slice(0, 80), gist: `Part of ${input.title}`.slice(0, 400), ...(kind && { kind }) }))]
    const notes = fresh.length ? (await this.saveIdeas(fresh, course)).notes : []
    // By its saved name, whichever of its names was used: "TCP" is "Transmission Control Protocol".
    const saved = await this.ideas()
    const named = input.ideas.map((i) => (typeof i === 'string' ? i : i.name)).map((n) => {
      const found = saved.find((s) => [s.name, ...s.also].some((x) => keyOf(x) === keyOf(n)))
      return found ? { id: found.id, name: found.name } : { id: keyOf(n), name: n }
    })
    const fallback = named[0] ?? { id: keyOf(input.title) || 'lesson', name: input.title }
    const settled = await this.settle(input.steps, fallback, new Set(open && idsIn(open)))
    if (input.purpose === 'read') onlyReading(settled)
    if (!settled.steps.length) throw new Problem(`No step could be used. Fix these and send them again:\n- ${settled.problems.join('\n- ') || 'steps is empty'}`)
    await this.addMissing([...named, ...settled.ideas], course, input.title)
    const list = new Map([...named.map((n) => [n.id, n.name] as const), ...settled.ideas.map((i) => [i.id, i.name] as const)])
    if (!list.size) list.set(fallback.id, fallback.name)
    const light = input.purpose !== 'quiz' && input.purpose !== 'exam' && (await this.student()).recent.at(-1)?.mode === 'quick'
    const complete = input.complete ?? (light || !GOES_ON.includes(input.purpose))
    const card = { id: newId(8), from: settled.steps[0]!.id! }
    if (open) {
      const lesson = await this.change<SavedLesson>('lesson', open.id, ({ cue: _, ...l }) => ({ ...l, ...(l.purpose === 'brief' && { purpose: input.purpose }), ...(!light && { light: false }), steps: [...l.steps, ...settled.steps], ideas: [...l.ideas, ...[...list].filter(([id]) => !l.ideas.some((x) => x.id === id)).map(([id, name]) => ({ id, name }))], cards: [...(l.cards ?? [{ id: 'first', from: l.steps[0]!.id! }]), card], complete }))
      await this.change<Student>('student', this.owner, (s) => ({ ...s, current: lesson.id }))
      return { lesson, problems: settled.problems, notes: [...notes, ...settled.notes] }
    }
    const base = Lesson.parse({ id: newId(), title: input.title, why: input.why, purpose: input.purpose, language: input.language, minutes: input.minutes, steps: settled.steps, complete })
    const lesson: SavedLesson = { ...base, cards: [card], ...(light && { light }), course, ideas: [...list].map(([id, name]) => ({ id, name })), waiting: [], at: this.now() }
    await this.keepLesson(lesson)
    await this.change<Student>('student', this.owner, (s) => ({ ...s, current: lesson.id }))
    return { lesson, problems: settled.problems, notes: [...notes, ...settled.notes] }
  }

  /** Brings a lesson to the front on a new card. The cards above it only show what was there. */
  async present(id: string): Promise<SavedLesson> {
    const { lesson } = await this.lesson(id)
    if (!lesson.ideas.length) return lesson
    return this.change<SavedLesson>('lesson', id, (l) => ({ ...l, cards: [...(l.cards ?? []), { id: newId(8), from: l.steps[0]!.id! }].slice(-LIMIT.steps) }))
  }
  /** Nothing more is coming, unless something in it still waits for an answer. */
  async finish(id: string): Promise<void> {
    const { lesson } = await this.lesson(id)
    if (!lesson.complete && !lesson.waiting.length && !leftIn(lesson, await this.attempts()).length) await this.change<SavedLesson>('lesson', id, (l) => ({ ...l, complete: true }))
  }

  /** Puts ideas on this course's map: new ones, and ones known from another course. */
  private async addMissing(ideas: { id: string; name: string }[], course: string, title: string): Promise<void> {
    const have = new Set((await this.ideas(course)).map((i) => i.id))
    const missing = ideas.filter((i) => i.id && !have.has(i.id))
    if (missing.length) await this.saveIdeas(missing.map((i) => IdeaInput.parse({ name: i.name.slice(0, 80), gist: `Part of ${title}`.slice(0, 400) })), course)
  }

  /** Every lesson with where it stands, newest first. The maps and notebooks drawn for the board are not lessons. */
  async lessonLines(course?: string): Promise<LessonLine[]> {
    const [lessons, attempts, { current }] = await Promise.all([this.lessons(), this.attempts(), this.student()])
    return lessons.filter((l) => l.ideas.length && (!course || l.course === course)).sort((a, b) => b.at.localeCompare(a.at)).map((l) => {
      const read = l.purpose === 'read'
      const ended = l.place === 'end'
      if (read) return { id: l.id, title: l.title, course: l.course ?? 'General', at: l.at, state: ended ? 'done' : 'open', answered: ended ? l.steps.length : Math.max(0, l.steps.findIndex((s) => s.id === l.place)), of: l.steps.length, kept: !!l.kept, sheet: false, read }
      const asked = l.steps.flatMap((s) => (s.question && !l.voided?.includes(s.question.id!) ? [s.question.id!] : []))
      const answered = asked.filter((q) => l.waiting.some((w) => w.question === q) || attempts.some((a) => a.lesson === l.id && a.question === q)).length
      return { id: l.id, title: l.title, course: l.course ?? 'General', at: l.at, state: leftIn(l, attempts).length ? 'open' : l.waiting.length ? 'teacher' : goesOn(l, current) ? 'open' : 'done', answered, of: asked.length, kept: !!l.kept, sheet: l.purpose === 'sheet', read }
    })
  }
  /** What they can go on with. A lesson nobody touched for a week is not brought up again, but it stays in their list. */
  async unfinished(course?: string): Promise<{ id: string; title: string; course: string; answered: number; of: number; read?: true }[]> {
    const week = Date.parse(this.now()) - 7 * 86_400_000
    return (await this.lessonLines(course)).filter((l) => l.state === 'open' && (l.answered || Date.parse(l.at) > week)).slice(0, 6).map(({ id, title, course, answered, of, read }) => ({ id, title, course, answered, of, ...(read && { read }) }))
  }
  /** Where they are in something they read, so it opens there next time. */
  async turnTo(id: string, step: string): Promise<void> {
    const { lesson } = await this.lesson(id)
    if (lesson.purpose !== 'read' || (step !== 'end' && !lesson.steps.some((s) => s.id === step))) return
    await this.change<SavedLesson>('lesson', id, (l) => ({ ...l, place: step }))
    if (step === 'end') await this.change<Student>('student', this.owner, (s) => ({ ...s, read: [...new Set([...(s.read ?? []), ...lesson.ideas.map((i) => i.id)])].slice(-500) }))
  }
  /** Ideas they read to the end. Reading is not showing, so this never changes a level. */
  async readIdeas(): Promise<Set<string>> {
    return new Set((await this.student()).read)
  }
  async isDone(id: string): Promise<boolean> {
    return (await this.lessonLines()).find((l) => l.id === id)?.state === 'done'
  }

  /** After a lesson is done they decide if it stays. What they showed in it is kept either way. */
  async keep(id: string, yes: boolean): Promise<void> {
    await this.finish(id)
    if (!(await this.isDone(id))) throw new Problem('This lesson is not finished, so it stays in their lessons. Finish it first.')
    if (yes) return void (await this.change<SavedLesson>('lesson', id, (l) => ({ ...l, kept: true })))
    await this.change<Student>('student', this.owner, ({ current, ...s }) => ({ ...s, ...(current && current !== id && { current }) }))
    await this.store.remove(this.owner, 'lesson', id)
    await this.store.remove(SHARED, 'link', id)
  }
  async handIn(id: string): Promise<void> {
    if (!['quiz', 'exam'].includes((await this.lesson(id)).lesson.purpose)) throw new Problem('Only a quiz or an exam is handed in. In a lesson the open questions stay open.')
    await this.change<SavedLesson>('lesson', id, (l) => ({ ...l, handedIn: true }))
  }
  /** Opening a hint is remembered here, because the screen forgets it when they look at another step. */
  async hinted(id: string, question: string, hints: number): Promise<void> {
    this.question((await this.lesson(id)).lesson, question)
    await this.change<SavedLesson>('lesson', id, (l) => ({ ...l, hinted: { ...l.hinted, [question]: Math.max(hints, l.hinted?.[question] ?? 0) } }))
  }

  /** Adds, replaces or points at steps in a lesson that is already open. */
  async changeLesson(id: string, change: { add?: unknown[]; after?: string; replace?: { step: string; with: unknown }[]; cue?: Omit<Cue, 'id'>; complete?: boolean }): Promise<{ lesson: SavedLesson; problems: string[]; notes: string[]; done: string }> {
    const { lesson } = await this.lesson(id)
    const taken = new Set(idsIn(lesson))
    const fallback = lesson.ideas[0] ?? { id: keyOf(lesson.title) || 'lesson', name: lesson.title }
    const added = await this.settle(change.add ?? [], fallback, taken)
    if (lesson.purpose === 'read') onlyReading(added)
    const swaps = new Map<string, Step>()
    const problems = [...added.problems]
    const notes = [...added.notes]
    for (const swap of change.replace ?? []) {
      if (!lesson.steps.some((s) => s.id === swap.step)) {
        problems.push(`There is no step "${swap.step}". Steps: ${lesson.steps.map((s) => s.id).join(', ')}`)
        continue
      }
      const one = await this.settle([swap.with], fallback, taken)
      if (lesson.purpose === 'read') onlyReading(one)
      problems.push(...one.problems.map((p) => `Step ${swap.step} was not replaced. ${p.replace(/^step 1/, 'New step')}`))
      notes.push(...one.notes)
      if (one.steps[0]) swaps.set(swap.step, { ...one.steps[0], id: swap.step })
    }
    if (change.cue?.step && !lesson.steps.some((s) => s.id === change.cue!.step)) problems.push(`cue.step "${change.cue.step}" is not in this lesson. Steps: ${lesson.steps.map((s) => s.id).join(', ')}`)
    const room = Math.max(0, LIMIT.steps - lesson.steps.length)
    if (added.steps.length > room) {
      problems.push(`A lesson holds ${LIMIT.steps} steps, so the last ${added.steps.length - room} were not added. Open a new lesson for them.`)
      added.steps.length = room
    }
    const useful = added.steps.length || swaps.size || change.cue || change.complete !== undefined
    if (!useful) throw new Problem(`Nothing was changed.\n- ${problems.join('\n- ') || 'send add, replace or cue'}`)
    await this.addMissing(added.ideas, lesson.course ?? 'General', lesson.title)
    const studying = (await this.student()).recent.at(-1)?.mode === 'study'
    const updated = await this.change<SavedLesson>('lesson', id, (l) => {
      const steps = l.steps.map((s) => swaps.get(s.id!) ?? s)
      const at = change.after ? steps.findIndex((s) => s.id === change.after) + 1 : 0
      steps.splice(at || steps.length, 0, ...added.steps)
      const ideas = [...l.ideas, ...added.ideas.filter((i) => !l.ideas.some((x) => x.id === i.id))]
      const asked = new Set(steps.flatMap((s) => [s.question?.id, s.rescue?.question?.id]))
      return { ...l, ...(studying && { light: false }), steps: steps.slice(0, LIMIT.steps), ideas, waiting: l.waiting.filter((w) => asked.has(w.question)), complete: change.complete ?? l.complete, ...(change.cue && { cue: { ...change.cue, id: newId(8) } }) }
    })
    return { lesson: updated, problems, notes, done: [added.steps.length && `${added.steps.length} step${added.steps.length === 1 ? '' : 's'} added`, swaps.size && `${[...swaps.keys()].join(', ')} replaced`, change.cue && 'cue sent'].filter(Boolean).join(', ') }
  }

  /** Removes the marks for questions whose answer key was wrong. The student should not carry the teacher's mistake. */
  async voidAnswers(lessonId: string, stepIds: string[]): Promise<number> {
    const { lesson } = await this.lesson(lessonId)
    const questions = new Set(lesson.steps.filter((s) => stepIds.includes(s.id!)).flatMap((s) => [s.question?.id, s.rescue?.question?.id]))
    const wrong = (await this.attempts()).filter((a) => a.lesson === lessonId && questions.has(a.question))
    for (const a of wrong) await this.store.remove(this.owner, 'attempt', a.id)
    this.#attempts = undefined
    await this.change<SavedLesson>('lesson', lessonId, (l) => ({ ...l, voided: [...(l.voided ?? []), ...[...questions].filter((q) => q !== undefined)], waiting: l.waiting.filter((w) => !questions.has(w.question)) }))
    return wrong.length
  }

  private question(lesson: SavedLesson, id: string) {
    for (const s of lesson.steps) for (const q of [s.question, s.rescue?.question]) if (q?.id === id) return { step: s, question: q }
    throw new Problem(`There is no question "${id}" in this lesson.`)
  }

  async answer(lessonId: string, input: { attempt: string; question: string; response: unknown; confidence?: 1 | 2 | 3; hints: number; helped: boolean; seconds?: number }): Promise<{ mark: Mark; state?: IdeaState; move?: Move; waiting?: true; trace?: { from: string; to: string; level: IdeaState['level'] } }> {
    const { lesson } = await this.lesson(lessonId)
    const { step, question } = this.question(lesson, input.question)
    // The screen can be reloaded or open twice, so what they already saw is decided here. Days later it is recall again.
    const before = lesson.handedIn || (await this.attempts()).some((a) => a.id !== input.attempt && a.lesson === lessonId && a.question === input.question && Date.parse(this.now()) - Date.parse(a.at) < SITTING)
    if (question.answer.type === 'explain') {
      const text = typeof input.response === 'string' ? input.response.trim().slice(0, 4000) : ''
      if (!text) throw new Problem('Write a sentence or two first.')
      await this.change<SavedLesson>('lesson', lessonId, (l) => ({ ...l, waiting: [...l.waiting.filter((w) => w.question !== input.question), { question: input.question, answer: text, hints: Math.max(input.hints, lesson.hinted?.[input.question] ?? 0), helped: input.helped || before, ...(input.confidence && { confidence: input.confidence }) }] }))
      return { mark: { result: 'ungraded' }, waiting: true }
    }
    const mark = score(question, input.response)
    if (mark.result === 'ungraded') return { mark }
    if (!(await this.saidBefore(lessonId, input.question, mark.result, JSON.stringify(input.response).slice(0, 300), true))) await this.record({ id: input.attempt, lesson: lessonId, question: input.question, idea: question.idea!, result: mark.result, ...(step.visual && { visual: step.visual.type }), ...wayTo(lesson, step), hints: Math.max(input.hints, lesson.hinted?.[input.question] ?? 0), helped: input.helped || before || step.rescue?.question?.id === input.question, newContext: question.newContext, guessable: guessable(question.answer), answer: JSON.stringify(input.response).slice(0, 300), ...(mark.mistake && { mistake: mark.mistake }), ...(input.confidence && { confidence: input.confidence }), ...(input.seconds !== undefined && { seconds: input.seconds }) })
    // The screen shows no moves, so this one is not made until the teacher asks.
    const after = await this.after(question.idea!, { intent: 'teach', peek: true, ...(lesson.course && { course: lesson.course }) })
    return { mark, ...after, ...(after.move.kind === 'fix_basic' && lesson.purpose !== 'exam' && { trace: await this.trace(question.idea!, after.move.idea!) }) }
  }

  private async after(idea: string, more: { intent: Intent; course?: string; lesson?: string; peek?: boolean; marked?: string }): Promise<{ state: IdeaState; move: Move }> {
    const move = await this.next({ graded: 'no', marked: idea, ...more })
    return { state: stateOf((await this.attempts()).filter((a) => a.idea === idea), this.now()), move }
  }

  /** From the idea they missed to the earlier one under it. */
  private async trace(missed: string, basic: string) {
    const ideas = await this.progress()
    const name = (id: string) => ideas.find((i) => i.id === id)?.name ?? id
    return { from: name(missed), to: name(basic), level: ideas.find((i) => i.id === basic)?.level ?? 'new' }
  }

  /** The id comes from the screen, so sending the same answer twice after a lost reply counts once. */
  private async record(attempt: Omit<Attempt, 'at'>, again = false): Promise<boolean> {
    const all = await this.attempts()
    // Whoever holds a lesson id can answer in it, and must not be able to push out everything else.
    if (all.filter((a) => a.lesson === attempt.lesson && a.id !== attempt.id).length >= LIMIT.attemptsPerLesson) throw new Problem('This lesson has too many answers. Open a new one.')
    try {
      const saved = { ...attempt, at: this.now() }
      await this.store.put(this.owner, 'attempt', attempt.id, saved, again ? 'any' : 'new')
      this.#attempts = Promise.resolve([...all.filter((a) => a.id !== attempt.id), saved])
      for (const old of all.slice(0, Math.max(0, all.length + 1 - LIMIT.attempts))) await this.store.remove(this.owner, 'attempt', old.id)
      return true
    } catch (error) {
      if (!(error instanceof Conflict)) throw error
      return false
    }
  }

  /** Tapped on the card and typed in the chat is one answer, whichever came first. */
  private async saidBefore(lesson: string, question: string, result: Mark['result'], answer: string | undefined, inChat: boolean): Promise<boolean> {
    return (await this.attempts()).some((a) => a.lesson === lesson && a.question === question && !!a.typed === inChat && a.result === result && (result === 'right' || a.answer === answer) && Date.parse(this.now()) - Date.parse(a.at) < SITTING)
  }

  /** The model says which points an answer covered. The result follows from that by rule. */
  async grade(lessonId: string, questionId: string, covered: boolean[], more: { mistake?: string; answer?: string }): Promise<{ result: Attempt['result']; missing: string[]; state: IdeaState; move: Move }> {
    const { lesson } = await this.lesson(lessonId)
    const { step, question } = this.question(lesson, questionId)
    const own = question.answer.type === 'explain'
    // Without a screen every answer comes through the chat.
    if (!own && !more.answer?.trim()) throw new Problem('Answers on the screen are marked already. If the student answered this one in the chat, pass their words in `answer`.')
    const points = question.answer.type === 'explain' ? question.answer.points : ['the right answer']
    if (covered.length !== points.length) throw new Problem(`covered needs ${points.length} values, one for each point: ${points.map((p, i) => `${i + 1}. ${p}`).join(' ')}`)
    const waiting = lesson.waiting.find((w) => w.question === questionId)
    if (!waiting && !more.answer?.trim()) throw new Problem('There is no answer to grade yet. If the student answered in the chat, pass their words in `answer`.')
    const hits = covered.filter(Boolean).length
    const text = waiting?.answer ?? more.answer!
    // Numbers and words are checked by code, but a right word can be written in a way nobody listed. A choice or an order said in words is for the teacher to judge.
    const response = own ? undefined : typed(question, text)
    const checked: Mark = response === undefined ? { result: 'ungraded' } : score(question, response)
    const mark: Mark = question.answer.type === 'blank' && checked.result === 'wrong' && hits === points.length ? { result: 'right' } : checked
    const given = JSON.stringify(response)?.slice(0, 300)
    const result = mark.result !== 'ungraded' ? mark.result : hits === points.length ? 'right' : hits ? 'partly' : 'wrong'
    const mistake = result === 'right' ? undefined : (more.mistake ?? mark.mistake)
    // The same words on the same day are one answer, and marking them again corrects the mark. Later they are a new answer.
    const id = createHash('sha256').update(`${lessonId}:${questionId}:${this.now().slice(0, 10)}:${text}`).digest('hex').slice(0, 24)
    // A second try comes after the first was discussed.
    const second = lesson.handedIn || (await this.attempts()).some((a) => a.id !== id && a.lesson === lessonId && a.question === questionId && Date.parse(this.now()) - Date.parse(a.at) < SITTING)
    if (own || !(await this.saidBefore(lessonId, questionId, result, given, false))) await this.record({ id, typed: true, lesson: lessonId, question: questionId, idea: question.idea!, result, ...(step.visual && { visual: step.visual.type }), ...wayTo(lesson, step), hints: waiting?.hints ?? lesson.hinted?.[questionId] ?? 0, helped: waiting?.helped ?? second, newContext: question.newContext, guessable: guessable(question.answer), ...(own ? { answer: text.slice(0, 1500) } : mark.result !== 'ungraded' && given && { answer: given }), ...(mistake && { mistake }), ...(waiting?.confidence && { confidence: waiting.confidence }) }, true)
    if (waiting) await this.change<SavedLesson>('lesson', lessonId, (l) => ({ ...l, waiting: l.waiting.filter((w) => w.question !== questionId) }))
    return { result, missing: own ? points.filter((_, i) => !covered[i]) : [], ...(await this.after(question.idea!, { intent: !lesson.debriefed && (lesson.purpose === 'quiz' || lesson.purpose === 'exam') ? lesson.purpose : 'teach', lesson: lessonId, ...(lesson.course && { course: lesson.course }) })) }
  }

  /** Something they worked out in the chat that was never a question on the board. It is evidence too. */
  async note(lessonId: string | undefined, input: { idea: string; asked: string; answer: string; covered: boolean[]; alone: boolean; mistake?: string }): Promise<{ result: Attempt['result']; missing: string[]; state: IdeaState; move: Move }> {
    const course = lessonId ? (await this.lesson(lessonId)).lesson.course : undefined
    const key = keyOf(input.idea)
    const ideas = await this.ideas()
    const idea = byName(ideas, key)
    if (!idea) throw new Problem(`There is no saved idea "${input.idea}". ${ideas.length ? `Saved: ${ideas.slice(0, 20).map((i) => i.name).join(', ')}.` : ''} Add it with save_ideas, then record this again.`)
    const hits = input.covered.filter(Boolean).length
    const result = hits === input.covered.length ? 'right' : hits ? 'partly' : 'wrong'
    const id = createHash('sha256').update(`${lessonId ?? 'chat'}:${idea.id}:${this.now().slice(0, 10)}:${input.asked}:${input.answer}`).digest('hex').slice(0, 24)
    await this.record({ id, lesson: lessonId ?? `chat-${this.now().slice(0, 10)}`, question: input.asked.slice(0, 160), idea: idea.id, result, hints: 0, helped: !input.alone, newContext: false, guessable: false, ...(input.mistake && result !== 'right' && { mistake: input.mistake }) }, true)
    return { result, missing: [], ...(await this.after(idea.id, { intent: 'teach', ...(lessonId && { lesson: lessonId }), ...(course && { course }) })) }
  }

  /** What happened in a lesson, in words the teacher can use. The screen cannot always tell the chat itself. */
  async report(lessonId: string): Promise<string[]> {
    const { lesson } = await this.lesson(lessonId)
    const attempts = (await this.attempts()).filter((a) => a.lesson === lessonId)
    const sure = { 1: 'guessing', 2: 'fairly sure', 3: 'certain' }
    const lines = attempts.map((a) => {
      const ask = lesson.steps.flatMap((s) => [s.question, s.rescue?.question]).find((q) => q?.id === a.question)?.ask ?? a.question
      return `${a.result}${a.hints ? ` with ${a.hints} hint${a.hints > 1 ? 's' : ''}` : ''}${a.helped ? ' after help' : ''}${a.confidence ? `, ${sure[a.confidence]}` : ''}: "${ask.slice(0, 120)}"${a.mistake ? ` (mistake: ${a.mistake})` : ''}`
    })
    const waiting = lesson.waiting.map((w) => {
      const { question } = this.question(lesson, w.question)
      const points = question.answer.type === 'explain' ? question.answer.points : []
      return `WAITING FOR YOU, question ${w.question}: "${question.ask.slice(0, 200)}" They wrote: "${w.answer}". Check these points in order: ${points.map((p, i) => `${i + 1}. ${p}`).join(' ')} Then call grade_answer.`
    })
    return [...lines, ...waiting]
  }

  // -------------------------------------------------------------- notes, sheet, map

  notes(): Promise<Note[]> {
    return this.values<Note>('note')
  }
  async saveNote(input: { text: string; idea?: string; source?: Source; lesson?: string }): Promise<Note> {
    if ((await this.notes()).length >= LIMIT.notes) throw new Problem('The notebook is full.')
    const { files, relayed } = await this.material()
    const found = input.source && checkQuote(input.source, files, relayed)
    const note: Note = { id: newId(10), text: input.text, at: this.now(), ...(input.idea && { idea: input.idea }), ...(input.lesson && { lesson: input.lesson }), ...(found?.ok && { source: found.source }) }
    await this.store.put(this.owner, 'note', note.id, note, 'new')
    return note
  }

  /** What a cheat sheet should be built around. */
  async weakSpots(course?: string) {
    const [progress, attempts, ideas] = await Promise.all([this.progress(course), this.attempts(), this.ideas(course)])
    const mine = attempts.filter((a) => ideas.some((i) => i.id === a.idea))
    const name = (id: string) => ideas.find((i) => i.id === id)?.name ?? id
    return {
      shaky: progress.filter((p) => p.level === 'learning').map((p) => p.name),
      due: progress.filter((p) => p.isDue).map((p) => p.name),
      mistakes: patterns(mine).slice(0, 8).map((p) => ({ mistake: p.mistake, times: p.times, ideas: p.ideas.map(name) })),
      sureButWrong: [...new Set(falseConfidence(mine).map((a) => name(a.idea)))],
      proven: progress.filter((p) => p.level === 'proven').map((p) => p.name),
      sure: calibration(attempts)[3],
    }
  }

  /** The saved map or notebook, as a lesson the screen already knows how to draw. */
  async picture(what: 'map' | 'progress' | 'notes' | 'lessons', course?: string): Promise<SavedLesson> {
    const steps: unknown[] = []
    if (what === 'lessons') {
      const lines = await this.lessonLines(course)
      if (!lines.length) throw new Problem('There are no lessons yet. Ask what they want to start with.')
      const say = (l: LessonLine) => `"${l.title}": ${l.sheet ? 'cheat sheet' : l.state === 'done' ? 'done' : l.state === 'teacher' ? 'an answer waits for your mark' : l.answered ? `open, ${l.answered} of ${l.of} ${l.read ? 'parts read' : 'answered'}` : 'not started'}`
      for (const [title, list] of Map.groupBy(lines, (l) => l.course)) steps.push({ kind: 'recap', title, say: list.slice(0, 10).map(say).join('; ').slice(0, 1500) })
    } else if (what === 'notes') {
      const [notes, ideas] = await Promise.all([this.notes(), this.ideas()])
      if (!notes.length) throw new Problem('No notes are saved yet. Offer to save the most useful thing from today, in the student\'s own words.')
      for (const n of notes.slice(-40)) steps.push({ kind: 'recap', say: n.text.slice(0, 1500), title: ideas.find((i) => i.id === n.idea)?.name, sources: n.source ? [n.source] : [] })
    } else {
      const scope = what === 'progress' ? undefined : course
      const [ideas, progress, plan, attempts] = await Promise.all([this.weighed(scope), this.progress(scope), this.plan(scope), this.attempts()])
      const { 3: certain, 1: guess } = calibration(attempts)
      if (ideas.length < 2) throw new Problem('The map needs at least two ideas. Read the material or outline the subject, then call save_ideas.')
      const shown = ideas.slice(0, 60)
      const ids = new Set(shown.map((i) => i.id))
      const label = (id: string) => shown.find((i) => i.id === id)!.name.slice(0, 48)
      steps.push({
        kind: 'explain',
        say: what === 'progress' ? ['Everything you have worked on, and how solid it is right now.', certain.of > 2 && `When you said you were **certain**, you were right ${certain.right} of ${certain.of} times.`, guess.of > 2 && `When you called it a guess, ${guess.right} of ${guess.of}.`].filter(Boolean).join(' ') : `Start with **${plan.path[0] ?? label(shown[0]!.id)}**. Tap an idea to see why it matters.`,
        visual: {
          type: 'map',
          ideas: shown.map((i) => {
            const p = progress.find((x) => x.id === i.id)!
            return { id: i.id, label: label(i.id), note: [i.gist, i.importance.reasons.length ? `Matters because ${i.importance.reasons.slice(0, 2).join(' and ')}.` : ''].join(' ').slice(0, 300), state: p.level, due: p.isDue, weight: i.importance.score }
          }),
          links: shown.flatMap((i) => i.needs.filter((n) => ids.has(n)).map((n) => ({ from: n, to: i.id }))).slice(0, 150),
          path: plan.path.map((n) => shown.find((i) => i.name === n)?.id).filter((x) => x !== undefined),
        },
      })
    }
    const title = what === 'lessons' ? 'My lessons' : what === 'notes' ? 'Your notes' : what === 'progress' ? 'What you know so far' : (course ?? 'Your map')
    const { steps: ready } = await this.settle(steps, { id: 'map', name: title }, new Set())
    const lesson: SavedLesson = { ...(what === 'lessons' && { shelf: { ...(course && { course }), lines: (await this.lessonLines(course)).map(({ id: _, ...l }) => l) } }), id: `p-${newId(18)}`, title, purpose: 'show', steps: ready, complete: true, course: course ?? 'General', ideas: [], waiting: [], at: this.now() }
    await this.keepLesson(lesson)
    return lesson
  }
}

export { INTENTS, nextIdea }
