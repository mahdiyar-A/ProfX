/** Places boxes and arrows. Used by every drawing that has connections. */
import { graphlib, layout as arrange } from '@dagrejs/dagre'

export type Placed = {
  width: number
  height: number
  nodes: Record<string, { x: number; y: number }>
  edges: { from: string; to: string; points: { x: number; y: number }[]; middle: { x: number; y: number } }[]
}

export function layout(boxes: { id: string; w: number; h: number }[], links: { from: string; to: string }[], direction: 'LR' | 'TB', gap: { ranks: number; nodes: number }): Placed {
  const g = new graphlib.Graph({ multigraph: true })
  g.setGraph({ rankdir: direction, ranksep: gap.ranks, nodesep: gap.nodes, marginx: 4, marginy: 4 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const b of boxes) g.setNode(b.id, { width: b.w, height: b.h })
  links.forEach((l, i) => g.setEdge(l.from, l.to, {}, String(i)))
  arrange(g)
  const size = g.graph() as { width?: number; height?: number }
  return {
    width: Math.ceil(size.width ?? 100),
    height: Math.ceil(size.height ?? 100),
    nodes: Object.fromEntries(boxes.map((b) => { const n = g.node(b.id) as { x: number; y: number }; return [b.id, { x: n.x, y: n.y }] })),
    edges: links.map((l, i) => {
      const points = (g.edge(l.from, l.to, String(i)) as { points: { x: number; y: number }[] }).points
      return { ...l, points, middle: points[Math.floor(points.length / 2)]! }
    }),
  }
}

/** A line through the points with rounded bends. */
export function edgePath(p: { x: number; y: number }[]): string {
  if (p.length < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${q.x} ${q.y}`).join('')
  let d = `M${p[0]!.x} ${p[0]!.y}`
  for (let i = 1; i < p.length - 1; i++) {
    const next = p[i + 1]!
    const end = i === p.length - 2 ? next : { x: (p[i]!.x + next.x) / 2, y: (p[i]!.y + next.y) / 2 }
    d += `Q${p[i]!.x} ${p[i]!.y} ${end.x} ${end.y}`
  }
  return d
}
