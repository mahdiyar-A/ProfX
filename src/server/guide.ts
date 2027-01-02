/** Small, valid examples of each part of a lesson. The brain sends only the ones the next move needs, which keeps the chat light. */
import type { Answer, Broken, Visual } from '../shared/lesson.ts'

export const VISUALS: Record<Visual['type'], { use: string; example: object }> = {
  plot: {
    use: 'A formula the student can move. One or two sliders. `goal` makes it a small challenge. When the shape is the surprise, add draw: {ask, because}: they draw the curve they expect, then the real one appears over theirs. Formulas use * and ^, `equation` is LaTeX.',
    example: { type: 'plot', equation: 'A = P(1 + r)^t', x: { name: 't', label: 'Years', min: 0, max: 30 }, y: { label: 'Dollars' }, curves: [{ expr: '1000*(1+r/100)^t', label: 'Savings' }], controls: [{ name: 'r', label: 'Interest rate', min: 0, max: 12, step: 0.5, start: 3, unit: '%' }], readouts: [{ expr: '1000*(1+r/100)^30', label: 'After 30 years', unit: '$' }], goal: { say: 'Find a rate that turns $1000 into $4000 in 30 years', found: 'Under 5% is enough, because each year builds on the last.', when: '1000*(1+r/100)^30 >= 4000' } },
  },
  steps: {
    use: 'Anything that happens in stages, or a structure something travels through. layout: flow (left to right), down, layers (stacked), ring (cycle). `carry` shows what the traveller holds. Token "You" puts the student inside it.',
    example: { type: 'steps', layout: 'layers', token: 'You', parts: [{ id: 'app', label: 'Application' }, { id: 'tcp', label: 'Transport' }, { id: 'ip', label: 'Network' }], arrows: [{ from: 'app', to: 'tcp' }, { from: 'tcp', to: 'ip' }], frames: [{ say: 'You start as a message.', at: 'app', carry: ['Message'] }, { say: 'TCP wraps you and adds port numbers.', at: 'tcp', carry: ['TCP', 'Message'], guess: { ask: 'What does TCP add to you?', options: ['Port numbers', 'An IP address'], right: 0, because: 'Ports pick the program. Addresses come one layer down.' } }, { say: 'IP adds the addresses.', at: 'ip', carry: ['IP', 'TCP', 'Message'] }] },
  },
  cells: {
    use: 'An algorithm working on a list. Positions count from 0. `done` marks finished cells, `pointers` names positions.',
    example: { type: 'cells', frames: [{ say: 'Look at the middle.', cells: ['2', '5', '8', '12', '16'], light: [2], pointers: { mid: 2 } }, { say: '12 is larger than 8, so the left half is out.', cells: ['2', '5', '8', '12', '16'], done: [0, 1, 2], light: [3], pointers: { mid: 3 }, guess: { ask: 'We want 12. Which half do we keep?', options: ['Left', 'Right'], right: 1, because: 'The list is sorted and 12 is larger than 8.' } }] },
  },
  code: {
    use: 'Code run one line at a time beside its variables. `line` counts from 1.',
    example: { type: 'code', language: 'python', lines: ['total = 0', 'for n in [3, 4]:', '    total += n'], frames: [{ say: 'total starts at 0.', line: 1, vars: { total: '0' } }, { say: 'n is 3, so total becomes 3.', line: 3, vars: { n: '3', total: '3' }, guess: { ask: 'What is total after this line?', options: ['0', '3', '7'], right: 1, because: '0 + 3 is 3.' } }] },
  },
  system: {
    use: 'Cause and effect. Parts with `start` can be changed by the student, parts with `expr` follow. `says` gives the lesson of the current state. switch: true makes it on/off (0 or 1).',
    example: { type: 'system', parts: [{ id: 'price', label: 'Price', unit: '$', min: 1, max: 10, start: 4 }, { id: 'buyers', label: 'Buyers', min: 0, max: 100, expr: '110-10*price' }, { id: 'income', label: 'Income', unit: '$', min: 0, max: 320, expr: 'price*buyers' }], links: [{ from: 'price', to: 'buyers', effect: 'lowers' }, { from: 'buyers', to: 'income', effect: 'raises' }, { from: 'price', to: 'income', effect: 'raises' }], says: [{ when: 'price > 7', say: 'Each sale earns more, but too few people buy.' }], goal: { say: 'Find the price with the highest income', when: 'income >= 302' } },
  },
  compare: {
    use: 'Two to four things on the same features. `hide: true` makes the student recall that row first.',
    example: { type: 'compare', columns: ['Mitosis', 'Meiosis'], rows: [{ label: 'Cells made', cells: ['2', '4'] }, { label: 'Same DNA as the parent?', cells: ['Yes', 'No'], hide: true }] },
  },
  timeline: {
    use: 'Events in time. Notes say what caused the next one.',
    example: { type: 'timeline', events: [{ when: '1929', label: 'Markets crash', note: 'Banks lose the money they had lent.' }, { when: '1933', label: 'New Deal', note: 'A response to mass unemployment.' }] },
  },
  map: {
    use: 'How ideas connect. For the student\'s saved course use the show tool instead.',
    example: { type: 'map', ideas: [{ id: 'limit', label: 'Limit' }, { id: 'slope', label: 'Derivative' }], links: [{ from: 'limit', to: 'slope', label: 'is used to define' }] },
  },
  page: {
    use: 'The student\'s own page with exact words marked. Only for saved files.',
    example: { type: 'page', file: 'Lecture 3.pdf', page: 12, marks: ['the window is cut in half after a loss'] },
  },
}

