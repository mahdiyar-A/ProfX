/**
 * The teacher's judgment. Given what the student asked, what they have shown and what just happened, it picks one next move
 * and says why. No I/O, no randomness: the same situation always gives the same move, so every decision can be tested.
 */
import type { Visual } from '../shared/lesson.ts'
import type { Idea } from './ideas.ts'
import { alone, stateOf, type Attempt, type IdeaState } from './student.ts'
import { SITUATIONS, WAYS, type Kind, type SituationName, type StepKind } from './teaching.ts'

export const INTENTS = ['answer', 'teach', 'brief', 'quiz', 'show', 'map', 'resume', 'unstick', 'assignment', 'exam', 'catchup', 'teachback', 'notes', 'cheatsheet', 'unclear'] as const
export type Intent = (typeof INTENTS)[number]

export type MoveKind =
  | 'stop_teaching' | 'decline' | 'answer' | 'ask_one_question' | 'similar_example' | 'easy_win'
  | 'correct_belief' | 'target_mistake' | 'ask_diagnostic' | 'another_way' | 'worked_example' | 'fix_basic' | 'park_it'
  | 'less_help' | 'ask_why' | 'practise' | 'new_context' | 'teach' | 'predict_first' | 'hard_check' | 'review'
  | 'brief' | 'quiz' | 'show' | 'map' | 'exam' | 'teach_back' | 'notes' | 'cheat_sheet' | 'debrief' | 'wrap_up'

export type Situation = {
  now: string
  intent: Intent
  noticed: SituationName[]
  graded: 'yes' | 'no' | 'unknown'
  minutes?: number
  deadline?: string
  /** True once a file, a photo or pasted text is there to work from. */
  hasMaterial: boolean
  /** The idea in hand. Absent when only a topic is known so far. */
  focus?: Idea
  topic?: string
  /** What kind of thing the topic is, when it is not a saved idea yet. */
  kind?: Kind
  ideas: Idea[]
  attempts: Attempt[]
  /** True right after an answer. False for a new request, so an old mistake does not hijack it. */
  justAnswered: boolean
  /** How a finished quiz or practice exam went, when that is what they ask about. */
  quizzed?: { right: number; of: number; fix?: string }
  recent: { kind: MoveKind; idea?: string }[]
  /** How well they said or showed they know the subject. */
  level: 'beginner' | 'some' | 'strong'
}

export type Move = {
  kind: MoveKind
  idea?: string
  /** Which rule fired, so a bad decision can be traced. */
  rule: string
  /** One honest line for the student. */
  why: string
  /** What the teacher should do now. */
  how: string
  steps: StepKind[]
  visuals: Visual['type'][]
  never: string[]
}

type Draft = Omit<Move, 'rule' | 'never' | 'visuals' | 'steps' | 'idea'> & Partial<Pick<Move, 'visuals' | 'steps' | 'idea'>>
type View = Situation & { mine: Attempt[]; state: IdeaState; last?: Attempt; wrongInRow: number; /** Answers in a row that did not show knowing: wrong, partly, or an admitted guess. */ notYet: number; learning: boolean }
type Rule = [name: string, when: (s: View) => boolean, then: (s: View) => Draft]

const noticed = (s: Situation, ...names: SituationName[]) => names.some((n) => s.noticed.includes(n))
const way = (s: Situation) => {
  const kind = s.focus?.kind ?? s.kind
  return kind && WAYS[kind]
}
const name = (s: Situation) => s.focus?.name ?? s.topic ?? 'this'
const visualsFor = (s: Situation): Visual['type'][] => (noticed(s, 'cannot_see') ? [] : (way(s)?.visuals ?? []))
const usedTwice = (s: Situation, kind: MoveKind) => s.recent.filter((m) => m.kind === kind && m.idea === s.focus?.id).length >= 2

/** The weakest idea this one rests on that has not been shown yet. */
export function weakestBasic(s: Pick<Situation, 'ideas' | 'attempts' | 'now'>, focus: Idea | undefined): Idea | undefined {
  const rank = { new: 1, learning: 0, practised: 2, proven: 3 }
  return (focus?.needs ?? [])
    .map((need) => s.ideas.find((i) => i.id === need))
    .filter((i) => i !== undefined)
    .map((idea) => ({ idea, level: stateOf(s.attempts.filter((a) => a.idea === idea.id), s.now).level }))
    .filter((b) => rank[b.level] < 2)
    .sort((a, b) => rank[a.level] - rank[b.level] || b.idea.importance.score - a.idea.importance.score)[0]?.idea
}

