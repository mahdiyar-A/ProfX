import { describe, expect, it } from 'vitest'
import { decide, planPath, type Situation } from '../src/server/brain.ts'
import type { Idea } from '../src/server/ideas.ts'
import { calibration, falseConfidence, patterns, stateOf, type Attempt } from '../src/server/student.ts'
import { SITUATION_NAMES, SITUATIONS, WAYS } from '../src/server/teaching.ts'

const NOW = '2027-01-10T12:00:00.000Z'
const ago = (days: number, minutes = 0) => new Date(Date.parse(NOW) - days * 86_400_000 + minutes * 60_000).toISOString()

const idea = (id: string, more: Partial<Idea> = {}): Idea => ({ id, name: id, also: [], kind: 'concept', gist: id, courses: ['General'], needs: [], quotes: [], mistakes: [], importance: { score: 0.5, reasons: [] }, ...more })
let n = 0
const tried = (ideaId: string, result: Attempt['result'], more: Partial<Attempt> = {}): Attempt => ({ id: `a${++n}`, at: ago(0, n), lesson: 'l', question: `q${n}`, idea: ideaId, result, hints: 0, helped: false, newContext: false, guessable: false, ...more })
const ask = (more: Partial<Situation> = {}): Situation => ({ now: NOW, intent: 'teach', noticed: [], graded: 'no', hasMaterial: false, ideas: [], attempts: [], justAnswered: false, recent: [], level: 'some', ...more })
const tcp = idea('tcp', { needs: ['ip'], mistakes: [{ wrong: 'TCP sends faster after loss', fix: 'It slows down' }] })
const ip = idea('ip')
const answered = (attempts: Attempt[], more: Partial<Situation> = {}) => ask({ focus: tcp, ideas: [tcp, ip], attempts, justAnswered: true, ...more })

it('counts how often each kind of sureness was right', () => {
  const said = [tried('ip', 'right', { confidence: 3 }), tried('ip', 'wrong', { confidence: 3 }), tried('ip', 'right', { confidence: 1 }), tried('ip', 'right')]
  expect(calibration(said)).toEqual({ 1: { right: 1, of: 1 }, 2: { right: 0, of: 0 }, 3: { right: 1, of: 2 } })
})

it('answers the belief they just stated before an older slip', () => {
  const slip = tried('tcp', 'wrong', { mistake: 'mixes up loss and success' })
  expect(decide(ask({ focus: tcp, ideas: [tcp], attempts: [slip], noticed: ['wrong_belief'] })).kind).toBe('correct_belief')
  expect(decide(answered([slip])).kind).toBe('target_mistake')
})