export const ANSWERS: Record<Answer['type'], { use: string; example: object }> = {
  choice: { use: 'One right option. Three options are enough. Every wrong one is a real mistake with `mistake` and `say`.', example: { type: 'choice', options: [{ text: 'It halves', right: true }, { text: 'It doubles', mistake: 'Mixes up loss and success', say: 'Doubling happens when things go well.' }] } },
  many: { use: 'Several right options. Say "choose all that apply" in the question.', example: { type: 'many', options: [{ text: 'TCP', right: true }, { text: 'UDP', right: true }, { text: 'HTML', mistake: 'Takes a document format for a protocol' }] } },
  number: { use: 'A number. `value` may be a sum. `traps` are results of known mistakes.', example: { type: 'number', value: '0.5*9.81*2^2', tolerance: 0.1, unit: 'm', traps: [{ value: '9.81*2^2', mistake: 'Forgot the one half', say: 'Check the 1/2 in front.' }] } },
  blank: { use: 'One missing word or short phrase, written ___ in the question. List every wording you would accept.', example: { type: 'blank', accept: ['osmosis'] } },
  order: { use: 'Put in order. `items` in the right order. Add `before` pairs only if several orders are right.', example: { type: 'order', items: ['Client sends SYN', 'Server answers SYN-ACK', 'Client sends ACK'] } },
  sort: { use: 'Put each case in its group.', example: { type: 'sort', groups: ['Vector', 'Scalar'], items: [{ text: 'Velocity', group: 0 }, { text: 'Mass', group: 1 }, { text: 'Force', group: 0 }] } },
  spot: { use: 'One line is wrong. The student finds it.', example: { type: 'spot', lines: ['2x + 6 = 10', '2x = 16', 'x = 8'], wrong: 1, fix: '2x = 4' } },
  explain: { use: 'In their own words. `points` are what a full answer contains. You mark it with grade_answer.', example: { type: 'explain', points: ['Loss means the network is full', 'Sending less lets queues empty'] } },
}

export const QUESTION = { ask: 'What happens to the window after a loss?', answer: ANSWERS.choice.example, hints: ['Think about what a loss tells the sender'], because: 'A loss is read as a sign that the network is full.', newContext: false }

export const STEPS = `Each step: {kind, say, idea?, title?, visual?, question?, lines?, way?, rescue?, sources?, from?}
- say: what the teacher says, 1 to 3 short sentences. Math in $...$. **bold** for key terms.
- explain, predict, example (lines: [{text, why}]), try (hints allowed), check (no help), teachback, recap.
- way, on a step that explains: "worked example", "picture", "real case", "story", "formula first" or "contrast".
- predict, try, check and teachback need a question, or a visual with a guess or goal. A question always has ask, answer and because. The screen shuffles options and asks how sure they are.
- rescue: {say, visual?, question?}: another way in, shown only when they are stuck. Add one to the hardest step.
- sources: [{file, page, text}] with exact words from read_material. Never make one up.
- from: "classmate" for someone who holds a common mistake or asks the shy question.`

export function format(visuals: readonly Visual['type'][], answers: readonly Answer['type'][], basics = true): string {
  return [...(basics ? [STEPS, ...(answers.length ? [`question: ${JSON.stringify(QUESTION)}`] : [])] : []), ...answers.map(answerFormat), ...visuals.map(visualFormat)].join('\n')
}

const part = (o: { use: string; example: object }, field: string) => `${o.use}\n  ${field}: ${JSON.stringify(o.example)}`
const answerFormat = (a: Answer['type']) => `answer "${a}": ${part(ANSWERS[a], 'answer')}`
const visualFormat = (v: Visual['type']) => `visual "${v}": ${part(VISUALS[v], 'visual')}`

/** The right format for just the parts that went wrong, so one more try is enough. */
export function repair(broken: readonly Broken[]): string[] {
  const visuals = new Set(broken.map((b) => b.visual).filter((v) => v !== undefined))
  const answers = new Set(broken.map((b) => b.answer).filter((a) => a !== undefined))
  return [
    ...[...visuals].map((v) => (v in VISUALS ? visualFormat(v as Visual['type']) : `There is no visual "${v}". Use one of: ${Object.keys(VISUALS).join(', ')}`)),
    ...[...answers].map((a) => (a in ANSWERS ? answerFormat(a as Answer['type']) : `There is no answer type "${a}". Use one of: ${Object.keys(ANSWERS).join(', ')}`)),
  ]
}
