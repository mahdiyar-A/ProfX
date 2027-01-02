/**
 * The teacher's judgment. Given what the student asked, what they have shown and what just happened, it picks one next move
 * and says why. No I/O, no randomness: the same situation always gives the same move, so every decision can be tested.
 */
import type { Visual } from '../shared/lesson.ts'
import type { Idea } from './ideas.ts'
import { readSitting, type Sitting } from './sitting.ts'
import { alone, stateOf, type Attempt, type IdeaState } from './student.ts'
import { HELP, INTENTS, type Help, type Intent } from './help.ts'
import { SITUATIONS, WAYS, type Kind, type SituationName, type StepKind } from './teaching.ts'

export { INTENTS, type Intent }
/** quick: a loose question, only explained. read: in order, without questions. study: taught, asked and brought back. */
export const MODES = ['quick', 'read', 'study'] as const
export type Mode = (typeof MODES)[number]

export type MoveKind =
  | 'stop_teaching' | 'decline' | 'answer' | 'ask_one_question' | 'similar_example' | 'easy_win'
  | 'correct_belief' | 'target_mistake' | 'ask_diagnostic' | 'another_way' | 'worked_example' | 'fix_basic' | 'park_it'
  | 'less_help' | 'ask_why' | 'practise' | 'new_context' | 'teach' | 'predict_first' | 'hard_check' | 'review'
  | 'plan_time' | 'brief' | 'quiz' | 'show' | 'map' | 'exam' | 'teach_back' | 'notes' | 'cheat_sheet' | 'debrief' | 'check_first' | 'wrap_up'
  | 'take_a_break' | 'zoom_out' | 'read' | 'coach' | 'plan_week'

export type Situation = {
  now: string
  intent: Intent
  noticed: SituationName[]
  graded: 'yes' | 'no' | 'unknown'
  minutes?: number
  deadline?: string
  /** True once a file, a photo or pasted text is there to work from. */
  hasMaterial: boolean
  /** They brought something with this request. Course files saved earlier are not their draft or their marked test. */
  attached?: boolean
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
  quizzed?: { right: number; of: number; /** Left empty when it was handed in. */ blank?: number; fix?: string; waiting: boolean }
  /** They are in the middle of a quiz or practice exam, and that is what they ask about. */
  quizOpen?: boolean
  /** The open lesson still waits for a first answer. */
  lessonOpen?: boolean
  /** They named the idea in hand themselves, so it is where they want to be. */
  named?: boolean
  /** Studying unless said otherwise. */
  mode?: Mode
  /** What to read next, and how much of the map they have read. */
  reading?: { next: string[]; read: number; of: number }
  /** Something they were reading and did not finish. */
  bookmark?: { lesson: string; title: string; at: number; of: number }
  /** Lessons they began and did not finish, when they come back without saying which one. */
  choose?: { title: string; answered: number; of: number; read?: true }[]
  /** Questions in the lesson in hand that were passed over. `asked` counts how often that was said since the last answer. */
  skipped?: { lesson: string; idea?: string; title: string; left: number; ask: string; asked: number; test: boolean; picked: boolean }
  /** The last lesson was opened and never answered. */
  unstarted?: { id: string; title: string }
  /** The plan for today, when an exam is near. `last` is the day before it. */
  plan?: { today: string[]; last: boolean }
  /** Ways that were tried on this idea before it was put aside, in an earlier sitting. */
  tried?: MoveKind[]
  /** They named only the course itself, so there is no single idea to teach yet. */
  wholeCourse?: boolean
  /** Moves made in this sitting. */
  recent: { kind: MoveKind; idea?: string; then?: string; rule?: string }[]
  /** A quiz is running or nobody acts on this move, so the sitting is not commented on. */
  quiet?: boolean
  /** How well they said or showed they know the subject. */
  level: 'beginner' | 'some' | 'strong'
}

export type Move = {
  kind: MoveKind
  idea?: string
  /** The idea to go on with once this one holds. */
  then?: string
  /** What the whole sitting shows, with the evidence. */
  seen?: string
  /** Quick, read or study: the teacher asks questions only in the last. */
  mode: Mode
  /** Which rule fired, so a bad decision can be traced. */
  rule: string
  /** One honest line for the student. */
  why: string
  /** What the teacher should do now. */
  how: string
  steps: StepKind[]
  visuals: Visual['type'][]
  never: string[]
  /** What the student has in hand when this kind of help is done. */
  done?: string
}

type Draft = Pick<Move, 'kind' | 'why' | 'how'> & Partial<Pick<Move, 'visuals' | 'steps' | 'idea' | 'then'>>
type View = Situation & { sitting: Sitting; mine: Attempt[]; state: IdeaState; last?: Attempt; wrongInRow: number; /** Answers in a row that did not show knowing: wrong, partly, or an admitted guess. */ notYet: number; learning: boolean }
type Rule = [name: string, when: (s: View) => boolean, then: (s: View) => Draft]

const noticed = (s: Situation, ...names: SituationName[]) => names.some((n) => s.noticed.includes(n))
const way = (s: Situation) => {
  // What the teacher calls it now fits this question better than how it was first saved.
  const kind = s.kind ?? s.focus?.kind
  return kind && WAYS[kind]
}
const name = (s: Situation) => s.focus?.name ?? s.topic ?? 'this'
const visualsFor = (s: Situation): Visual['type'][] => way(s)?.visuals ?? []
const made = (s: Situation, kind: MoveKind) => s.recent.some((m) => m.kind === kind)
/** They asked for one exact thing. What ProfX noticed can wait until they have it. */
const wantsThis = (s: Situation) => ['quiz', 'notes', 'cheatsheet', 'answer', 'brief', 'show', 'map', 'preview', 'write', 'build', 'memorise', 'speak', 'results', 'plan'].includes(s.intent) || (s.intent === 'exam' && !s.justAnswered)
const usedOnce = (s: Situation, kind: MoveKind) => s.recent.some((m) => m.kind === kind && m.idea === s.focus?.id)
const usedTwice = (s: Situation, kind: MoveKind, idea = s.focus?.id) => s.recent.filter((m) => m.kind === kind && m.idea === idea).length >= 2

/** The weakest idea this one rests on that has not been shown yet. */
export function weakestBasic(s: Pick<Situation, 'ideas' | 'attempts' | 'now'>, focus: Idea | undefined): Idea | undefined {
  const rank = { new: 1, learning: 0, practised: 2, proven: 3 }
  return (focus?.needs ?? [])
    .map((need) => s.ideas.find((i) => i.id === need))
    .filter((i) => i !== undefined)
    .map((idea) => {
      const tries = s.attempts.filter((a) => a.idea === idea.id)
      const { level, isDue } = stateOf(tries, s.now)
      const last = tries.at(-1)
      // One good answer alone is enough to go back to what they were stuck on.
      return { idea, level, fine: !isDue && last?.result === 'right' && alone(last) && last.confidence !== 1 }
    })
    .filter((b) => rank[b.level] < 2 && !b.fine)
    .sort((a, b) => rank[a.level] - rank[b.level] || b.idea.importance.score - a.idea.importance.score)[0]?.idea
}

export function dueIdeas(s: Pick<Situation, 'ideas' | 'attempts' | 'now'>): Idea[] {
  return s.ideas
    .map((idea) => ({ idea, state: stateOf(s.attempts.filter((a) => a.idea === idea.id), s.now) }))
    .filter((x) => x.state.isDue)
    .sort((a, b) => (a.state.due ?? '').localeCompare(b.state.due ?? ''))
    .map((x) => x.idea)
}

