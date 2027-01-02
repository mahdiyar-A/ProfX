/** Lessons the screen tests walk through: one for every visual and every kind of answer, across subjects. */
import { ANSWERS, VISUALS } from '../../src/server/guide.ts'

const choice = { ask: 'What happens to the window after a loss?', because: 'A loss is read as a sign that the network is full, so TCP sends half as much.', hints: ['What does a loss tell the sender?'], answer: { type: 'choice', options: [{ text: 'It halves', right: true }, { text: 'It doubles', mistake: 'mixes up loss and success', say: 'Doubling happens when things go well.' }, { text: 'It stays the same', mistake: 'thinks loss is ignored', say: 'Then the queue would stay full.' }] } }
const teach = (title: string, steps: object[], more: object = {}) => ({ title, steps, ...more })
const visual = (type: keyof typeof VISUALS, say: string) => teach(type, [{ kind: 'explain', say, visual: VISUALS[type].example }])
const question = (type: keyof typeof ANSWERS, ask: string, kind = 'try') => teach(type, [{ kind, say: 'Your turn.', question: { ask, because: 'That is how it works.', hints: ['Think of the definition.'], answer: ANSWERS[type].example } }])

export const LESSONS: Record<string, { title: string; steps: object[]; purpose?: string; why?: string; ideas?: unknown[] }> = {
  cooling: teach('Why coffee cools fast, then slowly', [
    { kind: 'predict', say: 'A cup at 90 °C stands in a room at 20 °C.', visual: { type: 'plot', equation: 'T = 20 + 70*exp(-0.1*t)', x: { name: 't', label: 'Minutes', min: 0, max: 60 }, y: { label: 'Temperature, °C', min: 0, max: 100 }, curves: [{ expr: '20 + 70*e^(-k*t)', label: 'Real coffee' }], controls: [{ name: 'k', label: 'How fast heat escapes', min: 0.02, max: 0.3, step: 0.01, start: 0.1 }], readouts: [{ expr: '20 + 70*e^(-k*10)', label: 'After 10 minutes', unit: '°C' }], draw: { ask: 'Draw how the coffee cools over an hour.', because: 'The bigger the gap to the room, the faster heat leaves. As the gap shrinks, so does the speed.' } } },
    { kind: 'check', say: 'Without the graph.', question: { ask: 'When does the coffee lose the most heat in one minute?', because: 'Then the gap to the room is biggest.', answer: { type: 'choice', options: [{ text: 'In the first minute', right: true }, { text: 'Every minute the same', mistake: 'thinks cooling is a straight line', say: 'Then your line would never bend.' }, { text: 'Near the end', mistake: 'mixes up how cold with how fast', say: 'By then it is nearly at room temperature.' }] } } },
  ]),
  roots: teach('Slope of a curve', [
    ...['At x = 1, what is the slope of x²?', 'At x = 3, what is the slope of x²?'].map((ask, i) => ({ kind: 'check', idea: 'Derivatives', say: i ? 'One more.' : 'On your own.', question: { ask, because: 'The slope of x² is 2x.', answer: { type: 'number', value: String(2 + 4 * i), traps: [{ value: String((1 + 2 * i) ** 2), mistake: 'gives the height instead of the slope', say: 'That is how high the curve is, not how steep.' }] } } })),
  ], { ideas: [{ name: 'Limits', kind: 'concept', gist: 'What a value gets close to.' }, { name: 'Derivatives', kind: 'formula', gist: 'How steep a curve is at one point.', needs: ['Limits'] }] }),
  full: teach('Why TCP slows down', [
    { kind: 'predict', say: 'You send data and one packet never arrives.', question: { ...choice, ask: 'What should the sender do next?', answer: { type: 'choice', options: [{ text: 'Send less', right: true }, { text: 'Send more', mistake: 'thinks speed fixes loss' }] } } },
    { kind: 'explain', say: 'Move the rate and watch the queue. When the queue is full, packets are **lost**.', visual: { type: 'system', parts: [{ id: 'rate', label: 'Sending rate', unit: 'Mbps', min: 0, max: 20, start: 6 }, { id: 'queue', label: 'Queue', unit: '%', min: 0, max: 100, expr: 'clamp((rate-8)*20, 0, 100)' }, { id: 'lost', label: 'Lost packets', unit: '%', min: 0, max: 50, expr: 'if(rate > 13, (rate-13)*7, 0)' }], links: [{ from: 'rate', to: 'queue', effect: 'raises' }, { from: 'queue', to: 'lost', effect: 'raises' }], says: [{ when: 'lost > 0', say: 'The queue is full. New packets are thrown away.' }, { when: 'queue > 0', say: 'Packets are waiting.' }, { when: '1', say: 'Everything gets through at once.' }], goal: { say: 'Fill the queue without losing anything', when: 'queue >= 80 && lost == 0' } } },
    { kind: 'example', say: 'Here is one round, worked out.', lines: [{ text: '$w = 40$ packets are on the way', why: 'This is the window.' }, { text: 'One is lost, so $w = \\frac{40}{2} = 20$', why: 'Loss halves the window.' }, { text: 'Then $w = 21, 22, 23$', why: 'It grows by one each round.' }] },
    { kind: 'try', say: 'Now you.', question: choice, rescue: { say: 'Think of a road full of cars.', question: { ask: 'To clear a full road you let ___ cars in', because: 'Fewer cars let the jam clear.', answer: { type: 'blank', accept: ['fewer', 'less'] } } } },
    { kind: 'check', say: 'On your own.', question: { ask: 'The window is 64 and one packet is lost. What is it now?', because: 'Half of 64.', answer: { type: 'number', value: '32', unit: 'packets', traps: [{ value: '128', mistake: 'mixes up loss and success', say: 'That is what happens when things go well.' }] } } },
    { kind: 'teachback', say: 'Teach me.', question: { ask: 'Why does TCP slow down after a loss?', because: 'Loss means a full queue. Sending less lets it empty.', answer: { type: 'explain', points: ['Loss means full', 'Less traffic clears it'] } } },
  ], { why: 'This is what keeps the internet from jamming.', ideas: ['TCP congestion control'] }),
  formulas: teach('Formulas', [{ kind: 'try', say: 'Area is $x^2$, and half of it is $\\frac{1}{2}$. It holds 10^8 drops of H₂O.', question: { ask: 'What is $\\sqrt{x+1}$ for x = 3?', because: 'The root of 4 is 2.', answer: { type: 'number', value: '2' } } }]),
  french: teach('La pente', [{ kind: 'explain', say: 'La pente est $y = 3x + 1$. Elle monte.' }], { language: 'French' }),
  plot: visual('plot', 'Move the rate and watch your savings grow.'),
  steps: visual('steps', 'Be the message and go down the stack.'),
  flow: teach('flow', [{ kind: 'explain', say: 'Three messages open a connection.', visual: { type: 'steps', layout: 'flow', token: 'SYN', parts: [{ id: 'c', label: 'Client' }, { id: 's', label: 'Server' }], arrows: [{ from: 'c', to: 's', label: 'asks' }, { from: 's', to: 'c', label: 'agrees' }], frames: [{ say: 'The client asks.', at: 'c', carry: ['SYN'] }, { say: 'The server agrees.', at: 's', carry: ['SYN', 'ACK'], values: { s: 'waiting' } }, { say: 'Both are ready.', at: 'c', carry: ['ACK'], light: ['c', 's'] }] } }]),
  ring: teach('ring', [{ kind: 'explain', say: 'The water cycle never ends.', visual: { type: 'steps', layout: 'ring', token: 'Water', parts: [{ id: 'a', label: 'Ocean' }, { id: 'b', label: 'Clouds' }, { id: 'c', label: 'Rain' }, { id: 'd', label: 'Rivers' }], frames: [{ say: 'The sun warms the ocean.', at: 'a' }, { say: 'Water rises and cools.', at: 'b' }, { say: 'Drops fall.', at: 'c' }] } }]),
  cells: visual('cells', 'Find 12 in this sorted list.'),
  code: visual('code', 'Watch total change.'),
  system: visual('system', 'Change the price and follow what happens.'),
  compare: visual('compare', 'Two ways a cell divides.'),
  timeline: visual('timeline', 'From the crash to the New Deal.'),
  map: teach('map', [{ kind: 'explain', say: 'Everything rests on limits.', visual: { type: 'map', ideas: [{ id: 'f', label: 'Functions', state: 'proven' }, { id: 'l', label: 'Limits', state: 'practised' }, { id: 'c', label: 'Continuity', state: 'learning', due: true }, { id: 'd', label: 'Derivatives', state: 'learning', note: 'How fast something changes at one moment.' }, { id: 'i', label: 'Integrals', state: 'new' }, { id: 't', label: 'Fundamental theorem', state: 'new' }], links: [{ from: 'f', to: 'l' }, { from: 'l', to: 'c' }, { from: 'l', to: 'd' }, { from: 'd', to: 't' }, { from: 'i', to: 't' }, { from: 'l', to: 'i' }], path: ['l', 'c', 'd', 'i', 't'] } }], { purpose: 'show' }),
  bigmap: teach('bigmap', [{ kind: 'explain', say: 'Start with **Topic 1**.', visual: { type: 'map', ideas: Array.from({ length: 24 }, (_, i) => ({ id: `t${i}`, label: `Topic ${i + 1} with a name`, weight: 1 - i / 24, state: i < 3 ? 'proven' : 'new' })), links: Array.from({ length: 34 }, (_, i) => ({ from: `t${i % 17}`, to: `t${(i % 17) + 1 + ((i * 5) % 6)}` })), path: ['t0', 't1', 't2'] } }], { purpose: 'show' }),
  choice: teach('choice', [{ kind: 'try', say: 'Your turn.', question: choice }]),
  many: question('many', 'Which of these are protocols? Choose all that apply.'),
  number: question('number', 'A stone falls for 2 s. How far does it fall?', 'check'),
  blank: question('blank', 'Water moves through a membrane by ___.'),
  order: question('order', 'Put the handshake in order.'),
  sort: question('sort', 'Vector or scalar?'),
  spot: question('spot', 'One line is wrong. Which one?'),
  explain: question('explain', 'Why does TCP slow down after a loss?', 'teachback'),
  quiz: teach('Quick quiz', ['First?', 'Second?', 'Third?'].map((ask) => ({ kind: 'check', say: 'On your own.', question: { ask, because: 'Half of 40.', answer: { type: 'number', value: '20' } } })), { purpose: 'quiz' }),
  exam: teach('Practice exam', [{ kind: 'check', say: 'Question 1', question: choice }, { kind: 'check', say: 'Question 2', question: { ...choice, ask: 'What is half of 40?', answer: { type: 'number', value: '20' } } }], { purpose: 'exam' }),
  reading: teach('Something to read', [{ kind: 'explain', title: 'First', say: 'The opening part.' }, { kind: 'explain', title: 'Second', say: 'The closing part.' }], { purpose: 'read' }),
  sheet: teach('Cheat sheet', [{ kind: 'recap', title: 'Growth', say: 'Savings follow $A = P(1 + r)^t$. At 5% they double in about 14 years.' }, { kind: 'recap', title: 'Your usual slip', say: 'You use 5 instead of 0.05. Turn percent into a decimal **first**.' }], { purpose: 'sheet' }),
  persianplot: teach('رشد پس‌انداز', [{ kind: 'explain', say: 'نرخ را تغییر بده.', visual: VISUALS.plot.example }]),
  persian: teach('شیب خط', [{ kind: 'try', say: 'شیب یعنی **تغییر** y تقسیم بر تغییر x.', question: { ask: 'شیب خط $y = 3x + 1$ چند است؟', because: 'ضریب x همان شیب است.', answer: { type: 'number', value: '3' } } }]),
}