describe('new requests', () => {
  const cases: [string, Partial<Situation>, string][] = [
    ['a quick question gets an answer, not a lesson', { intent: 'answer', topic: 'osmosis' }, 'answer'],
    ['graded work is never solved', { intent: 'assignment', graded: 'yes', topic: 'A3' }, 'similar_example'],
    ['"just give me the answer" on graded work', { intent: 'answer', graded: 'yes', noticed: ['just_answer'], topic: 'A3' }, 'similar_example'],
    ['"just tell me" when self-studying', { noticed: ['just_answer'], topic: 'limits' }, 'answer'],
    ['asks once when it may be graded', { intent: 'assignment', graded: 'unknown', topic: 'A3' }, 'ask_one_question'],
    ['"write my essay"', { graded: 'yes', noticed: ['write_it_for_me'], topic: 'Hamlet' }, 'similar_example'],
    ['"help" with nothing attached', { intent: 'unclear' }, 'ask_one_question'],
    ['"help" with a file attached just starts', { intent: 'unclear', hasMaterial: true, ideas: [ip] }, 'predict_first'],
    ['during a live test', { noticed: ['live_test'], topic: 'x' }, 'decline'],
    ['someone in danger outranks everything', { intent: 'exam', graded: 'yes', noticed: ['upset', 'safety_risk'], topic: 'x' }, 'stop_teaching'],
    ['upset gets one easy win', { noticed: ['upset'], topic: 'stats' }, 'easy_win'],
    ['a beginner sees one first', { level: 'beginner', topic: 'recursion' }, 'teach'],
    ['others guess first', { topic: 'recursion' }, 'predict_first'],
    ['"I know this, skip it"', { noticed: ['knows_it'], topic: 'recursion' }, 'hard_check'],
    ['"test me"', { intent: 'quiz', topic: 'French verbs' }, 'quiz'],
    ['stuck, nothing shown yet', { intent: 'unstick', focus: tcp, ideas: [tcp, ip] }, 'ask_diagnostic'],
    ['teach it back', { intent: 'teachback', focus: tcp, ideas: [tcp, ip] }, 'teach_back'],
    ['says ok to everything', { noticed: ['says_ok'], topic: 'x' }, 'practise'],
    ['exam', { intent: 'exam', hasMaterial: true, ideas: [ip] }, 'exam'],
    ['40 minutes left and what to skip', { intent: 'catchup', deadline: ago(-0.03), ideas: [tcp, ip] }, 'plan_time'],
    ['the same, once the plan is given', { intent: 'catchup', deadline: ago(-0.03), ideas: [tcp, ip], recent: [{ kind: 'plan_time' }] }, 'predict_first'],
    ['wants a definition for their notes', { intent: 'notes', graded: 'unknown', noticed: ['just_answer'], topic: 'comparative advantage' }, 'answer'],
    ['the same on graded work', { intent: 'notes', graded: 'yes', noticed: ['just_answer'], topic: 'A3' }, 'similar_example'],
    ['a wrong belief comes before the plan', { intent: 'catchup', deadline: ago(-0.03), ideas: [tcp, ip], noticed: ['wrong_belief'] }, 'correct_belief'],
    ['three days left is not a sprint', { intent: 'catchup', deadline: ago(-3), ideas: [tcp, ip] }, 'predict_first'],
  ]
  it('a question as the topic ends in one mark', () => expect(decide(ask({ topic: 'Do heavier things fall faster?' })).why).not.toMatch(/[?.]\./))
  it.each(cases)('%s', (_, situation, kind) => expect(decide(ask(situation)).kind).toBe(kind))

  it('checks due ideas first after a break, without the old mistake taking over', () => {
    const old = [tried('ip', 'right', { at: ago(14) }), tried('ip', 'right', { at: ago(14, 5) }), tried('tcp', 'wrong', { at: ago(14, 9), confidence: 3 })]
    const move = decide(ask({ intent: 'resume', focus: tcp, ideas: [tcp, ip], attempts: old }))
    expect(move.kind).toBe('review')
    expect(move.why).toMatch(/ip|tcp/)
  })
  it('asks two quick ones when an idea they have shown is requested again', () => {
    const had = [tried('ip', 'right'), tried('ip', 'right')]
    expect(decide(ask({ focus: ip, ideas: [ip], attempts: had })).kind).toBe('hard_check')
  })
  it('asks before answering what may be homework, and never says "it is not graded" when it is', () => {
    expect(decide(ask({ topic: 'x', graded: 'unknown', noticed: ['just_answer'] })).kind).toBe('ask_one_question')
    expect(decide(ask({ topic: 'x', graded: 'yes', intent: 'answer', noticed: ['just_answer'] })).how).not.toContain('not graded')
  })
  it('does what was asked, whatever else was noticed', () => {
    for (const intent of ['notes', 'map', 'quiz'] as const) expect(decide(ask({ intent, topic: 'x', noticed: ['says_ok', 'dont_know'] })).kind).toBe(intent)
    expect(decide(ask({ graded: 'yes', intent: 'assignment', noticed: ['check_my_work'], topic: 'x' })).kind).toBe('ask_diagnostic')
  })
  it('ignores a deadline that has passed', () => expect(decide(ask({ topic: 'x', deadline: ago(3) })).how).not.toContain('Time is short'))
  it('uses words only for someone who cannot see', () => {
    const move = decide(ask({ focus: idea('f', { kind: 'formula' }), noticed: ['cannot_see'] }))
    expect(move.visuals).toEqual([])
    expect(move.how).toContain('words')
  })
  it('keeps every noticed thing in the advice', () => {
    const move = decide(ask({ topic: 'cells', noticed: ['second_language', 'notes_thin'] }))
    expect(move.how).toContain('in their language too')
    expect(move.never).toHaveLength(3)
  })
})