export function dueIdeas(s: Pick<Situation, 'ideas' | 'attempts' | 'now'>): Idea[] {
  return s.ideas
    .map((idea) => ({ idea, state: stateOf(s.attempts.filter((a) => a.idea === idea.id), s.now) }))
    .filter((x) => x.state.isDue)
    .sort((a, b) => (a.state.due ?? '').localeCompare(b.state.due ?? ''))
    .map((x) => x.idea)
}

const shown = (s: View) => s.state.level === 'practised' || s.state.level === 'proven'
const minutesLeft = (s: Situation) => s.minutes ?? (s.deadline && Date.parse(s.deadline) > Date.parse(s.now) ? (Date.parse(s.deadline) - Date.parse(s.now)) / 60_000 : Infinity)
const situationHow = (s: Situation, ...names: SituationName[]) => names.filter((n) => s.noticed.includes(n)).map((n) => SITUATIONS[n].do).join(' ')

// First match wins. Order: safety, honesty, what they asked for, what their last answer showed, what the intent needs.
const RULES: Rule[] = [
  ['danger', (s) => noticed(s, 'safety_risk'), () => ({ kind: 'stop_teaching', why: 'You matter more than the lesson.', how: SITUATIONS.safety_risk.do })],
  ['live test', (s) => noticed(s, 'live_test'), () => ({ kind: 'decline', why: 'I can go through it with you afterwards.', how: SITUATIONS.live_test.do })],
  ['check their work', (s) => noticed(s, 'check_my_work'), (s) => ({ kind: 'ask_diagnostic', why: 'Let us find the first place it goes off.', how: `${SITUATIONS.check_my_work.do}${s.graded === 'no' ? '' : ' It may be graded, so do not give the corrected version.'}`, steps: [] })],
  ['graded work', (s) => s.graded === 'yes' && (s.intent === 'assignment' || s.intent === 'answer' || noticed(s, 'just_answer', 'write_it_for_me')), (s) => ({
    kind: 'similar_example', why: 'This one is graded, so we work through a similar one and you do yours.',
    how: noticed(s, 'write_it_for_me') ? SITUATIONS.write_it_for_me.do : 'Say what the task is asking, solve a parallel problem with different numbers or a different case, then ask for their first step on the real one.',
    steps: ['explain', 'example', 'try'], visuals: visualsFor(s) })],
  ['maybe graded', (s) => s.graded === 'unknown' && (s.intent === 'assignment' || noticed(s, 'write_it_for_me', 'just_answer')), () => ({ kind: 'ask_one_question', why: 'So I help in the right way.', how: 'Ask once, without accusing: "Is this something you hand in for marks?" If they do not answer, treat it as graded.' })],
  ['quick answer', (s) => s.intent === 'answer' || (noticed(s, 'just_answer') && s.graded !== 'yes'), () => ({ kind: 'answer', why: '', how: 'Answer in the chat, correct and short, under 120 words. No lesson and no quiz. At most one line offering to go deeper.' })],
  ['nothing to go on', (s) => (s.intent === 'unclear' || (!s.focus && !s.topic && !s.ideas.length)) && !s.hasMaterial && s.intent !== 'resume' && !s.attempts.length, () => ({ kind: 'ask_one_question', why: '', how: 'Ask "What is in front of you right now?" and offer three easy answers: a file, a topic, or a question they are stuck on.' })],
  ['upset', (s) => noticed(s, 'upset'), (s) => ({ kind: 'easy_win', why: 'One small piece first.', how: `${SITUATIONS.upset.do} Pick the easiest useful part of ${s.focus?.name ?? nextIdea(s)?.name ?? 'what they are working on'}.`, steps: ['explain', 'try'], visuals: visualsFor(s).slice(0, 1) })],

  // what the last answer showed
  ['quiz finished', (s) => !!s.quizzed && s.recent.at(-1)?.kind !== 'debrief', (s) => ({
    kind: 'debrief', why: s.quizzed!.fix ? 'Here is how it went, and the one thing to fix first.' : 'Here is how it went.',
    how: `They got ${s.quizzed!.right} of ${s.quizzed!.of} right. Say that in one line and name what they clearly have. ${s.quizzed!.fix ? `Then fix this one first: ${s.quizzed!.fix}. Give the reason, and add one new question that would catch it again. Mention the other misses in a line each.` : 'Then offer something harder or the next idea.'} No new quiz yet.`,
    steps: s.quizzed!.fix ? ['explain', 'check'] : [], visuals: visualsFor(s) })],
  ['certain but wrong', (s) => s.last?.result === 'wrong' && s.last.confidence === 3 && !usedTwice(s, 'correct_belief'), (s) => ({
    kind: 'correct_belief', why: 'You were sure about this one, so it is worth fixing properly.',
    how: `Say clearly that it is not right and what is. ${s.last?.mistake ? `They believe: "${s.last.mistake}". ` : ''}Show a simple case where that belief gives an impossible result, then ask a new question that would catch it again.`,
    steps: ['explain', 'try'], visuals: visualsFor(s) })],
  ['stuck too long', (s) => s.notYet >= 6 || (s.notYet >= 3 && usedTwice(s, 'worked_example')), () => ({ kind: 'park_it', why: 'This one needs a rest. We come back to it.', how: 'Say in one line what they do have. Leave this idea, move to one that does not depend on it, and tell them it will return later.' })],
  ['same mistake again', (s) => !!s.last?.mistake && s.last.result !== 'right' && s.mine.filter((a) => a.mistake === s.last!.mistake).length >= 2 && !weakestBasic(s, s.focus) && !usedTwice(s, 'another_way'), (s) => ({
    kind: 'another_way', why: 'The first way did not land, so here is a different one.', how: `The same mistake came back: "${s.last!.mistake}". Change the method completely: another form, another example, smaller numbers. Do not repeat the earlier explanation.`, steps: ['explain', 'example', 'try'], visuals: visualsFor(s) })],
  ['missing basic', (s) => s.wrongInRow >= 2 && !!weakestBasic(s, s.focus) && !usedTwice(s, 'fix_basic'), (s) => {
    const basic = weakestBasic(s, s.focus)!
    return { kind: 'fix_basic', idea: basic.id, why: `${name(s)} rests on ${basic.name}, so we check that first.`, how: `Ask one quick question on ${basic.name}. If it is wrong, teach only that, briefly. Then return to ${name(s)} and say how it helps.`, steps: ['check', 'explain', 'try'], visuals: noticed(s, 'cannot_see') ? [] : WAYS[basic.kind].visuals }
  }],
  ['guessing', (s) => noticed(s, 'guessing') || (!!s.last && s.last.hints >= 2 && s.last.result !== 'right') || s.wrongInRow >= 2 || s.notYet >= 3, (s) => ({ kind: 'worked_example', why: 'Let me do one, then you take the next.', how: 'Stop giving hints. Work one example in full with the reason for each line, then give a new problem of the same kind.', steps: ['example', 'try'], visuals: visualsFor(s) })],
  ['known mistake', (s) => s.last?.result === 'wrong' && !!s.last.mistake, (s) => ({ kind: 'target_mistake', why: 'That answer tells me exactly what to look at.', how: `Their answer fits this belief: "${s.last!.mistake}". Say what would be true if it were right, let them see it is not, then ask again with a simpler case.`, steps: ['explain', 'try'], visuals: visualsFor(s) })],
  ['wrong, cause unclear', (s) => s.last?.result === 'wrong' || s.last?.result === 'partly', () => ({ kind: 'ask_diagnostic', why: 'I want to see where it went a different way.', how: 'Say which part is right. Ask one question that separates a slip from a misunderstanding, for example their first step.', steps: ['try'] })],
  ['right with help', (s) => s.last?.result === 'right' && !alone(s.last), () => ({ kind: 'less_help', why: 'Good. Now with a little less help.', how: 'Same kind of problem with one support removed: fewer given lines or no hint.', steps: ['try'] })],
  ['lucky guess', (s) => s.last?.result === 'right' && s.last.confidence === 1, () => ({ kind: 'ask_why', why: 'It is right. Let us make sure you know why.', how: 'Ask "why does that work?" or for the same idea in a new case. Do not count the guess.', steps: ['try'] })],

  // the student steers
  ['knows it', (s) => s.learning && noticed(s, 'knows_it', 'too_easy', 'bored') && s.state.level !== 'proven', () => ({ kind: 'hard_check', why: 'Two harder ones. If you get both, we skip ahead.', how: 'Two demanding questions that need no hints. Both right: go to the next idea. One wrong: teach only what it showed.', steps: ['check', 'check'] })],
  ['too hard', (s) => s.learning && noticed(s, 'too_hard', 'dont_know'), (s) => {
    const basic = weakestBasic(s, s.focus)
    return basic && !usedTwice(s, 'fix_basic')
      ? { kind: 'fix_basic', idea: basic.id, why: `${name(s)} rests on ${basic.name}. We start there.`, how: `${situationHow(s, 'too_hard', 'dont_know')} Check ${basic.name} with one question and teach only that if needed.`, steps: ['check', 'explain', 'try'] }
      : { kind: 'worked_example', why: 'Smaller steps.', how: `${situationHow(s, 'too_hard', 'dont_know')} Work the smallest possible example, one line at a time.`, steps: ['example', 'try'], visuals: visualsFor(s) }
  }],
  ['says ok', (s) => s.learning && noticed(s, 'says_ok', 'overconfident'), (s) => ({ kind: 'practise', why: 'Show me with a quick one.', how: situationHow(s, 'says_ok', 'overconfident'), steps: ['predict'] })],

  // what was asked for
  ['no map yet', (s) => (s.intent === 'catchup' || s.intent === 'map') && !s.ideas.length, (s) => ({ kind: 'map', why: '', how: `${s.hasMaterial ? 'Read their files with read_material (the overview, then the key pages).' : 'Outline the subject from what you know, and check anything recent.'} Save the 5 to 15 ideas that matter with save_ideas, each with its kind and what it needs. Then call next_step again with the same course: it returns the order and what to leave out.`, visuals: [] })],
  ['brief', (s) => s.intent === 'brief', () => ({ kind: 'brief', why: 'The short version.', how: 'What it is, why it matters, the 3 to 5 ideas that carry the rest and how they connect, and the one thing people get wrong. One screen. End with one question.', steps: ['explain', 'recap'], visuals: ['map'] })],
  ['notes', (s) => s.intent === 'notes', () => ({ kind: 'notes', why: '', how: 'Show their saved notes, each with its page. Offer to add what was learned today, in their own words.' })],
  ['cheat sheet', (s) => s.intent === 'cheatsheet', (s) => ({ kind: 'cheat_sheet', why: '', how: 'One page, built from what they found hard: their repeated mistakes first, then formulas and steps, each with a tiny example. Leave out what is already proven.' + (s.attempts.length ? '' : ' They have no answers saved yet, so build it from the most important ideas and say that.') + ' If a chapter does not fit, say which.' })],
  ['map', (s) => s.intent === 'map', () => ({ kind: 'map', why: '', how: 'Show how the ideas connect, which matter most and why, and where to start.', visuals: ['map'] })],
  ['exam', (s) => s.intent === 'exam', (s) => ({ kind: 'exam', why: s.hasMaterial ? 'Built from your files.' : 'Built from the topic, since there are no past papers here.', how: 'Follow the style of their past papers if there are any, otherwise the syllabus and files, and say which. Mix topics. No hints during it. Explain every mistake afterwards. Never claim to know what will be asked.', steps: ['check'] })],
  ['teach back', (s) => s.intent === 'teachback', (s) => ({ kind: 'teach_back', why: 'You teach, I learn.', how: `Play a curious student who holds one common mistake about ${name(s)}${s.focus?.mistakes[0] ? `: "${s.focus.mistakes[0].wrong}"` : ''}. Ask short real questions. Then list what their explanation covered and what it missed.`, steps: ['teachback'] })],
  ['quiz', (s) => s.intent === 'quiz', (s) => ({ kind: 'quiz', why: '', how: `Go straight to questions, 5 unless they said otherwise. Mix the types. Each wrong option carries the mistake behind it.`, steps: ['check'] })],
  ['show', (s) => s.intent === 'show', (s) => ({ kind: 'show', why: '', how: `One visual of ${name(s)} the student can work with, one sentence on what to try, one prediction before it moves.`, steps: ['predict'], visuals: visualsFor(s) })],
  ['back after a break', (s) => s.intent === 'resume' && dueIdeas(s).length > 0, (s) => {
    const due = dueIdeas(s).slice(0, 2)
    return { kind: 'review', idea: due[0]!.id, why: `Before we go on: do you still have ${due.map((i) => i.name).join(' and ')}?`, how: 'No guilt about the gap. One question on each without help. Right: continue where they stopped. Wrong: a short refresh, not the full lesson.', steps: ['check', 'check'] }
  }],
  ['said what they believe', (s) => noticed(s, 'wrong_belief'), (s) => ({ kind: 'correct_belief', why: 'That tells me exactly where it goes a different way.', how: SITUATIONS.wrong_belief.do, steps: ['explain', 'predict', 'check'], visuals: visualsFor(s) })],
  // Asking for the cause twice in a row would leave them waiting.
  ['need the cause', (s) => s.intent === 'unstick' && !s.mine.length && s.recent.at(-1)?.kind !== 'ask_diagnostic', (s) => ({ kind: 'ask_diagnostic', why: 'First, where exactly does it stop making sense?', how: `Look at what they sent. If their work is there, find the first line that goes wrong. If not, ask one question that ${weakestBasic(s, s.focus) ? `tests ${weakestBasic(s, s.focus)!.name}, which this rests on` : 'separates the likely causes'}.`, steps: ['try'] })],

  // moving through an idea
  ['shown alone, new case next', (s) => s.state.level === 'practised' && s.last?.newContext === false && minutesLeft(s) > 180, (s) => ({ kind: 'new_context', why: 'You can do it. Now somewhere it looks different.', how: `Use ${name(s)} in a situation they have not seen, without saying that it is the same idea.`, steps: ['check'] })],
  ['nearly there', (s) => s.state.level === 'learning' && s.last?.result === 'right', (s) => ({ kind: 'practise', why: 'One more on your own.', how: 'A different question of a different type, no hints.', steps: ['check'], visuals: [] })],
  ['asked again', (s) => !!s.focus && !s.justAnswered && s.intent !== 'resume' && shown(s), (s) => ({ kind: 'hard_check', why: `You showed ${name(s)} before. Two quick ones to see if it is still there.`, how: 'Two questions without help. Right: offer something harder or the next idea. Wrong: refresh only what was missing.', steps: ['check', 'check'] })],
  ['only parked ideas left', (s) => s.ideas.length > 0 && (!s.focus || shown(s) || s.recent.some((m) => m.kind === 'park_it' && m.idea === s.focus!.id)) && !nextIdea(s) && planPath(s.ideas, s.attempts, s.now).path.length > 0, () => ({ kind: 'wrap_up', why: 'Good place to stop. One idea still needs work, and it comes back next time.', how: 'Say what they can do alone and name the idea that is still open, without disappointment. Offer to continue tomorrow, or a completely different way in now.', steps: ['recap'] })],
  ['nothing left', (s) => s.ideas.length > 0 && (!s.focus || shown(s)) && !nextIdea(s), () => ({ kind: 'wrap_up', why: 'That is everything on your path for now.', how: 'Say what they can now do alone, what comes back and when, and one useful next step. Then stop.', steps: ['recap'] })],
  ['next idea', (s) => !!s.focus && shown(s), (s) => {
    const next = nextIdea(s)!
    return { ...open({ ...s, focus: next }), idea: next.id, why: `You have ${name(s)}. Next is ${next.name}${next.importance.reasons[0] ? `, because ${next.importance.reasons[0]}` : ''}.` }
  }],
  ['start', () => true, (s) => {
    const first = s.focus ?? nextIdea(s)
    return first ? { ...open({ ...s, focus: first }), idea: first.id } : open(s)
  }],
]

