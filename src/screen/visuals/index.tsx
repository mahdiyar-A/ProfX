import { Component, type ReactNode } from 'react'
import type { Visual as AnyVisual } from '../../shared/lesson.ts'
import type { Cue } from '../parts.tsx'
import { Cells, Code, Steps } from './frames.tsx'
import { MapView } from './map.tsx'
import { Plot } from './plot.tsx'
import { Compare, PageView, Timeline } from './still.tsx'
import { SystemView } from './system.tsx'

/** A drawing that fails must not take the lesson with it. */
class Safe extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch() { this.props.onFail() }
  override render() { return this.state.failed ? <p className="quiet-text">This drawing could not be shown. The words below still work.</p> : this.props.children }
}

export function VisualView({ visual: v, ...p }: { visual: AnyVisual; cue?: Cue | undefined; onDone: () => void; lesson: string; big: boolean; saved: boolean }) {
  const draw = () => {
    switch (v.type) {
      case 'plot': return <Plot v={v} {...p} />
      case 'system': return <SystemView v={v} {...p} />
      case 'steps': return <Steps v={v} {...p} />
      case 'cells': return <Cells v={v} {...p} />
      case 'code': return <Code v={v} {...p} />
      case 'compare': return <Compare v={v} {...p} />
      case 'timeline': return <Timeline v={v} {...p} />
      case 'map': return <MapView v={v} {...p} />
      case 'page': return <PageView v={v} {...p} />
    }
  }
  return <figure className={`visual v-${v.type}`}><Safe onFail={p.onDone}>{draw()}</Safe></figure>
}
