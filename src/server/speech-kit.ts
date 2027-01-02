/**
 * What turns speech into words, fetched once onto the student's computer after their yes: a speech library, a model and a sound converter.
 * None of it ships with ProfX. Every file has a fixed version and a checksum, and nothing is used before its checksum is right.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { createGunzip } from 'node:zlib'

/** `sum`: the algorithm and the checksum in base64 or hex, as its makers publish it. */
export type Part = { url: string; name: string; bytes: number; sum: string; unpack?: 'gz' | 'tgz' }

/** sherpa-onnx, Apache-2.0. */
const library = (platform: string, bytes: number, sum: string): Part => ({ url: `https://registry.npmjs.org/sherpa-onnx-${platform}/-/sherpa-onnx-${platform}-2.0.4.tgz`, name: 'library', bytes, sum: `sha512-${sum}`, unpack: 'tgz' })
/** FFmpeg, GPL: a program of its own that is started and never linked. */
const converter = (platform: string, bytes: number, sum: string): Part => ({ url: `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-${platform}.gz`, name: 'ffmpeg.exe', bytes, sum: `sha256-${sum}`, unpack: 'gz' })
/** Parakeet Redux, CC BY 4.0, by Moondream from NVIDIA's Parakeet. 25 European languages, which it tells apart by itself. */
const model = (name: string, bytes: number, sum: string): Part => ({ url: `https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-redux-int4/resolve/1c67bb26a4625f3167c2e6fc16394cba227151a3/${name}`, name, bytes, sum: `sha256-${sum}` })

const MODEL = [
  model('encoder.int4.weights', 328_192_000, '5fbbdc7f17fc2ef4895210425a656472b9015afd66183a3dab6822219def1a91'),
  model('encoder.int4.onnx', 41_929_245, 'cb828d8fafdaa1cc6d1778bc3f2749bd537a84c4203f461abe703f5cc246f0ee'),
  model('decoder.int8.onnx', 11_845_274, '208eb17e9580245ee596a467045e5bd013e4a4225df30f53b801743406223453'),
  model('joiner.int8.onnx', 6_355_277, 'b37a7e10c1747684caba81f4209068a9dc8427f80ba4a180b9d9b05d045d2e40'),
  model('tokens.txt', 93_939, 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d'),
]
const COMPUTERS: Record<string, Part[]> = {
  'win32-x64': [library('win-x64', 9_321_134, 'Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g=='), converter('win32-x64', 29_581_307, '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77')],
  'darwin-arm64': [library('darwin-arm64', 10_822_267, 's4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q=='), converter('darwin-arm64', 19_246_198, '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa')],
  'darwin-x64': [library('darwin-x64', 12_045_255, '5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q=='), converter('darwin-x64', 25_296_431, '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106')],
  'linux-x64': [library('linux-x64', 11_957_555, 'jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ=='), converter('linux-x64', 29_354_986, 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa')],
  'linux-arm64': [library('linux-arm64', 14_753_238, 'iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA=='), converter('linux-arm64', 25_568_691, '754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0')],
}
/** The parts for this computer, or nothing when it is a kind that cannot do this. */
export const partsFor = (computer = `${process.platform}-${process.arch}`): Part[] | undefined => COMPUTERS[computer] && [...COMPUTERS[computer], ...MODEL]

const sizeOf = (path: string) => stat(path).then((s) => s.size, () => 0)
const run = promisify(execFile)

async function right(path: string, sum: string): Promise<boolean> {
  const [kind, wanted] = [sum.slice(0, 6), sum.slice(7)]
  const hash = createHash(kind)
  await pipeline(createReadStream(path), hash)
  return hash.digest(kind === 'sha512' ? 'base64' : 'hex') === wanted
}

export function speechKit(home: string, parts: Part[]) {
  const dir = join(home, 'speech', 'kit-1')
  const ready = join(dir, 'ready')
  const total = parts.reduce((sum, p) => sum + p.bytes, 0)

  /** Goes on where an earlier try stopped. */
  async function fetchPart(part: Part, signal: AbortSignal): Promise<void> {
    const to = join(dir, part.name)
    const packed = `${to}.part`
    const done = `${to}.ok`
    if (await sizeOf(done)) return
    const have = await sizeOf(packed)
    if (have < part.bytes) {
      const answer = await fetch(part.url, { signal, headers: have ? { range: `bytes=${have}-` } : {} })
      if (!answer.ok || !answer.body) throw new Error(`The download answered ${answer.status}.`)
      await pipeline(answer.body, createWriteStream(packed, { flags: answer.status === 206 ? 'a' : 'w' }), { signal })
    }
    if (!(await right(packed, part.sum))) {
      await rm(packed, { force: true })
      throw new Error('A downloaded file was damaged.')
    }
    if (part.unpack === 'tgz') {
      await mkdir(to, { recursive: true })
      // Windows has its own tar, and another one that is found first may not understand C:\.
      await run(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xzf', packed, '-C', to], { windowsHide: true })
      await rm(packed)
    } else if (part.unpack === 'gz') {
      await pipeline(createReadStream(packed), createGunzip(), createWriteStream(to))
      await chmod(to, 0o755)
      await rm(packed)
    } else await rename(packed, to)
    await writeFile(done, part.sum)
  }

  return {
    dir,
    megabytes: Math.ceil(total / 10_000_000) * 10,
    ready: async () => (await sizeOf(ready)) > 0,
    /** Hundredths that are here. */
    async share(): Promise<number> {
      let here = 0
      for (const p of parts) here += (await sizeOf(join(dir, `${p.name}.ok`))) ? p.bytes : await sizeOf(join(dir, `${p.name}.part`))
      return Math.min(99, Math.floor((here / total) * 100))
    },
    async fetch(signal: AbortSignal): Promise<void> {
      await mkdir(dir, { recursive: true })
      for (const part of parts) await fetchPart(part, signal)
      await writeFile(ready, 'yes')
    },
  }
}
export type SpeechKit = ReturnType<typeof speechKit>
