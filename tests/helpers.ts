import type { ReadFile } from '../src/shared/material.ts'
export const file = (name: string, ...pages: string[]): ReadFile => ({ name, kind: 'pdf', warnings: [], pages: pages.map((text, i) => ({ n: i + 1, text, heading: text.split(/[.\n]/)[0]!, lines: text.split('\n').map((t) => ({ text: t })) })) })
export const choice = (ask: string, more: object = {}) => ({
  ask, because: 'Loss means the network is full.', ...more,
  answer: { type: 'choice', options: [{ text: 'It halves', right: true }, { text: 'It doubles', mistake: 'mixes up loss and success', say: 'That is for success.' }] },
})