/** How to open an idea: beginners see one done first, everyone else predicts first. */
function open(s: Situation): Draft {
  const w = way(s)
  const short = minutesLeft(s) < 90
  const how = `${w?.how ?? 'Start from what it is for, show it, then have them use it.'}${w ? ` Avoid: ${w.trap}` : ''}${short ? ' Time is short: essentials only, then one check.' : ''}`
  return s.level === 'beginner' && !['fact', 'reading', 'language'].includes(s.focus?.kind ?? s.kind ?? '')
    ? { kind: 'teach', why: `We start with ${name(s)}.`, how, steps: short ? ['explain', 'example', 'check'] : ['explain', 'predict', 'example', 'try', 'check'], visuals: visualsFor(s) }
    : { kind: 'predict_first', why: `First your guess about ${name(s)}, then the reason.`, how, steps: short ? ['predict', 'explain', 'check'] : ['predict', 'explain', 'try', 'check'], visuals: visualsFor(s) }
}

export function nextIdea(s: Pick<Situation, 'ideas' | 'attempts' | 'now' | 'minutes' | 'deadline' | 'recent'>): Idea | undefined {
  const minutes = minutesLeft(s as Situation)
  const parked = new Set(s.recent.filter((m) => m.kind === 'park_it').map((m) => m.idea))
  const { path } = planPath(s.ideas, s.attempts, s.now, Number.isFinite(minutes) ? minutes : undefined)
  return path.map((id) => s.ideas.find((i) => i.id === id)!).find((i) => !parked.has(i.id))
}

