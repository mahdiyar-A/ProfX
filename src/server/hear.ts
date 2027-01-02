/**
 * Writes one recording into words. Runs in a process of its own: a fault in the speech library ends this process and never ProfX.
 * It prints one line of JSON for each finished piece.
 */
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Line } from '../shared/material.ts'

/** `upTo`: everything before this second is written. `end`: the sound is over. */
export type Heard = { upTo: number; lines: Line[]; end?: true }
/** The parts of the speech library that are used here. */
type Library = {
  createOfflineRecognizer(config: object): object
  createOfflineStream(recognizer: object, words?: string): object
  acceptWaveformOffline(stream: object, sound: { samples: Float32Array; sampleRate: number }): void
  decodeOfflineStream(recognizer: object, stream: object): void
  getOfflineStreamResultAsJson(stream: object): string
}

/** A file that is really a playlist may not make the converter open something on the internet. */
export const LOCAL = ['-protocol_whitelist', 'file']
const RATE = 16_000
/** The model hears this much at once. */
const PIECE = 25 * RATE
/** The cut goes to the quietest moment in the last seconds of a piece, so it does not go through a word. */
const LOOK = 8 * RATE
const MOMENT = 0.3 * RATE
/** Loudness below which there is nothing to write. A quiet voice at the back of a hall is several times louder. */
const SILENT = 0.001

const loudness = (s: Float32Array, from: number, to: number) => { let sum = 0; for (let i = from; i < to; i++) sum += s[i]! ** 2; return Math.sqrt(sum / (to - from)) }

export function quietest(sound: Float32Array): number {
  let best = sound.length
  let low = Infinity
  for (let i = Math.max(0, sound.length - LOOK); i + MOMENT <= sound.length; i += RATE / 20) {
    const now = loudness(sound, i, i + MOMENT)
    if (now < low) [low, best] = [now, i + MOMENT / 2]
  }
  return best
}

export function silent(sound: Float32Array): boolean {
  for (let i = 0; i < sound.length; i += MOMENT) if (loudness(sound, i, Math.min(sound.length, i + MOMENT)) > SILENT) return false
  return true
}

/** One line for each sentence, with the second it starts at. */
export function sentences(tokens: readonly string[], times: readonly number[], from: number): Line[] {
  const lines: Line[] = []
  let text = ''
  let at = from
  const flush = () => { if (text.trim()) lines.push({ text: text.trim(), at: Math.round(at * 10) / 10 }); text = '' }
  tokens.forEach((token, i) => {
    if (/^\s/.test(token) && (/[.?!]$/.test(text) || text.length > 300)) flush()
    if (!text.trim()) at = from + (times[i] ?? 0)
    text += token
  })
  flush()
  return lines
}

/** The words the model does not know as a whole, so it is likely to write something else. Common words are one or two parts for it. */
export function rare(words: readonly string[], parts: ReadonlySet<string>): string[] {
  const count = (word: string) => {
    const w = `▁${word}`
    let n = 0
    for (let at = 0; at < w.length; n++) {
      let end = w.length
      while (end > at && !parts.has(w.slice(at, end))) end--
      if (end === at) return 0
      at = end
    }
    return n
  }
  return words.filter((w) => count(w) > 2).slice(0, 100)
}

/** `kit`: the folder with the downloaded speech library, model and converter. */
export async function hear(kit: string, path: string, from: number, print: (h: Heard) => void, words: readonly string[] = []): Promise<void> {
  const library = createRequire(import.meta.url)(join(kit, 'library', 'package', 'sherpa-onnx.node')) as Library
  const model = (name: string) => join(kit, name)
  const parts = readFileSync(model('tokens.txt'), 'utf8').trimEnd().split('\n').map((l) => l.slice(0, l.lastIndexOf(' ')))
  const terms = rare(words, new Set(parts)).join('/')
  // The library wants the parts with their rank. The first 275 are letters and marks, without one.
  if (terms) writeFileSync(model('parts.txt'), parts.slice(0, -1).map((p, i) => `${p}\t${i < 275 ? 0 : 274 - i}\n`).join(''))
  const recognizer = library.createOfflineRecognizer({
    ...(terms && { decodingMethod: 'modified_beam_search', maxActivePaths: 4, hotwordsScore: 4 }),
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder: model('encoder.int4.onnx'), decoder: model('decoder.int8.onnx'), joiner: model('joiner.int8.onnx') }, tokens: model('tokens.txt'), modelType: 'nemo_transducer', numThreads: 2, provider: 'cpu', ...(terms && { modelingUnit: 'bpe', bpeVocab: model('parts.txt') }) },
  })
  const write = (sound: Float32Array, at: number): Line[] => {
    if (silent(sound)) return []
    const stream = terms ? library.createOfflineStream(recognizer, terms) : library.createOfflineStream(recognizer)
    library.acceptWaveformOffline(stream, { samples: sound, sampleRate: RATE })
    library.decodeOfflineStream(recognizer, stream)
    const { tokens, timestamps } = JSON.parse(library.getOfflineStreamResultAsJson(stream)) as { tokens: string[]; timestamps: number[] }
    return sentences(tokens, timestamps, at)
  }

  const converter = spawn(join(kit, 'ffmpeg.exe'), ['-v', 'error', '-nostdin', '-ss', String(from), ...LOCAL, '-i', path, '-vn', '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-'], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true })
  const piece = new Float32Array(PIECE)
  const bytes = new Uint8Array(piece.buffer)
  let filled = 0
  let at = from
  const next = (length: number) => {
    const lines = write(piece.slice(0, length), at)
    at += length / RATE
    print({ upTo: at, lines })
  }
  for await (const chunk of converter.stdout as AsyncIterable<Buffer>) {
    for (let used = 0; used < chunk.length; ) {
      const some = chunk.subarray(used, used + bytes.length - filled)
      bytes.set(some, filled)
      filled += some.length
      used += some.length
      if (filled < bytes.length) continue
      const cut = quietest(piece)
      next(cut)
      piece.copyWithin(0, cut)
      filled = (PIECE - cut) * 4
    }
  }
  const rest = Math.floor(filled / 4)
  if (rest > RATE / 10) next(rest)
  print({ upTo: at, lines: [], end: true })
}