const same = (mistake = '') => mistake.toLowerCase().trim()
const shown = (s: View) => s.state.level === 'practised' || s.state.level === 'proven'
/** Time they said they have, or a realistic share of the days until the deadline: nobody studies through the night. */
export function minutesLeft(s: Pick<Situation, 'minutes' | 'deadline' | 'now'>): number {
  if (s.minutes !== undefined) return s.minutes
  const left = s.deadline ? (Date.parse(s.deadline) - Date.parse(s.now)) / 60_000 : 0
  return left > 0 ? Math.min(left, Math.ceil(left / 1440) * 180) : Infinity
}
/** A test within hours and no idea shown yet: teaching the main ones is worth more than a mock exam. */
export function rescue(s: Pick<Situation, 'intent' | 'deadline' | 'now' | 'ideas' | 'attempts'>): boolean {
  const left = s.deadline ? Date.parse(s.deadline) - Date.parse(s.now) : 0
  return s.intent === 'exam' && left > 0 && left <= 6 * 3_600_000 && !s.ideas.some((i) => stateOf(s.attempts.filter((a) => a.idea === i.id), s.now).level.startsWith('pr'))
}
/** Nothing was tried yet on what they came with. */
const untouched = (s: View) => !s.last && !made(s, 'park_it')
const situationHow = (s: Situation, ...names: SituationName[]) => names.filter((n) => s.noticed.includes(n)).map((n) => SITUATIONS[n].do).join(' ')