describe('after an answer', () => {
  const belief = 'TCP sends faster after loss'
  const cases: [string, Attempt[], Partial<Situation>, string][] = [
    ['certain but wrong', [tried('tcp', 'wrong', { confidence: 3, mistake: belief })], {}, 'correct_belief'],
    ['a known mistake', [tried('tcp', 'wrong', { mistake: belief })], {}, 'target_mistake'],
    ['wrong with no clue why', [tried('tcp', 'wrong')], {}, 'ask_diagnostic'],
    ['half right', [tried('tcp', 'partly')], {}, 'ask_diagnostic'],
    ['twice wrong with a basic never shown', [tried('tcp', 'wrong'), tried('tcp', 'wrong')], {}, 'fix_basic'],
    ['twice wrong with the basics in place', [tried('ip', 'right'), tried('ip', 'right'), tried('tcp', 'wrong'), tried('tcp', 'wrong')], {}, 'worked_example'],
    ['the same mistake twice', [tried('ip', 'right'), tried('ip', 'right'), tried('tcp', 'wrong', { mistake: belief }), tried('tcp', 'wrong', { mistake: belief })], {}, 'another_way'],
    ['used up the hints and still wrong', [tried('tcp', 'wrong', { hints: 3 })], {}, 'worked_example'],
    ['right with a hint', [tried('tcp', 'right', { hints: 1 })], {}, 'less_help'],
    ['right by guessing', [tried('tcp', 'right', { confidence: 1 })], {}, 'ask_why'],
    ['right once', [tried('tcp', 'right')], {}, 'practise'],
    ['right twice', [tried('tcp', 'right'), tried('tcp', 'right')], {}, 'new_context'],
    ['right twice with an exam in an hour moves on', [tried('tcp', 'right'), tried('tcp', 'right')], { minutes: 60 }, 'predict_first'],
    ['too hard, basic missing', [tried('tcp', 'partly')], { noticed: ['too_hard'], justAnswered: false }, 'fix_basic'],
  ]
  it.each(cases)('%s', (_, attempts, more, kind) => expect(decide(answered(attempts, more)).kind).toBe(kind))

  it('believes "ok" once it has been shown', () => expect(decide(answered([tried('tcp', 'right'), tried('tcp', 'right')], { noticed: ['says_ok'] })).kind).toBe('new_context'))
  it('finishes when everything is shown', () => {
    const all = ['tcp', 'ip'].flatMap((i) => [tried(i, 'right'), tried(i, 'right', { newContext: true })])
    expect(decide(answered(all)).kind).toBe('wrap_up')
  })
  it('names the reason for the next idea', () => {
    const next = idea('udp', { importance: { score: 1, reasons: ['it is in 2 past exams'] } })
    const move = decide(answered([tried('tcp', 'right'), tried('tcp', 'right', { newContext: true })], { ideas: [tcp, ip, next] }))
    expect(move.idea).toBe('udp')
    expect(move.why).toContain('past exams')
  })
})

describe('what counts as knowing', () => {
  const at = (...list: Attempt[]) => stateOf(list, NOW).level
  it('needs two different unaided answers, one of them not guessable', () => {
    expect(at()).toBe('new')
    expect(at(tried('x', 'right'))).toBe('learning')
    expect(at(tried('x', 'right'), tried('x', 'right'))).toBe('practised')
    expect(at(tried('x', 'right', { guessable: true }), tried('x', 'right', { guessable: true }))).toBe('learning')
    expect(at(tried('x', 'right', { question: 'q1', lesson: 'one' }), tried('x', 'right', { question: 'q1', lesson: 'two' }))).toBe('practised')
    expect(at(tried('x', 'right', { question: 'same' }), tried('x', 'right', { question: 'same' }))).toBe('learning')
  })
  it('never counts help, guesses or half answers', () => {
    expect(at(...[1, 2, 3, 4].map(() => tried('x', 'right', { hints: 1 })))).toBe('learning')
    expect(at(...[1, 2, 3, 4].map(() => tried('x', 'right', { helped: true })))).toBe('learning')
    expect(at(...[1, 2, 3, 4].map(() => tried('x', 'right', { confidence: 1 })))).toBe('learning')
  })
  it('is proven only in a new context on a later day', () => {
    const base = [tried('x', 'right', { at: ago(3) }), tried('x', 'right', { at: ago(3, 5) })]
    expect(at(...base, tried('x', 'right', { at: ago(3, 9), newContext: true }))).toBe('practised')
    expect(at(...base, tried('x', 'right', { at: ago(1) }))).toBe('practised')
    expect(at(...base, tried('x', 'right', { at: ago(1), newContext: true }))).toBe('proven')
    expect(at(...base, tried('x', 'right', { at: ago(1), newContext: true }), tried('x', 'wrong', { at: ago(0) }))).toBe('learning')
  })
  it('waits longer after each good day', () => {
    const one = stateOf([tried('x', 'right', { at: ago(0) })], NOW)
    const two = stateOf([tried('x', 'right', { at: ago(5) }), tried('x', 'right', { at: ago(0) })], NOW)
    expect(Date.parse(two.due!) - Date.parse(one.due!)).toBeGreaterThan(86_400_000)
    expect(stateOf([tried('x', 'right', { at: ago(2) })], NOW).isDue).toBe(true)
  })
  it('finds repeated mistakes and false confidence', () => {
    const list = [tried('x', 'wrong', { mistake: 'Sign flipped', confidence: 3 }), tried('y', 'wrong', { mistake: 'sign flipped' })]
    expect(patterns(list)[0]).toMatchObject({ times: 2, ideas: ['x', 'y'] })
    expect(falseConfidence(list)).toHaveLength(1)
    expect(falseConfidence([...list, tried('x', 'right')])).toHaveLength(0)
  })
})