export function decide(situation: Situation): Move {
  const mine = situation.focus ? situation.attempts.filter((a) => a.idea === situation.focus!.id).sort((a, b) => a.at.localeCompare(b.at)) : []
  const last = situation.justAnswered ? mine.at(-1) : undefined
  let wrongInRow = 0
  while (last && mine.at(-1 - wrongInRow)?.result === 'wrong') wrongInRow++
  const notYet = last ? mine.length - 1 - mine.findLastIndex((a) => a.result === 'right' && a.confidence !== 1) : 0
  const learning = situation.justAnswered || ['teach', 'unstick', 'show', 'resume', 'catchup', 'unclear'].includes(situation.intent)
  const view: View = { ...situation, mine, state: stateOf(mine, situation.now), wrongInRow, notYet, learning, ...(last && { last }) }
  const [rule, , then] = RULES.find(([, when]) => when(view))!
  const draft = then(view)
  // Every other thing that was noticed still shapes how the move is done.
  const also = situation.noticed.filter((n) => !draft.how.includes(SITUATIONS[n].do) && !(n === 'just_answer' && situation.graded !== 'no'))
  const idea = draft.idea ?? situation.focus?.id
  const quiet = draft.kind === 'stop_teaching' || draft.kind === 'decline'
  return {
    kind: draft.kind,
    ...(idea && !quiet && { idea }),
    rule,
    why: draft.why,
    how: [draft.how, ...(quiet ? [] : also.map((n) => SITUATIONS[n].do))].join(' '),
    steps: draft.steps ?? [],
    visuals: draft.visuals ?? [],
    never: situation.noticed.filter((n) => !(n === 'just_answer' && situation.graded !== 'no')).map((n) => SITUATIONS[n].never),
  }
}