// First match wins. Order: safety, honesty, what they asked for, what their last answer showed, what the intent needs.
const RULES: Rule[] = [
  ['danger', (s) => noticed(s, 'safety_risk'), () => ({ kind: 'stop_teaching', why: 'You matter more than the lesson.', how: SITUATIONS.safety_risk.do })],
  ['live test', (s) => noticed(s, 'live_test'), () => ({ kind: 'decline', why: 'I can go through it with you afterwards.', how: SITUATIONS.live_test.do })],
  // Their own writing and building. Solving a similar problem does not help there, and neither does hunting for one wrong line.
  ['their writing', (s) => s.intent === 'write' && (!noticed(s, 'upset') || made(s, 'easy_win')), (s) => ({ kind: 'coach', why: '', how: s.attached
    ? 'Read the draft as its reader. Say in one line what it argues, as you understood it: if that is not what they meant, that is the first thing to fix. Name one thing that works and why. Then the one or two changes that matter most, big before small: the point, then the evidence, then the order, then the sentences. For each, quote their words, say what a reader misses there, and ask the question that leads to the change. If they have a rubric or the task, go by that.'
    : 'Ask what they already think about it, in one question: a half idea is enough. From their answer, offer two or three directions their own thought could take, each with what they would have to show for it. They choose. Then help them order their points. If they are at zero, give two opposing views on the topic and ask which one they would defend.', steps: [] })],
  ['their build', (s) => s.intent === 'build' && (!noticed(s, 'upset') || made(s, 'easy_win')), (s) => ({ kind: 'coach', why: '', how: s.attached || s.justAnswered
    ? 'Start from what they expected and what happened instead. Point to where to look, not to the fix: the line, the value, the column or the step where the two part. Give one small test that would show the cause. When they see it, say why it happens in a line, so the next one is theirs too. For data or a lab: first what the result should roughly be, then which method fits and why, then they run it and you read the result together.'
    : 'Cut it down with them to the smallest piece that does something, and say how they will see that it works. They make that piece. If it is broken, ask for the exact message or result and the part of the work it comes from.', steps: [], visuals: s.kind === 'code' ? ['code'] : [] })],
  ['check their work', (s) => noticed(s, 'check_my_work'), (s) => ({ kind: 'ask_diagnostic', why: '', how: `Say which part holds. ${SITUATIONS.check_my_work.do} If all of it is right, say so and stop there.${s.graded === 'yes' ? ' It is graded, so do not give the corrected version.' : ''}`, steps: [] })],
  // A second example would be a refusal in disguise. They need help with their own page now.
  ['graded, example given', (s) => s.graded === 'yes' && made(s, 'similar_example') && noticed(s, 'just_answer', 'write_it_for_me'), () => ({
    kind: 'practise', why: '', how: 'No new example and no new lesson. Work on their own text in the chat: say what already works in what they wrote and the one thing that would lift it most. Give a frame with blanks only they can fill for the part they are on, and a line on each part that is still missing. If time is short, add minutes. Then ask for the next line.' })],
  ['graded work', (s) => s.graded === 'yes' && ((s.intent === 'assignment' && untouched(s)) || s.intent === 'answer' || noticed(s, 'just_answer', 'write_it_for_me')), (s) => ({
    kind: 'similar_example', why: 'This one is graded, so we work through a similar one and you do yours.',
    how: noticed(s, 'write_it_for_me') ? SITUATIONS.write_it_for_me.do : 'Say what the task is asking, solve a parallel problem with different numbers or a different case, then ask for their first step on the real one.',
    steps: ['explain', 'example', 'try'], visuals: visualsFor(s) })],
  // Once. After that it only sets the tone, or every step would be the easiest one.
  ['upset', (s) => noticed(s, 'upset') && !made(s, 'easy_win'), (s) => ({ kind: 'easy_win', why: 'One small piece first.', how: `${SITUATIONS.upset.do} Pick the easiest useful part of ${s.focus?.name ?? nextIdea(s)?.name ?? 'what they are working on'}.`, steps: ['explain', 'try'], visuals: visualsFor(s).slice(0, 1) })],
  ['says tired', (s) => noticed(s, 'tired') && !wantsThis(s) && !made(s, 'take_a_break'), (s) => takeBreak(s)],
  ['still tired', (s) => noticed(s, 'tired') && !wantsThis(s), (s) => {
    const easy = s.recent.at(-1)?.rule === 'still tired' ? undefined : easyOne(s)
    return easy
      ? { kind: 'review', idea: easy.id, why: 'Then only something you already know, and we stop there.', how: `One easy question on ${easy.name}. Then save their place and stop, or go on only if they ask.`, steps: ['check'] }
      : { kind: 'wrap_up', why: 'Good place to stop. Your place is saved.', how: 'Say in a line what they did today and what comes first next time. No question.' }
  }],
  ['preview', (s) => s.intent === 'preview', (s) => ({ kind: 'brief', why: 'So the class makes sense while you are in it.', how: `In this order, short: the question ${name(s)} answers, what they need from before in a line, four to six words they will hear with a plain meaning each, one picture of how it hangs together, and the one thing to listen for. End with a question they could ask in class. It should take a few minutes to read.`, steps: ['explain', 'recap'], visuals: visualsFor(s) })],
  ['memorise', (s) => s.intent === 'memorise' && !s.justAnswered, (s) => ({ kind: 'quiz', why: 'A few at a time, from memory.', how: `Get the whole list first, from their file or from them. Take five to seven that belong together, give each a hook (where the word comes from, a picture, a pattern), then ask for them from memory in mixed order: typed, not chosen. A miss comes back after two or three others, and once more at the end. Then the next group, with one or two from the earlier ones mixed in. ${Number.isFinite(minutesLeft(s)) ? 'Fit the number of groups to the time.' : 'Stop after two or three groups and say when to come back.'}`, steps: ['explain', 'check'] })],
  ['speak', (s) => s.intent === 'speak', (s) => ({ kind: 'teach_back', why: 'A real run first, then what to change.', how: `Be the examiner or the audience for ${name(s)}, not a teacher. ${s.hasMaterial ? 'Use their slides or notes.' : ''} Ask one question at a time, as it would really be asked, and follow up on what they say. For a presentation, let them give it part by part and keep the time. Correct nothing until the run is over. Then: what came across, the two changes that matter most with their own words quoted, and the question they should expect.`, steps: [] })],
  ['results', (s) => s.intent === 'results', (s) => (s.attached
    ? { kind: 'debrief', why: 'The marks you lost show where the next ones are.', how: 'Go through it question by question. Give every lost mark one cause: did not know it, knew it but slipped, misread the question, ran out of time, or the form of the answer. Show that as a short list with the marks beside each cause. Say which cause cost most and what fixes that one. Save the ideas they missed with save_ideas, so they come back. Then offer to start on the most expensive one. If a mark looks wrong, say why and how to ask about it.', steps: [] }
    : { kind: 'ask_one_question', why: '', how: 'Ask for the marked work, or for the questions they lost marks on. One sentence. If they feel bad about it, say one human line first.' })],
  ['plan the week', (s) => s.intent === 'plan', () => ({ kind: 'plan_week', why: 'One list, and the first thing to do.', how: 'Use the deadlines below. If one they mentioned has no date, ask for the missing dates in one question, and make the plan anyway with what is there. Put first what is close, worth a lot and not solid yet. Spread each test over several short days instead of one long one. Leave a free evening. At most three things a day. Say what can wait. Save each date with next_step (`course` and `about.deadline`). End with the first thing to do today and how long it takes.' })],
  ['maybe graded', (s) => !s.quizOpen && s.graded === 'unknown' && s.intent !== 'notes' && ((s.intent === 'assignment' && untouched(s)) || noticed(s, 'write_it_for_me', 'just_answer')), () => ({ kind: 'ask_one_question', why: 'So I help in the right way.', how: 'If they mean a question from your own lesson, it is not graded: do not ask, help them with it now. Otherwise ask once, without accusing: "Is this something you hand in for marks?" If they do not answer, treat it as graded.' })],
  ['quick answer', (s) => s.intent === 'answer' || (noticed(s, 'just_answer') && (s.graded === 'no' || (s.intent === 'notes' && s.graded === 'unknown'))), () => ({ kind: 'answer', why: '', how: 'Answer in the chat, correct and short: only what they asked. No lesson and no quiz. At most one line offering to go deeper.' })],
  ['lost their place', (s) => s.intent === 'resume' && !s.attempts.length && !s.ideas.length && !made(s, 'ask_one_question'), () => ({ kind: 'ask_one_question', why: '', how: 'Nothing is saved here. Ask if they kept the code from last time (it starts with profx-). If not, ask what they were working on, then start with two quick questions to see what stayed.' })],
  // Picking for them sends them back to the wrong one, and the other is forgotten.
  ['which lesson', (s) => !!s.choose, (s) => ({ kind: 'ask_one_question', why: '', how: `They have ${s.choose!.length} lessons open. Call show (what: "lessons") and ask in one line which one they want to go on with: ${s.choose!.map((l) => `"${l.title}" (${l.answered ? `${l.answered} of ${l.of} ${l.read ? 'parts read' : 'answered'}` : 'not started'})`).join(', ')}. They say which one. Then call next_step with intent resume and that \`lesson\`. Do not pick for them.` })],
  ['nothing to go on', (s) => (s.intent === 'unclear' || (!s.focus && !s.topic && !s.ideas.length)) && !s.hasMaterial && s.intent !== 'resume' && !s.attempts.length, () => ({ kind: 'ask_one_question', why: '', how: 'Ask "What is in front of you right now?" and offer three easy answers: a file, a topic, or a question they are stuck on.' })],

  ['disputed', (s) => noticed(s, 'professor_says', 'corrects_you_right', 'corrects_you_wrong') && s.recent.at(-1)?.kind !== 'check_first', (s) => ({
    kind: 'check_first', why: 'Fair point. Let us settle that before we go on.',
    how: `${situationHow(s, 'professor_says', 'corrects_you_right', 'corrects_you_wrong')} Work it out again from the start before you answer. If the answer key on the board was wrong, say so, and call change_lesson with \`void\` for that step and a corrected one in \`replace\`: their mark is then removed.` })],

  // Before the last answer: with hours left, the next question is not what they asked for.
  ['plan the time', (s) => s.intent === 'catchup' && s.ideas.length > 0 && minutesLeft(s) < 180 && !noticed(s, 'wrong_belief') && s.recent.at(-1)?.kind !== 'plan_time', () => ({
    kind: 'plan_time', why: '', how: 'Answer in the chat with the plan first: what to do in which order with minutes for each, what to skip and why, and the last few minutes for recalling it without notes. Next to each part, write the one or two facts it comes down to (what, where, what goes in and out), so they can study from the plan itself and not only read a timetable. Skip small details that the course does not clearly ask for, also when they are on the path. If you do not know what the test covers, ask them for the list in one line. No new lesson in this message. Then ask one quick question on the first idea. If you gave them this plan already and nothing changed, do not repeat it: go on with its next part.' })],

  // what the last answer showed
  ['quiz still open', (s) => !!s.quizOpen, () => ({ kind: 'quiz', why: '', how: 'They are in the middle of it. Answer what they asked in a line, without giving a solution away, and let them finish the questions on the screen.' })],
  ['quiz finished', (s) => !!s.quizzed, (s) => ({
    kind: 'debrief', why: s.quizzed!.fix ? 'Here is how it went, and the one thing to fix first.' : 'Here is how it went.',
    how: `${s.quizzed!.waiting ? 'First mark the waiting answer with grade_answer. ' : ''}They got ${s.quizzed!.right} of ${s.quizzed!.of} right. Say that in one line and name what they clearly have. ${s.quizzed!.fix ? `Then fix this one first: ${s.quizzed!.fix}. Give the reason, and add one new question that would catch it again. Mention the other misses in a line each.` : s.quizzed!.blank ? '' : 'Then offer something harder or the next idea.'} ${s.quizzed!.blank ? `${s.quizzed!.blank} left blank. Without blame, ask in one line if they ran out of time or did not know, and go through the blanks before anything new. ` : ''}No new quiz yet.`,
    steps: s.quizzed!.fix ? ['explain', 'check'] : [], visuals: visualsFor(s) })],
  ['cover the rest', (s) => !!s.focus && !s.quiet && (s.justAnswered || noticed(s, 'wrong_belief')) && s.sitting.here.asked >= 2 && uncovered(s).length > 0, (s) => {
    const next = uncovered(s)[0]!
    return { kind: 'practise', idea: next.id, why: `${next.name} has not had a question yet, and the test is close. Then we come back to ${name(s)}.`, how: `First a line or two on what they just said: what holds, and the reason if it was wrong. Then one question on ${next.name}, with the one thing they need for it. When every topic has had one, go back to what was still wrong.`, steps: ['try'], visuals: visualsFor({ ...s, focus: next }) }
  }],
  // What they just said comes before an older slip.
  ['said what they believe', (s) => noticed(s, 'wrong_belief') && s.learning && s.notYet < 6, (s) => believedBefore(s)
    ? { kind: 'correct_belief', why: '', how: 'This belief showed before, so no new puzzle first. Give the reason now, in two or three lines, on the example that is already there and with their own numbers. If you gave a reason already, give another one: a picture or a smaller case. Then one easy question to see if it landed.', steps: ['explain', 'try'], visuals: visualsFor(s) }
    : { kind: 'correct_belief', why: '', how: SITUATIONS.wrong_belief.do, steps: ['explain', 'predict', 'check'], visuals: visualsFor(s) }],
  ['certain but wrong', (s) => s.last?.result === 'wrong' && s.last.confidence === 3 && !usedTwice(s, 'correct_belief'), (s) => ({
    kind: 'correct_belief', why: 'You were sure about this one, so it is worth fixing properly.',
    how: `Say clearly that it is not right and what is. ${s.last?.mistake ? `They believe: "${s.last.mistake}". ` : ''}Show a simple case where that belief gives an impossible result, then ask a new question that would catch it again.`,
    steps: ['explain', 'try'], visuals: visualsFor(s) })],
  ['only a slip', (s) => !!s.last && s.last.result !== 'right' && noticed(s, 'slip') && !usedTwice(s, 'target_mistake'), () => ({ kind: 'target_mistake', why: 'You know this one. Look at that line again.', how: SITUATIONS.slip.do, steps: [] })],
  ['time is up', (s) => s.minutes === 0 && !wantsThis(s) && !made(s, 'wrap_up'), (s) => ({ kind: 'wrap_up', why: 'That is the time you had.', how: `If they just answered, one line on that first. Say what they can now do alone and the one thing to look at next.${takeAlong(s)} Offer to go on if they have more time.`, steps: ['recap'] })],
  // What they say now decides the move, not only its tone.
  ['overloaded', (s) => s.learning && noticed(s, 'overloaded'), (s) => s.recent.at(-1)?.rule === 'overloaded'
    ? { kind: 'wrap_up', why: 'That is plenty for one go. The rest waits.', how: 'Two lines on what they have now. Offer to stop here, or one easy question on something they know.' }
    : { kind: 'brief', why: 'Nothing new now. Let us join up what you have.', how: `${SITUATIONS.overloaded.do} Two or three lines on how ${name(s)} fits with what they have shown, from the example that is already there. No new example and no new question. Then wait for their reply.`, steps: [], visuals: [] }],
  ['lost the thread', (s) => s.learning && noticed(s, 'lost_thread') && s.recent.at(-1)?.rule !== 'lost the thread', () => ({ kind: 'brief', why: '', how: SITUATIONS.lost_thread.do })],
  ['form of the exam', (s) => s.learning && noticed(s, 'exam_form') && s.recent.at(-1)?.rule !== 'form of the exam', (s) => ({ kind: 'practise', why: 'Now the way the exam wants it.', how: `${SITUATIONS.exam_form.do} One question on ${name(s)} written like their exam, with its marks. They answer in full, then compare with a model answer line by line.`, steps: ['try'] })],
  // The record says stuck, the teacher hears bored. One hard question tells the two apart.
  ['two readings', (s) => (!!s.sitting.signs.up_and_down || !!s.sitting.signs.help_every_time || !!s.sitting.signs.fading) && noticed(s, 'bored', 'too_easy', 'knows_it') && !usedOnce(s, 'hard_check'), (s) => ({ kind: 'hard_check', why: 'One harder one, and then we know which way to go.', how: `One demanding question on ${name(s)} without hints. Right: go on to something harder. Wrong: teach only what it showed.`, steps: ['check'] })],
  ['racing', (s) => !!s.sitting.signs.racing && !wantsThis(s) && !s.recent.some((m) => m.rule === 'racing'), () => ({ kind: 'ask_why', why: 'Those went very fast. Let us do one slowly.', how: 'No blame. Ask one question where they show their first step instead of picking an option. If they would rather do something else or stop, that is fine.', steps: ['try'] })],
  ['still racing', (s) => !!s.sitting.signs.racing && !wantsThis(s) && !['racing', 'still racing'].includes(s.recent.at(-1)?.rule ?? '') && s.recent.some((m) => m.rule === 'racing') && !s.recent.some((m) => m.rule === 'still racing'), () => ({ kind: 'ask_one_question', why: 'Would you rather do something else, or stop here for now?', how: 'Ask just that, friendly, and wait. Their place is saved.' })],
  ['looks tired', (s) => !!s.sitting.signs.fading && s.learning && s.minutes !== 0 && !made(s, 'take_a_break'), (s) => takeBreak(s)],
  ['stuck too long', (s) => s.notYet >= 6 || (s.notYet >= 3 && usedTwice(s, 'worked_example')) || (!!s.last && s.last.result !== 'right' && !!s.sitting.signs.up_and_down && usedTwice(s, 'another_way')) || (!!s.last && !!s.sitting.signs.help_every_time && usedTwice(s, 'worked_example')), (s) => park(s)],
  ['same mistake again', (s) => !!s.last?.mistake && s.last.result !== 'right' && s.mine.filter((a) => same(a.mistake) === same(s.last!.mistake)).length >= 2 && !weakestBasic(s, s.focus) && !usedTwice(s, 'another_way'), (s) => ({
    kind: 'another_way', why: 'The first way did not land, so here is a different one.', how: `The same mistake came back: "${s.last!.mistake}". Change the method completely: another form, another example, smaller numbers. Do not repeat the earlier explanation.`, steps: ['explain', 'example', 'try'], visuals: visualsFor(s) })],
  ['missing basic', (s) => s.wrongInRow >= 2 && !!weakestBasic(s, s.focus) && !usedTwice(s, 'fix_basic', weakestBasic(s, s.focus)!.id), (s) => {
    const basic = weakestBasic(s, s.focus)!
    return { kind: 'fix_basic', idea: basic.id, why: `${name(s)} rests on ${basic.name}, so we check that first.`, how: `Ask one quick question on ${basic.name}. If it is wrong, teach only that, briefly. Then return to ${name(s)} and say how it helps.`, steps: ['check', 'explain', 'try'], visuals: WAYS[basic.kind].visuals }
  }],
  // "I don't know" is not a wrong answer to look into. Asking again only repeats what did not work.
  ['too hard', (s) => s.learning && noticed(s, 'too_hard', 'dont_know') && (!!s.focus || !made(s, 'park_it')), (s) => {
    const basic = weakestBasic(s, s.focus)
    if (basic && !usedTwice(s, 'fix_basic', basic.id)) return fewer(s, { kind: 'fix_basic', idea: basic.id, why: `${name(s)} rests on ${basic.name}. We start there.`, how: `${situationHow(s, 'too_hard', 'dont_know')} Check ${basic.name} with one question and teach only that if needed.`, steps: ['check', 'explain', 'try'] })
    if (!usedTwice(s, 'worked_example')) return fewer(s, { kind: 'worked_example', why: 'Smaller steps.', how: `${situationHow(s, 'too_hard', 'dont_know')} Work the smallest possible example, one line at a time.`, steps: ['example', 'try'], visuals: visualsFor(s) })
    return usedTwice(s, 'another_way') ? park(s) : fewer(s, { kind: 'another_way', why: 'Let us come at it from a different side.', how: 'Two worked examples did not open it, so stop explaining it that way. Go in through something they know: a tiny real case, a picture or a story. Do the first step yourself and ask only what they notice.', steps: ['explain', 'try'], visuals: visualsFor(s) })
  }],
  ['up and down', (s) => !!s.last && !!s.sitting.signs.up_and_down, (s) => checkBasic(s, 'It works some of the time, so something under it may be shaky.') ?? ({ kind: 'another_way', why: 'Sometimes it works and sometimes it does not. Let us find what makes the difference.', how: 'Put one they got right next to one they missed and ask what is different between the two questions. Name the thing that decides it, then give a new one where that thing matters.', steps: ['explain', 'try'], visuals: visualsFor(s) })],
  ['guessing', (s) => noticed(s, 'guessing') || (!!s.last && s.last.hints >= 2 && s.last.result !== 'right') || s.wrongInRow >= 2 || s.notYet >= 3, (s) => ({ kind: 'worked_example', why: 'Let me do one, then you take the next.', how: 'Stop giving hints. Work one example in full with the reason for each line, then give a new problem of the same kind.', steps: ['example', 'try'], visuals: visualsFor(s) })],
  ['known mistake', (s) => s.last?.result === 'wrong' && !!s.last.mistake, (s) => ({ kind: 'target_mistake', why: 'That answer tells me exactly what to look at.', how: `Their answer fits this belief: "${s.last!.mistake}". Say what would be true if it were right, let them see it is not, then ask again with a simpler case.`, steps: ['explain', 'try'], visuals: visualsFor(s) })],
  ['wrong, cause unclear', (s) => s.last?.result === 'wrong' || s.last?.result === 'partly', () => ({ kind: 'ask_diagnostic', why: 'I want to see where it went a different way.', how: 'Say which part is right. Ask one question that separates a slip from a misunderstanding, for example their first step.', steps: ['try'] })],
  ['help every time', (s) => !!s.last && !!s.sitting.signs.help_every_time, (s) => checkBasic(s, 'You get there with help each time, so something under it may be missing.') ?? ({ kind: 'worked_example', why: 'You are close. One with gaps to fill, then one all yours.', how: 'Work one example and leave two lines for them to fill in. Then the same kind of question with no hints on offer.', steps: ['example', 'try'], visuals: visualsFor(s) })],
  ['right with help', (s) => s.last?.result === 'right' && !alone(s.last), () => ({ kind: 'less_help', why: 'Good. Now with a little less help.', how: 'Same kind of problem with one support removed: fewer given lines or no hint.', steps: ['try'] })],
  ['lucky guess', (s) => s.last?.result === 'right' && s.last.confidence === 1, () => ({ kind: 'ask_why', why: 'It is right. Let us make sure you know why.', how: 'Ask "why does that work?" or for the same idea in a new case. Do not count the guess.', steps: ['try'] })],
  ['basic holds', (s) => s.last?.result === 'right' && !!goOn(s), (s) => {
    const then = goOn(s)!
    return { ...open({ ...s, focus: then }), idea: then.id, why: `Good, ${name(s)} holds. Now ${then.name}.` }
  }],

  // the student steers
  ['knows the basic', (s) => s.learning && noticed(s, 'knows_it', 'too_easy') && s.ideas.some((i) => i.id === s.recent.at(-1)?.then), (s) => {
    const then = s.ideas.find((i) => i.id === s.recent.at(-1)!.then)!
    return { ...open({ ...s, focus: then }), idea: then.id, why: `Good, then straight to ${then.name}.` }
  }],
  ['knows it', (s) => s.learning && noticed(s, 'knows_it', 'too_easy', 'bored') && s.state.level !== 'proven', () => ({ kind: 'hard_check', why: 'Two harder ones. If you get both, we skip ahead.', how: 'Two demanding questions that need no hints, the second in a situation they have not seen (set `newContext: true`). Both right: go to the next idea. One wrong: teach only what it showed.', steps: ['check', 'check'] })],
  ['says ok', (s) => s.learning && noticed(s, 'says_ok', 'overconfident') && !shown(s), (s) => ({ kind: 'practise', why: 'Show me with a quick one.', how: situationHow(s, 'says_ok', 'overconfident'), steps: ['predict'] })],

  // what was asked for
  ['no map yet', (s) => ((!!s.reading && (s.hasMaterial || noticed(s, 'whole_subject'))) || s.intent === 'catchup' || s.intent === 'map' || rescue(s) || (s.learning && (noticed(s, 'whole_subject') || !!s.wholeCourse))) && !s.ideas.length, (s) => ({ kind: 'map', why: '', how: `${s.hasMaterial ? 'Read their files with read_material (the overview, then the key pages).' : 'Outline the subject from what you know, and check anything recent. Ask once, in one line, if they have a marked test or an old exam: the marks they lost say where to start. Go on without it if they do not.'} Save the 5 to 15 ideas that matter with save_ideas, each with its kind and what it needs. Then call next_step again with the same course: it returns the order and what to leave out.`, visuals: [] })],
  ['reading still open', (s) => !!s.bookmark && !s.justAnswered && (!!s.reading || s.intent === 'resume'), ({ bookmark: b }) => ({ kind: 'show', why: `You were on part ${b!.at} of ${b!.of} in "${b!.title}".`, how: `Open it again with show (what: "lesson", lesson: "${b!.lesson}"). It opens where they stopped. One line, no question.` })],
  ['read', (s) => !!s.reading && !s.justAnswered, (s) => {
    const { next, read, of } = s.reading!
    if (!next.length && of && !s.topic) return { kind: 'wrap_up', why: 'You have read all of it.', how: 'Say in two lines what it covered. Say plainly that they have read it and that you cannot tell yet what stuck. Offer a five-minute check, a cheat sheet, or to stop. They choose.' }
    return { kind: 'read', why: of ? `You read, I keep the order. ${read ? `${read} of ${of} parts of the course are read.` : ''}`.trim() : 'You read, I keep the order.', how: `One lesson with purpose "read"${next.length ? ` on ${next.join(', then ')}` : ''}: first a part that says what this covers and about how long it takes, then one or two parts for each idea in that order, then a recap of what to remember. Each part has a title, one point told in full in \`say\` and a visual or their own page where that says it better. Use the words, symbols and examples of their files. No question, on the board or in the chat, and nothing about their level. In the chat only one line: it is ready. When they are through, go on with the next ideas. Say once that reading does not show what stuck, and that a short check is there if they want it.`, steps: ['explain', 'example', 'recap'], visuals: visualsFor(s) }
  }],
  ['just explain', (s) => s.mode === 'quick' && !s.justAnswered && ['teach', 'brief', 'unclear'].includes(s.intent) && !(s.intent === 'brief' && (s.hasMaterial || !s.topic || noticed(s, 'whole_subject'))), (s) => ({
    kind: 'brief', why: '', how: `They asked in passing, so explain and do not examine. The point first, then the reason, then one concrete case. Ask nothing about their level, their goal or their course, and put no question on the board. ${made(s, 'brief') ? 'Offer nothing more unless they ask.' : 'At most one line at the end, once: they can also just read on about it, or learn it properly with practice.'}`, steps: ['explain'], visuals: visualsFor(s) })],
  ['brief', (s) => s.intent === 'brief', () => ({ kind: 'brief', why: 'The short version.', how: 'What it is, why it matters, the 3 to 5 ideas that carry the rest and how they connect, and the one thing people get wrong. One screen. Offer a question at the end, do not set one.', steps: ['explain', 'recap'], visuals: ['map'] })],
  ['notes', (s) => s.intent === 'notes', () => ({ kind: 'notes', why: '', how: 'If they brought something to turn into notes, add it, read it and write the notes from it: what matters, each point with its page or time. Otherwise show their saved notes, each with its page. Offer to add what was learned today, in their own words.' })],
  ['cheat sheet', (s) => s.intent === 'cheatsheet', (s) => ({ kind: 'cheat_sheet', why: '', how: 'What it is for decides what goes on it. To take into the exam: formulas and things to look up, also ones they have proven. To review: what they miss first, each mistake with the check that catches it. To learn from: fuller, with small examples. ' + (made(s, 'cheat_sheet') || (s.mode && s.mode !== 'study') ? 'Do not ask what it is for or how big it may be again. If either is still open, make one side for review and say so.' : 'If they have not said what it is for or how much space they may use, ask only this first, in one question: "Is it to take into the exam, to review, or to learn from, and how many pages may it be?" If they do not say, make one side for review and say so.') + ' Fill it from the start of the "Worth its space" list, then group it by topic. Never drop a formula another item needs. When it is full, cut the least valuable and say what was left out.' + (s.attempts.length ? '' : ' They have no answers saved yet, so call it a first version.') })],
  ['map', (s) => s.intent === 'map', () => ({ kind: 'map', why: '', how: 'Show how the ideas connect, which matter most and why, and where to start.', visuals: ['map'] })],
  ['exam', (s) => s.intent === 'exam' && !rescue(s), (s) => ({ kind: 'exam', why: s.hasMaterial ? 'Built from what is in your files.' : 'Built from the topic, since there are no past papers here.', how: 'Follow the style of their past papers if there are any, otherwise the syllabus and files, and say which. If that is only a page or two, say that the rest comes from the topic itself. Mix topics. No hints during it. Explain every mistake afterwards. Never claim to know what will be asked.', steps: ['check'] })],
  ['teach back', (s) => s.intent === 'teachback', (s) => ({ kind: 'teach_back', why: 'You teach, I learn.', how: `Play a curious student who holds one common mistake about ${name(s)}${s.focus?.mistakes[0] ? `: "${s.focus.mistakes[0].wrong}"` : ''}. Ask short real questions. Then list what their explanation covered and what it missed.`, steps: ['teachback'] })],
  ['quiz', (s) => s.intent === 'quiz', (s) => ({ kind: 'quiz', why: '', how: `${s.sitting.signs.racing ? 'The last ones went by too fast to read. Without blame, make the first question one where they write their first step. ' : ''}If they just answered some in the chat, mark those first: save each with grade_answer and fix the misses. Otherwise go straight to questions, as many as they asked for, or 5 if they did not say. Mix the types. Each wrong option carries the mistake behind it. If they want one like their exam, copy its form: an essay question is an "explain" whose points are what a marker looks for. If they want something new, use another idea, not the same one in new clothes.`, steps: ['check'] })],
  ['show', (s) => s.intent === 'show', (s) => ({ kind: 'show', why: '', how: `One visual of ${name(s)} the student can work with, one sentence on what to try, one prediction before it moves.`, steps: ['predict'], visuals: visualsFor(s) })],
  // Also when they just want to go on: one quick look back first, never when they came for something exact.
  ['back after a break', (s) => (s.intent === 'resume' || (s.intent === 'teach' && !s.focus && !s.recent.length && minutesLeft(s) >= 30)) && dueIdeas(s).length > 0 && !made(s, 'review') && !s.skipped?.picked && !(s.intent === 'resume' && s.lessonOpen), (s) => {
    const due = dueIdeas(s).slice(0, s.intent === 'resume' ? 2 : 1)
    return { kind: 'review', idea: due[0]!.id, why: `Before we go on: do you still have ${due.map((i) => i.name).join(' and ')}?`, how: 'No guilt about the gap. One question on each without help. Right: continue where they stopped. Wrong: a short refresh, not the full lesson.', steps: due.map(() => 'check' as const) }
  }],
  // When their work is there, making them guess what we can already see only costs them time.
  ['cause in their work', (s) => s.intent === 'unstick' && s.hasMaterial && !s.mine.length, (s) => ({ kind: 'correct_belief', why: '', how: 'Read what they sent and find the first line that goes wrong. If one cause explains it, point at the line and ask one short question that lets them see it: put the answer back in, what do you get? Then give the reason and a small new case. If they asked why, are upset or have little time, give the reason straight away. If two causes fit equally well, ask the one question that separates them.', steps: ['explain', 'try'], visuals: visualsFor(s) })],
  // Asking for the cause twice in a row would leave them waiting.
  ['need the cause', (s) => s.intent === 'unstick' && !s.mine.length && s.recent.at(-1)?.kind !== 'ask_diagnostic', (s) => ({ kind: 'ask_diagnostic', why: 'First, where exactly does it stop making sense?', how: `Ask one question that ${weakestBasic(s, s.focus) ? `tests ${weakestBasic(s, s.focus)!.name}, which this rests on` : 'separates the likely causes'}.`, steps: ['try'] })],

  ['lesson still open', (s) => !!s.lessonOpen, () => ({ kind: 'teach', why: '', how: 'The lesson on their screen still waits for a first answer. Reply to what they said in a line or two, point at the right step with `cue` in change_lesson if that helps, and let them go on. Do not open another lesson on this.' })],
  // Going on is not the same as having shown it. It comes back twice, then the idea simply stays open.
  ['questions passed over', (s) => !!s.skipped && (s.skipped.test || s.skipped.asked < 2), ({ skipped }) => {
    const { lesson, idea, title, left, ask, asked, test } = skipped!
    const on = idea ? { idea } : {}
    const open = `"${title}" has ${left} question${left === 1 ? '' : 's'} without an answer. The next one: "${ask}".`
    return test
      ? { ...on, kind: 'show', why: `${left === 1 ? 'One question is' : `${left} questions are`} still open in "${title}".`, how: `${open} Bring it back with show (what: "lesson", lesson: "${lesson}") and give no solution away. If they want to leave the rest blank, call change_lesson with \`hand_in\`: blanks count as not shown, and then you go through it.` }
      : asked
        ? { ...on, kind: 'practise', why: 'One short question, and then we go on.', how: `${open} They would rather not do it on the board. Ask the same thing in the chat, short and in your own words. Save what they say with grade_answer (lesson "${lesson}"). If they still pass, go on without blame: say that it stays open in their lessons, and never treat the idea as known.` }
        : { ...on, kind: 'show', why: `${left === 1 ? 'One question is' : `${left} questions are`} still open in "${title}". We finish that first.`, how: `${open} If they are working through it, reply in a line and let them go on. If they want to move on, say in one line that the next part builds on it, and bring the board back with show (what: "lesson", lesson: "${lesson}"). No new lesson and no new question yet, unless they ask for another topic.` }
  }],
  ['zoomed in', (s) => zoomedIn(s), (s) => {
    const next = nextIdea(s)!
    const [reason] = next.importance.reasons
    return { kind: 'zoom_out', why: `You have ${name(s)}. ${next.name} is still open${reason ? `, and ${reason}` : ''}.`, how: `Say that in one line, then let them choose: go to ${next.name} now, or a little longer here. If they stay, that is fine: help, and do not bring it up again.` }
  }],

  // moving through an idea
  ['stays here', (s) => !!s.named && shown(s) && (s.recent.at(-1)?.rule === 'stays here' ? s.recent.at(-1)!.idea === s.focus!.id : s.recent.at(-1)?.rule === 'next idea' && s.recent.at(-1)!.idea !== s.focus!.id), (s) => ({ kind: 'practise', why: `Fine, we stay with ${name(s)}.`, how: `They were offered the next idea and want to stay. Give what they ask for on ${name(s)}, in a case they have not seen, and do not bring up the next idea. When they want to move on, call next_step with that idea.`, steps: ['try'], visuals: visualsFor(s) })],
  ['shown alone, new case next', (s) => s.state.level === 'practised' && s.last?.newContext === false && minutesLeft(s) > 180 && !s.plan?.last && !usedTwice(s, 'new_context'), (s) => ({ kind: 'new_context', why: 'You can do it. Now somewhere it looks different.', how: `Use ${name(s)} in a situation they have not seen, without saying that it is the same idea. Set \`newContext: true\` on that question.`, steps: ['check'] })],
  ['nearly there', (s) => s.state.level === 'learning' && s.last?.result === 'right', (s) => ({ kind: 'practise', why: 'One more on your own.', how: 'A different question of a different type, no hints.', steps: ['check'], visuals: [] })],
  ['asked again', (s) => !!s.focus && !s.justAnswered && s.intent !== 'resume' && shown(s), (s) => ({ kind: 'hard_check', why: `You showed ${name(s)} before. Two quick ones to see if it is still there.`, how: 'Two questions without help. Right: offer something harder or the next idea. Wrong: refresh only what was missing.', steps: ['check', 'check'] })],
  ['last day done', (s) => !!s.plan?.last && ['teach', 'resume', 'catchup', 'unclear'].includes(s.intent) && (!s.focus || shown(s)) && !nextIdea(s) && !made(s, 'park_it'), () => ({ kind: 'wrap_up', why: 'That is today done. Nothing new the day before.', how: 'Say what they can do alone, and which topics they have never shown, if any, each with one question to take along. Then they choose: a short quiz on what they know, a cheat sheet, one of the open topics, or sleep. Begin none of these before they pick.', steps: ['recap'] })],
  ['only parked ideas left', (s) => s.ideas.length > 0 && (!s.focus || shown(s) || s.recent.some((m) => m.kind === 'park_it' && m.idea === s.focus!.id)) && !nextIdea(s) && planPath(s.ideas, s.attempts, s.now).path.length > 0, () => ({ kind: 'wrap_up', why: 'Good place to stop. One idea still needs work, and it comes back next time.', how: 'Say what they can do alone and name the idea that is still open, without disappointment. Offer to continue tomorrow, or a completely different way in now.', steps: ['recap'] })],
  ['nothing left', (s) => s.ideas.length > 0 && (!s.focus || shown(s)) && !nextIdea(s), () => ({ kind: 'wrap_up', why: 'That is everything on your path for now.', how: 'Say what they can now do alone, what comes back and when, and one useful next step. Then stop.', steps: ['recap'] })],
  // They were offered a pause and want to go on. Once, that means something they know and not something new.
  ['tired, nothing new', (s) => s.learning && !s.named && s.intent !== 'catchup' && made(s, 'take_a_break') && (s.focus ? shown(s) : true) && !s.recent.some((m) => m.rule === 'tired, nothing new') && !!easyOne(s), (s) => {
    const easy = easyOne(s)!
    return { kind: 'review', idea: easy.id, why: 'Then one more on something you already know.', how: `One easy question on ${easy.name}. Then offer to stop. Start something new only if they ask for it.`, steps: ['check'] }
  }],
  ['look back', (s) => !!s.focus && shown(s) && !!lookBack(s), (s) => {
    const back = lookBack(s)!
    return { kind: 'review', idea: back.id, why: `Quick one from before: ${back.name}.`, how: `One new question on ${back.name}, in another form and without help, before anything new starts. Right: go on to the next idea. Wrong: no drama, a short refresh, and it goes back on the path.`, steps: ['check'] }
  }],
  ['next idea', (s) => !!s.focus && shown(s), (s) => {
    const next = nextIdea(s)!
    return { ...open({ ...s, focus: next }), idea: next.id, why: `You have ${name(s)}. Next is ${next.name}${next.importance.reasons[0] ? `, because ${next.importance.reasons[0]}` : ''}.` }
  }],
  ['lesson never started', (s) => !!s.unstarted, (s) => ({ kind: 'show', why: `Your lesson "${s.unstarted!.title}" is still waiting.`, how: `Open it again with show (what: "lesson", lesson: "${s.unstarted!.id}"). One line on what it is about, then let them start. No new lesson, unless they want something else.` })],
  ['where they stopped', (s) => s.intent === 'resume' && !s.justAnswered && s.mine.length > 0, (s) => ({ kind: 'practise', why: `Last time we were working on ${name(s)}. We pick it up there.`, how: 'Start with one question on it, not a recap. Right: go on. Wrong: fix only what was missing.', steps: ['try'], visuals: visualsFor(s) })],
  ['rested before', (s) => !!s.tried?.length && !!s.focus && !s.justAnswered && !shown(s) && !s.recent.some((m) => m.rule === 'rested before'), (s) => anotherDoor(s)],
  ['basic first', (s) => s.intent === 'teach' && !!s.focus && !s.mine.length && s.level !== 'strong' && minutesLeft(s) >= 45 && !!basicFirst(s) && !s.recent.some((m) => m.kind === 'fix_basic' && m.idea === basicFirst(s)!.id), (s) => {
    const basic = basicFirst(s)!
    return { kind: 'fix_basic', idea: basic.id, then: s.focus!.id, why: `${name(s)} rests on ${basic.name}, so one quick question on that first.`, how: `If they asked something, answer it in a line or two first. Then one question on ${basic.name}. Right, or they say they know it: start ${name(s)} straight away. Wrong: teach only that, briefly.`, steps: ['check'], visuals: [] }
  }],
  ['start', () => true, (s) => {
    const first = s.focus ?? nextIdea(s)
    if (first && s.tried?.length && !s.focus) return { ...anotherDoor({ ...s, focus: first }), idea: first.id }
    return first ? { ...open({ ...s, focus: first }), idea: first.id } : open(s)
  }],
]