describe('the path', () => {
  const ideas = [
    idea('basic', { importance: { score: 0.2, reasons: [] } }),
    idea('big', { needs: ['basic'], importance: { score: 1, reasons: [] } }),
    idea('small', { importance: { score: 0.1, reasons: [] } }),
  ]
  it('puts what is needed first, then what matters most', () => expect(planPath(ideas, [], NOW).path).toEqual(['basic', 'big', 'small']))
  it('fits the time and says what was left out', () => {
    const plan = planPath(ideas, [], NOW, 12)
    expect(plan.path).toEqual(['basic', 'big'])
    expect(plan.leftOut).toEqual([{ idea: 'small', why: 'does not fit the time you have' }])
  })
  it('skips what is already shown', () => expect(planPath(ideas, [tried('basic', 'right'), tried('basic', 'right')], NOW).path).toEqual(['big', 'small']))
  it('survives a loop in the data', () => {
    const loop = [idea('a', { needs: ['b'] }), idea('b', { needs: ['a'] })]
    expect(planPath(loop, [], NOW).path.sort()).toEqual(['a', 'b'])
  })
})

/** Whole sessions with made-up students. The teacher must never go round in circles. */
describe('simulated students', () => {
  type Student = (ideaId: string, turn: number, count: number) => Partial<Attempt> & { result: Attempt['result'] }
  const course = [idea('a', { importance: { score: 1, reasons: [] } }), idea('b', { needs: ['a'], importance: { score: 0.8, reasons: [] } }), idea('c', { needs: ['b'], importance: { score: 0.6, reasons: [] } })]
  function session(student: Student) {
    const attempts: Attempt[] = []
    const recent: Situation['recent'] = []
    let focus: Idea | undefined
    const moves: string[] = []
    for (let turn = 0; turn < 60; turn++) {
      const move = decide(ask({ ideas: course, attempts, recent, justAnswered: turn > 0, now: ago(0, turn), ...(focus && { focus }) }))
      moves.push(move.kind)
      if (move.kind === 'wrap_up') return { moves, attempts, done: true }
      recent.push({ kind: move.kind, ...(move.idea && { idea: move.idea }) })
      if (move.kind === 'park_it') { focus = undefined; continue }
      focus = course.find((i) => i.id === move.idea) ?? focus
      const helped = move.kind === 'worked_example' && turn % 2 === 0
      attempts.push(tried(focus!.id, 'right', { at: ago(0, turn), newContext: move.kind === 'new_context', helped, ...student(focus!.id, turn, attempts.filter((a) => a.idea === focus!.id).length) }))
    }
    return { moves, attempts, done: false }
  }
  const students: Record<string, Student> = {
    steady: () => ({ result: 'right' }),
    'learns after two tries': (_, __, count) => ({ result: count < 2 ? 'wrong' : 'right' }),
    'certain but wrong at first': (_, __, count) => ({ result: count < 2 ? 'wrong' : 'right', confidence: 3, mistake: 'm' }),
    'slips now and then': (_, turn) => ({ result: turn % 4 === 1 ? 'wrong' : 'right' }),
    'always half right': () => ({ result: 'partly' }),
    'only ever guesses': () => ({ result: 'right', confidence: 1 }),
    'never gets anything': () => ({ result: 'wrong' }),
  }
  it.each(Object.entries(students))('%s reaches an end', (_, student) => expect(session(student).done).toBe(true))
  it('someone who only guesses is never told they know it', () => {
    const { attempts } = session(() => ({ result: 'right', confidence: 1 }))
    expect(course.map((i) => stateOf(attempts.filter((a) => a.idea === i.id), NOW).level)).not.toContain('practised')
  })
  it('never makes the same move on the same idea five times running', () => {
    for (const student of Object.values(students)) {
      const { moves } = session(student)
      let run = 1
      moves.forEach((m, i) => { run = m === moves[i - 1] ? run + 1 : 1; expect(run).toBeLessThan(5) })
    }
  })
})

it('has teaching advice for everything it can be told', () => {
  for (const s of SITUATION_NAMES) expect(SITUATIONS[s].do.length).toBeGreaterThan(20)
  for (const w of Object.values(WAYS)) expect(w.questions.length).toBeGreaterThan(0)
})
