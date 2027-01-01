/**
 * Every kind of help ProfX gives, each fully defined. The student never sees this list: they say what they need and one of these fits.
 * What is fixed here is what the help is. How it is given follows the student: their words, their time and how they have worked before.
 */
export type Help = {
  /** When this is what they need. The chat model chooses by these words. */
  when: string
  /** May it ask questions that test them? never, offer (one they can leave), yes, or depends: yes for a course, files or an exam, otherwise offer. */
  asks: 'never' | 'offer' | 'yes' | 'depends'
  /** What the student has in hand when it is done. */
  done: string
  /** The one thing that would spoil it. */
  never: string
  /** Something of their own that they may hand in. It stays theirs. */
  own?: true
}

export const HELP = {
  // understand
  answer: { when: 'a quick fact', asks: 'offer', done: 'They have the answer.', never: 'Turn it into a lesson.' },
  brief: { when: '"explain this", "what is", or the short version of something', asks: 'offer', done: 'They can follow the point and one concrete case.', never: 'Test them or ask about their level.' },
  preview: { when: 'a class or lecture is coming and they want to follow it', asks: 'never', done: 'They know what the class is about, its key words and one thing to listen for.', never: 'Teach the whole lecture.' },
  read: { when: 'they want to read something through in order, without questions', asks: 'never', done: 'They have read it in order and know the points to remember.', never: 'Say they know it because they read it.' },
  teach: { when: '"teach me", they want to really learn it', asks: 'yes', done: 'They used the idea alone on a case they had not seen.', never: 'Explain everything and check nothing.' },
  show: { when: 'they want to see one visual', asks: 'offer', done: 'They moved the picture and can say what changed.', never: 'Add a second visual.' },
  unstick: { when: 'they try but something does not make sense', asks: 'yes', done: 'The cause is found and they got past it.', never: 'Repeat the same explanation.' },
  // their own work
  assignment: { when: 'a problem or exercise, also when they want their answer checked', asks: 'yes', done: 'They did the next step of their own problem.', never: 'Work on a part they have not asked about.', own: true },
  write: { when: 'an essay, report, thesis or application: finding a point, order, or feedback on a draft', asks: 'offer', done: 'They know the one or two changes that matter most and make them in their own words.', never: 'Write or reword their sentences.', own: true },
  build: { when: 'their code, data, lab or project does not work, or they do not know how to begin', asks: 'offer', done: 'They found the cause themselves, or have a first piece that runs.', never: 'Hand over the finished code or analysis.', own: true },
  // practise
  quiz: { when: 'they want questions', asks: 'yes', done: 'They know what holds and the one thing to fix.', never: 'Give an answer away before they try.' },
  memorise: { when: 'many small things to know by heart: terms, words, dates, formulas', asks: 'yes', done: 'They recalled every item without a list in front of them, the missed ones twice.', never: 'Let them pick from options when they have to recall it.' },
  teachback: { when: 'they want to explain it to you', asks: 'yes', done: 'They know what their explanation covered and what it missed.', never: 'Take over the explaining.' },
  speak: { when: 'an oral exam, presentation, seminar or interview to practise', asks: 'yes', done: 'They went through it once aloud or in writing and have two things to change.', never: 'Interrupt a run to correct it.' },
  // tests and time
  exam: { when: 'they ask for a practice exam', asks: 'yes', done: 'They sat it whole and went through every miss.', never: 'Claim to know the real questions.' },
  catchup: { when: 'a test is coming and they want to prepare, or they are behind or missed classes', asks: 'yes', done: 'They know what to do first, what to skip, and have started.', never: 'Promise to cover everything.' },
  results: { when: 'they got a test or assignment back', asks: 'offer', done: 'Each lost mark has a cause, and the most expensive cause has a fix.', never: 'Judge them by the grade or teach it all again.' },
  plan: { when: 'several courses or deadlines, or what to do this week', asks: 'never', done: 'They have a short list with days on it and know the first thing to do today.', never: 'Fill every hour.' },
  map: { when: 'how a course fits together and where to start', asks: 'never', done: 'They see what rests on what and where to start.', never: 'List topics without how they connect.' },
  // keep
  resume: { when: 'go on with something from before, or see their lessons', asks: 'depends', done: 'They are back in the lesson they chose.', never: 'Start over.' },
  notes: { when: 'see or save notes', asks: 'never', done: 'Their notes are saved with the page they came from.', never: 'Replace their words with yours.' },
  cheatsheet: { when: 'a cheat sheet or summary page', asks: 'depends', done: 'One page with what is worth its space most.', never: 'Fill it with what they already know cold.' },
  unclear: { when: 'you cannot tell', asks: 'depends', done: 'You know what they need.', never: 'Show them a menu of features.' },
} as const satisfies Record<string, Help>

export const INTENTS = Object.keys(HELP) as [keyof typeof HELP, ...(keyof typeof HELP)[]]
export type Intent = keyof typeof HELP