const DOORS: Partial<Record<MoveKind, string>> = { worked_example: 'worked examples', another_way: 'a story or a picture', fix_basic: 'going back to a basic', ask_diagnostic: 'asking for the cause', target_mistake: 'correcting the mistake', correct_belief: 'correcting the belief' }
/** They come back to something that did not open last time. The same door would not open it now. */
function anotherDoor(s: View): Draft {
  const done = [...new Set(s.tried!.flatMap((k) => DOORS[k] ?? []))]
  return { kind: 'another_way', why: `${name(s)} did not click last time, so we go in another way.`, how: `Do not start it like a new idea.${done.length ? ` Already tried: ${done.join(', ')}.` : ''} Ask in a line what they remember of it. Then take a way in that was not tried: a tiny real case with numbers, a picture they can move, or building it from the problem it solves.`, steps: ['explain', 'try'], visuals: visualsFor(s) }
}
/** Something shown earlier in this sitting, left alone for ten minutes with something else in between. One look back tells a lucky start from a real one. */
function lookBack(s: View): Idea | undefined {
  if (minutesLeft(s) < 20) return undefined
  const ago = (a: Attempt) => (Date.parse(s.now) - Date.parse(a.at)) / 60_000
  return s.ideas.find((i) => {
    const mine = s.attempts.filter((a) => a.idea === i.id)
    const last = mine.at(-1)
    return !!last && i.id !== s.focus?.id && mine.every((a) => ago(a) < 180) && ago(last) >= 10 && stateOf(mine, s.now).level === 'practised' && !s.recent.some((m) => m.rule === 'look back' && m.idea === i.id)
  })
}
/** Close to a test, everything they came for gets one question before anything gets its third. */
function uncovered(s: View): Idea[] {
  const left = s.deadline ? Date.parse(s.deadline) - Date.parse(s.now) : Infinity
  if (s.intent !== 'catchup' && !(left > 0 && left <= 3 * 86_400_000)) return []
  // The day before brings nothing new, unless they only started today.
  if (s.plan?.last && s.attempts.some((a) => Date.parse(s.now) - Date.parse(a.at) > 12 * 3_600_000)) return []
  const wait = waiting(s)
  const holds = (id: string) => !s.ideas.some((i) => i.id === id) || stateOf(s.attempts.filter((a) => a.idea === id), s.now).level.startsWith('pr')
  const minutes = minutesLeft(s)
  // With no time left the whole path counts: these are the ones to take along.
  return planPath(s.ideas, s.attempts, s.now, Number.isFinite(minutes) && minutes > 0 ? minutes : undefined).path.map((id) => s.ideas.find((i) => i.id === id)!)
    .filter((i) => i.id !== s.focus?.id && !wait.has(i.id) && !s.attempts.some((a) => a.idea === i.id) && i.needs.every(holds))
}
const takeAlong = (s: View) => {
  const left = uncovered(s).slice(0, 4)
  return left.length ? ` They came for these too and never had a question on them: ${left.map((i) => i.name).join(', ')}. Write one question on each for them to take along, not only its name.` : ''
}
/** Something they can already do, for when nothing new should come. */
const easyOne = (s: View) => s.ideas.find((i) => stateOf(s.attempts.filter((a) => a.idea === i.id), s.now).level.startsWith('pr'))
const FEWER = 'Take away, do not add. Stay with the example that is there and say it again in half the words. No new example and no new question until they answer. If they have gone quiet, offer two choices: one line to keep for today, or one easy question.'
/** The same move a second time, because they are still lost: less of it, not more. */
const fewer = (s: View, draft: Draft): Draft => (s.recent.at(-1)?.rule === 'too hard' && s.recent.at(-1)?.kind === draft.kind ? { ...draft, how: FEWER, steps: [], visuals: [] } : draft)

