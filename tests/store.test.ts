import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Conflict, postgresStore, sqliteStore, type Store } from '../src/server/store.ts'

const makers: [string, () => Promise<Store>][] = [
  ['SQLite', async () => sqliteStore(':memory:')],
  ['Postgres', async () => {
    const db = new PGlite()
    return postgresStore((sql, args) => db.query(sql, args), () => db.close())
  }],
]

describe.each(makers)('%s', (_, make) => {
  let store: Store
  beforeAll(async () => { store = await make() }, 60_000)
  afterAll(() => store.close())

  it('saves, reads and lists', async () => {
    expect(await store.get('s1', 'idea', 'x')).toBeUndefined()
    expect(await store.put('s1', 'idea', 'x', { a: 'é "quoted"' }, 'new')).toBe(1)
    expect(await store.get('s1', 'idea', 'x')).toEqual({ id: 'x', value: { a: 'é "quoted"' }, rev: 1 })
    expect(await store.list('s1', 'idea')).toHaveLength(1)
  })
  it('never lets two writers overwrite each other', async () => {
    await store.put('s1', 'lesson', 'l', { n: 1 }, 'new')
    await expect(store.put('s1', 'lesson', 'l', { n: 9 }, 'new')).rejects.toThrow(Conflict)
    expect(await store.put('s1', 'lesson', 'l', { n: 2 }, 1)).toBe(2)
    await expect(store.put('s1', 'lesson', 'l', { n: 3 }, 1)).rejects.toThrow(Conflict)
    expect(await store.put('s1', 'lesson', 'l', { n: 4 }, 'any')).toBe(3)
  })
  it('keeps students apart and forgets only the one who asked', async () => {
    await store.put('s2', 'note', 'n', { t: 1 }, 'new')
    await store.put('*', 'link', 'lesson1', 's1', 'new')
    await store.put('*', 'link', 'lesson2', 's2', 'new')
    expect(await store.list('s1', 'note')).toEqual([])
    expect(await store.size('s2')).toBeGreaterThan(0)
    await store.forget('s1')
    expect(await store.list('s1', 'idea')).toEqual([])
    expect(await store.get('*', 'link', 'lesson1')).toBeUndefined()
    expect(await store.get('*', 'link', 'lesson2')).toBeDefined()
    expect(await store.list('s2', 'note')).toHaveLength(1)
  })
  it('removes people who have not been back', async () => {
    await store.put('old', 'student', 'old', { seen: '2026-01-01' }, 'new')
    await store.put('here', 'student', 'here', { seen: '2026-12-01', profile: { goal: 'pass the final' } }, 'new')
    expect(await store.expire('2026-06-01')).toBe(1)
    expect(await store.get('here', 'student', 'here')).toBeDefined()
  })
})
