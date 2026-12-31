import { expect, test } from 'vitest'
import { place } from '../src/screen/text.tsx'
import { freeSpot } from '../src/screen/visuals/labels.ts'

test.each([
  ['Minutes', 17.5, 'At 17.5 minutes'], ['Time (min)', 5, 'At 5 min'], ['Distance, km', 2, 'At 2 km'], ['Speed (m/s)', 3, 'At 3 m/s'], ['Angle (°)', 45, 'At 45°'],
  ['Price (P)', 5, 'Where price (P) is 5'], ['Quantity sold', 40, 'Where quantity sold is 40'], ['x', 2, 'Where x is 2'], ['pH', 7, 'Where pH is 7'], ['GDP', 3, 'Where GDP is 3'],
])('%s reads naturally', (axis, value, said) => expect(place(axis, value)).toBe(said))

const box = { l: 40, r: 640, t: 24, b: 260 }
test.each([
  ['a line that ends on the curve', (x: number) => 50 + (x - 40) * 0.3],
  ['a line close above the curve', (x: number) => 200 - 150 * Math.exp(-(x - 40) / 100) * 1.1],
  ['a line that zigzags across it', (x: number) => 130 + 90 * Math.sin(x / 60)],
])('names avoid every line and each other: %s', (_, mine) => {
  const real = (x: number) => 230 - 180 * Math.exp(-(x - 40) / 100)
  const spots = [real, mine].reduce<ReturnType<typeof freeSpot>[]>((got, own) => [...got, freeSpot(80, own, [real, mine], box, got)], [])
  for (const s of spots) {
    expect(s.l >= box.l && s.r <= box.r && s.t >= box.t && s.b <= box.b).toBe(true)
    for (const f of [real, mine]) for (let x = s.l; x <= s.r; x++) expect(f(x) < s.t || f(x) > s.b).toBe(true)
  }
  expect(spots[0]!.r <= spots[1]!.l || spots[1]!.r <= spots[0]!.l || spots[0]!.b <= spots[1]!.t || spots[1]!.b <= spots[0]!.t).toBe(true)
})