/** Something under this idea that was never shown, or was shown so long ago that it is due. */
const basicFirst = (s: View): Idea | undefined => weakestBasic(s, s.focus) ?? dueIdeas(s).find((i) => s.focus?.needs.includes(i.id))
/** Two looks at a basic at most, then the trouble is somewhere else. */
function checkBasic(s: View, because: string): Draft | undefined {
  const basic = weakestBasic(s, s.focus)
  if (!basic || usedTwice(s, 'fix_basic', basic.id)) return undefined
  return { kind: 'fix_basic', idea: basic.id, why: `${because} We check ${basic.name}.`, how: `One quick question on ${basic.name} without hints. If it is wrong, teach only that. Then return to ${name(s)}.`, steps: ['check', 'explain', 'try'], visuals: WAYS[basic.kind].visuals }
}
function takeBreak(s: View): Draft {
  const soon = Number.isFinite(minutesLeft(s)) && minutesLeft(s) < 180
  const { asked } = s.sitting
  return {
    kind: 'take_a_break', why: s.sitting.signs.fading ? `You have done ${asked} questions, and the last few were harder to land. Is it this topic, or a good moment for a pause?` : 'Good moment for a pause.',
    how: `${s.last && s.last.result !== 'right' ? 'First one line on their last answer. ' : ''}${s.sitting.signs.fading ? 'If it is the topic, take one smaller step on it and leave the pause out. If they want a pause, let them choose' : 'Then let them choose'}: ${soon ? 'two minutes off and then only the most important part' : 'five minutes off, one easy one they already know to finish, or save it here'}. Say what you saw, not how they are. Their place is saved. If they want to go on, go on, and do not bring it up again.`,
  }
}
function park(s: View): Draft {
  const next = nextIdea({ ...s, recent: [...s.recent, { kind: 'park_it', ...(s.focus && { idea: s.focus.id }) }] })
  return { kind: 'park_it', why: 'This one needs a rest. We come back to it.', how: `Say in one line what they do have. Leave this idea, and tell them it will return later. ${next ? `Then go to ${next.name}, which does not depend on it: call next_step with that idea.` : 'Nothing else is ready that does not depend on it, so stop here for today.'}` }
}
/** What they came for, before one of its basics was checked. */
function goOn(s: View): Idea | undefined {
  const then = s.recent.findLast((m) => m.then && m.idea === s.focus?.id)?.then
  return then && !s.attempts.some((a) => a.idea === then) && !s.recent.some((m) => m.kind === 'park_it' && m.idea === then) ? s.ideas.find((i) => i.id === then) : undefined
}
/** Long on something they can already do, while something else is still open. */
function zoomedIn(s: View): boolean {
  if (!s.focus || s.justAnswered || s.quiet || !['teach', 'show', 'unclear'].includes(s.intent) || !shown(s) || usedOnce(s, 'zoom_out')) return false
  const next = nextIdea(s)
  if (!next || next.id === s.focus.id) return false
  const { asked, minutes } = s.sitting.here
  const long = asked >= 10 || minutes > 3 * WAYS[s.focus.kind].minutes
  return usedTwice(s, 'hard_check') || (long && Number.isFinite(minutesLeft(s)) && next.importance.score > s.focus.importance.score)
}