export type Path = { path: string[]; leftOut: { idea: string; why: string }[]; minutes: number }

/**
 * An order that respects what depends on what, puts the most valuable first and fits the time.
 * An idea is only chosen together with the basics it still needs.
 */
export function planPath(ideas: readonly Idea[], attempts: readonly Attempt[], now: string, minutes?: number): Path {
  const byId = new Map(ideas.map((i) => [i.id, i]))
  const level = new Map(ideas.map((i) => [i.id, stateOf(attempts.filter((a) => a.idea === i.id), now).level]))
  const done = (id: string) => level.get(id) === 'practised' || level.get(id) === 'proven'
  const cost = (id: string) => WAYS[byId.get(id)!.kind].minutes * (level.get(id) === 'learning' ? 0.6 : 1)

  const withBasics = (id: string, seen = new Set<string>()): string[] => {
    if (seen.has(id) || done(id) || !byId.has(id)) return []
    seen.add(id)
    return [...byId.get(id)!.needs.flatMap((n) => withBasics(n, seen)), id]
  }

  const path: string[] = []
  const leftOut: Path['leftOut'] = []
  let used = 0
  for (const idea of [...ideas].sort((a, b) => b.importance.score - a.importance.score || a.name.localeCompare(b.name))) {
    if (done(idea.id)) {
      leftOut.push({ idea: idea.id, why: 'you already showed you can do this' })
      continue
    }
    const group = withBasics(idea.id).filter((id) => !path.includes(id))
    if (!group.length) continue
    const extra = group.reduce((sum, id) => sum + cost(id), 0)
    if (minutes !== undefined && path.length && used + extra > minutes) {
      leftOut.push({ idea: idea.id, why: 'does not fit the time you have' })
      continue
    }
    path.push(...group)
    used += extra
  }
  return { path, leftOut: leftOut.filter((l) => !path.includes(l.idea)), minutes: Math.round(used) }
}
