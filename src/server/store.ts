/** Keeps JSON records per student. SQLite on a computer, Postgres when hosted; both behave the same. */
import { DatabaseSync } from 'node:sqlite'

export type Kind = 'student' | 'file' | 'pages' | 'image' | 'idea' | 'lesson' | 'attempt' | 'note' | 'findings' | 'link'
export type Doc<T> = { id: string; value: T; rev: number }

export interface Store {
  get<T>(student: string, kind: Kind, id: string): Promise<Doc<T> | undefined>
  list<T>(student: string, kind: Kind): Promise<Doc<T>[]>
  /** Ids and sizes, oldest first, without opening the records. */
  sizes(student: string, kind: Kind): Promise<{ id: string; bytes: number }[]>
  /** `expect` is the revision that was read, 'new' for a record that must not exist yet, or 'any'. Throws Conflict. */
  put(student: string, kind: Kind, id: string, value: unknown, expect: number | 'new' | 'any'): Promise<number>
  remove(student: string, kind: Kind, id: string): Promise<void>
  forget(student: string): Promise<void>
  /** Bytes kept for one student. */
  size(student: string): Promise<number>
  /** Removes students who have not been back since the date. */
  expire(before: string): Promise<number>
  close(): Promise<void>
}

export class Conflict extends Error {
  constructor(kind: Kind, id: string) {
    super(`${kind} ${id} was changed by someone else at the same moment`)
    this.name = 'Conflict'
  }
}

type Row = { id: string; value: string; rev: number }
type Run = (sql: string, args: (string | number)[]) => Promise<Record<string, unknown>[]>

const TABLE = `create table if not exists records (
  student text not null, kind text not null, id text not null, value text not null,
  rev integer not null, at text not null, primary key (student, kind, id))`

/** Uses only SQL that both databases understand, so there is one implementation to trust. */
class SqlStore implements Store {
  readonly #run: Run
  readonly #end: () => Promise<void>
  constructor(run: Run, end: () => Promise<void>) {
    this.#run = run
    this.#end = end
  }
  async get<T>(student: string, kind: Kind, id: string) {
    const [row] = (await this.#run('select id, value, rev from records where student = $1 and kind = $2 and id = $3', [student, kind, id])) as Row[]
    return row && { id: row.id, value: JSON.parse(row.value) as T, rev: Number(row.rev) }
  }
  async list<T>(student: string, kind: Kind) {
    const rows = (await this.#run('select id, value, rev from records where student = $1 and kind = $2 order by at, id', [student, kind])) as Row[]
    return rows.map((r) => ({ id: r.id, value: JSON.parse(r.value) as T, rev: Number(r.rev) }))
  }
  async sizes(student: string, kind: Kind) {
    return (await this.#run('select id, length(value) as bytes from records where student = $1 and kind = $2 order by at, id', [student, kind])).map((r) => ({ id: String(r.id), bytes: Number(r.bytes) }))
  }
  async put(student: string, kind: Kind, id: string, value: unknown, expect: number | 'new' | 'any') {
    const text = JSON.stringify(value)
    const now = new Date().toISOString()
    const insert = 'insert into records (student, kind, id, value, rev, at) values ($1, $2, $3, $4, 1, $5) on conflict (student, kind, id) do'
    const rows =
      expect === 'new'
        ? await this.#run(`${insert} nothing returning rev`, [student, kind, id, text, now])
        : expect === 'any'
          ? await this.#run(`${insert} update set value = excluded.value, rev = records.rev + 1 returning rev`, [student, kind, id, text, now])
          : await this.#run('update records set value = $4, rev = rev + 1 where student = $1 and kind = $2 and id = $3 and rev = $5 returning rev', [student, kind, id, text, expect])
    if (!rows[0]) throw new Conflict(kind, id)
    return Number(rows[0].rev)
  }
  async remove(student: string, kind: Kind, id: string) {
    await this.#run('delete from records where student = $1 and kind = $2 and id = $3', [student, kind, id])
  }
  async forget(student: string) {
    // Links point from a lesson to its student and are stored under a shared owner.
    await this.#run("delete from records where student = '*' and kind = 'link' and value = $1", [JSON.stringify(student)])
    await this.#run('delete from records where student = $1', [student])
  }
  async size(student: string) {
    const [row] = await this.#run('select coalesce(sum(length(value)), 0) as bytes from records where student = $1', [student])
    return Number(row?.bytes ?? 0)
  }
  async expire(before: string) {
    // Upload links open more than a lesson link does, so they only live for a day or two.
    await this.#run("delete from records where student = '*' and kind = 'link' and id like 'u-%' and at < $1", [new Date(Date.now() - 86_400_000).toISOString()])
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString()
    const all = await this.#run("select id, value, exists (select 1 from records r where r.student = s.student and r.kind <> 'student') as used from records s where student <> '*' and kind = 'student'", [])
    const gone = all.filter((r) => {
      const { seen = '', profile, times, facts } = JSON.parse(String(r.value)) as { seen?: string; profile?: object; times?: object; facts?: object }
      // Someone who opened ProfX once and told it nothing leaves only an empty record behind.
      const empty = !r.used && !Object.keys({ ...profile, ...times, ...facts }).length
      return seen < (empty ? twoDaysAgo : before)
    })
    for (const r of gone) await this.forget(String(r.id))
    return gone.length
  }
  close() {
    return this.#end()
  }
}

export function sqliteStore(path: string): Store {
  const db = new DatabaseSync(path)
  db.exec('pragma journal_mode = wal; pragma busy_timeout = 4000')
  db.exec(TABLE)
  const run: Run = async (sql, args) => {
    // SQLite numbers its parameters as ?1, Postgres as $1.
    const statement = db.prepare(sql.replace(/\$(\d)/g, '?$1'))
    return statement.all(...args) as Record<string, unknown>[]
  }
  return new SqlStore(run, async () => db.close())
}

export type Query = (sql: string, args: (string | number)[]) => Promise<{ rows: unknown[] }>

export async function postgresStore(query: Query, end: () => Promise<void>): Promise<Store> {
  await query(TABLE, [])
  return new SqlStore(async (sql, args) => (await query(sql, args)).rows as Record<string, unknown>[], end)
}

export async function openStore(databaseUrl: string | undefined, path: string): Promise<Store> {
  if (!databaseUrl) return sqliteStore(path)
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 })
  pool.on('error', (error) => console.error('database connection lost:', error.message))
  return postgresStore((sql, args) => pool.query(sql, args), () => pool.end())
}