/** They got this idea wrong today, or were asked about the belief already. One question before the reason is enough. */
const believedBefore = (s: Situation) => !!s.focus && (s.attempts.some((a) => a.idea === s.focus!.id && a.result !== 'right' && Date.parse(s.now) - Date.parse(a.at) < 3 * 3_600_000) || s.recent.some((m) => m.rule === 'said what they believe' && m.idea === s.focus!.id))
const rightLately = (s: Situation, idea: string) => s.attempts.some((a) => a.idea === idea && a.result === 'right' && !a.helped && Date.parse(s.now) - Date.parse(a.at) < 3 * 3_600_000)

/** How to open an idea: beginners see one done first, everyone else predicts first. */
function open(s: Situation): Draft {
  if (s.focus && stateOf(s.attempts.filter((a) => a.idea === s.focus!.id), s.now).level.startsWith('pr')) return { kind: 'review', why: `You had ${name(s)} before. Is it still there?`, how: 'One question without help. Right: go on. Wrong: a short refresh, not the full lesson.', steps: ['check'] }
  // Right once today is not yet known, but it is no longer new.
  if (s.focus && rightLately(s, s.focus.id)) return { kind: 'practise', why: `Back to ${name(s)}: one more, and it is yours.`, how: 'You do not need to explain it again. One question in another form, without hints. Explain only what they miss.', steps: ['check'] }
  const w = way(s)
  const short = minutesLeft(s) < 90
  const how = `${w?.how ?? 'Start from what it is for, show it, then have them use it.'}${w ? ` Avoid: ${w.trap}` : ''}${short ? ' Time is short: essentials only, then one check.' : ''}`
  return s.level === 'beginner' && !['fact', 'reading', 'language'].includes(s.focus?.kind ?? s.kind ?? '')
    ? { kind: 'teach', why: `We start with ${name(s).replace(/[\s.?!]+$/, '')}.`, how, steps: short ? ['explain', 'example', 'check'] : ['explain', 'predict', 'example', 'try', 'check'], visuals: visualsFor(s) }
    : { kind: 'predict_first', why: `First your guess about ${name(s)}, then the reason.`, how: `${how} If they asked why or already said what they think, that was their guess: give the reason now, and let them predict a new case.`, steps: short ? ['predict', 'explain', 'check'] : ['predict', 'explain', 'try', 'check'], visuals: visualsFor(s) }
}

/** Parked ideas, and everything that rests on one: none of it is worth trying again in this sitting. */
export function waiting(s: Pick<Situation, 'ideas' | 'recent'>): Set<string> {
  const out = new Set(s.recent.flatMap((m) => (m.kind === 'park_it' && m.idea ? [m.idea] : [])))
  for (let size = -1; size !== out.size;) {
    size = out.size
    for (const i of s.ideas) if (i.needs.some((n) => out.has(n))) out.add(i.id)
  }
  return out
}

export function nextIdea(s: Pick<Situation, 'ideas' | 'attempts' | 'now' | 'minutes' | 'deadline' | 'recent' | 'plan'>): Idea | undefined {
  const minutes = minutesLeft(s as Situation)
  const wait = waiting(s)
  // Near an exam the plan for today comes first, without what they already did today.
  const did = (id: string) => {
    const mine = s.attempts.filter((a) => a.idea === id)
    return mine.some((a) => a.result === 'right' && Date.parse(s.now) - Date.parse(a.at) < 12 * 3_600_000) && stateOf(mine, s.now).level.startsWith('pr')
  }
  const today = s.plan?.today.find((id) => !wait.has(id) && !did(id))
  if (today) return s.ideas.find((i) => i.id === today)
  if (s.plan?.last) return undefined
  const { path } = planPath(s.ideas, s.attempts, s.now, Number.isFinite(minutes) ? minutes : undefined)
  return path.map((id) => s.ideas.find((i) => i.id === id)!).find((i) => !wait.has(i.id))
}

export function decide(situation: Situation): Move {
  const mine = situation.focus ? situation.attempts.filter((a) => a.idea === situation.focus!.id).sort((a, b) => a.at.localeCompare(b.at)) : []
  const last = situation.justAnswered ? mine.at(-1) : undefined
  let wrongInRow = 0
  while (last && mine.at(-1 - wrongInRow)?.result === 'wrong') wrongInRow++
  const notYet = last ? mine.length - 1 - mine.findLastIndex((a) => a.result === 'right' && a.confidence !== 1) : 0
  const learning = situation.justAnswered || ['teach', 'unstick', 'show', 'resume', 'catchup', 'unclear'].includes(situation.intent)
  const read = readSitting(situation.attempts, situation.now, situation.focus?.id)
  const sitting = situation.quiet || (situation.mode && situation.mode !== 'study' && !situation.justAnswered) ? { ...read, signs: {} } : read
  const view: View = { ...situation, sitting, mine, state: stateOf(mine, situation.now), wrongInRow, notYet, learning, ...(last && { last }) }
  const [rule, , then] = RULES.find(([, when]) => when(view))!
  const draft = then(view)
  const quiet = draft.kind === 'stop_teaching' || draft.kind === 'decline'
  // Every other thing that was noticed still shapes how the move is done.
  const also = situation.noticed.filter((n) => !draft.how.includes(SITUATIONS[n].do) && !(n === 'just_answer' && situation.graded !== 'no') && !(n === 'wrong_belief' && (rule === 'check their work' || believedBefore(situation))) && !(n === 'check_my_work' && rule.startsWith('their ')))
  // A mistake in their own notes comes before anything built on it.
  const first = quiet ? [] : also.filter((n) => n === 'notes_wrong' || n === 'files_disagree')
  const idea = draft.idea ?? situation.focus?.id
  const seen = Object.values(sitting.signs).join('; ')
  // What is really being given decides, not the word they came in with.
  const help: Help = HELP[rule === 'just explain' ? 'brief' : rule === 'read' || rule === 'reading still open' ? 'read' : rule.startsWith('graded') ? 'assignment' : situation.intent]
  return {
    kind: draft.kind,
    ...(idea && !quiet && { idea }),
    ...(draft.then && { then: draft.then }),
    ...(seen && !quiet && { seen }),
    mode: situation.mode ?? 'study',
    rule,
    why: first.length ? 'One thing in your notes needs settling first.' : draft.why,
    how: [...first.map((n) => `First: ${SITUATIONS[n].do}`), draft.how, ...(quiet ? [] : also.filter((n) => !(first as string[]).includes(n)).map((n) => SITUATIONS[n].do))].join(' '),
    steps: draft.steps ?? [],
    visuals: noticed(situation, 'cannot_see') ? [] : (draft.visuals ?? []),
    never: [
      ...(draft.kind === 'coach' ? (situation.graded === 'no' ? [] : ['Produce anything they could hand in for marks: not a sentence, not a line of code, not a result.']) : situation.graded === 'yes' ? ['Solve their graded question or write anything they could hand in. Use a similar one.'] : situation.graded === 'unknown' && (help.own || (situation.intent === 'unstick' && situation.hasMaterial && !situation.noticed.includes('wrong_belief'))) ? ['Solve a question that may be for marks. Use a similar one.'] : []),
      ...(quiet || situation.justAnswered ? [] : [help.never]),
      ...situation.noticed.filter((n) => !(n === 'just_answer' && situation.graded !== 'no')).map((n) => SITUATIONS[n].never),
    ],
    ...(!quiet && draft.kind !== 'ask_one_question' && { done: help.done }),
  }
}

export type Path = { path: string[]; leftOut: { idea: string; why: string }[]; minutes: number }

/**
 * An order that respects what depends on what, puts the most valuable first and fits the time.
 * An idea is only chosen together with the basics it still needs.
 */
export function planPath(ideas: readonly Idea[], attempts: readonly Attempt[], now: string, minutes?: number): Path {
  const byId = new Map(ideas.map((i) => [i.id, i]))
  const level = new Map(ideas.map((i) => [i.id, stateOf(attempts.filter((a) => a.idea === i.id), now)]))
  const state = (id: string) => level.get(id)!
  const known = (id: string) => state(id).level === 'practised' || state(id).level === 'proven'
  // Something shown weeks ago and due again needs a short check, not a place on the "done" list.
  const done = (id: string) => known(id) && !state(id).isDue
  const cost = (id: string) => WAYS[byId.get(id)!.kind].minutes * (known(id) ? 0.3 : state(id).level === 'learning' ? 0.6 : 1)

  const withBasics = (id: string, seen = new Set<string>()): string[] => {
    if (seen.has(id) || !byId.has(id) || done(id)) return []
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
