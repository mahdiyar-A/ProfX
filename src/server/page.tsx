/** A lesson or cheat sheet as one page to read or print, with nothing in it that runs. */
import { renderToStaticMarkup } from 'react-dom/server'
import type { Lesson } from '../shared/lesson.ts'
import { place } from '../shared/material.ts'
import { answerText } from '../screen/answers.tsx'
import { Text } from '../screen/text.tsx'

const STYLE = `body{max-width:44rem;margin:2rem auto;padding:0 1rem;font:17px/1.55 Georgia,serif;color:#141413;background:#fff}h1{font-size:1.7rem;line-height:1.2}h2{font-size:1.15rem;margin:0 0 .3rem}section{border-top:1px solid #dedcd3;padding:1rem 0;break-inside:avoid}p{margin:.3rem 0;white-space:pre-line}small,.by{color:#6a6963;font-size:.85rem}li{margin:.3rem 0}code{font-family:Consolas,monospace}@media print{body{margin:0;font-size:12pt}}`

export function pageOf(lesson: Lesson, course: string): string {
  return `<!doctype html>${renderToStaticMarkup(
    <html lang={/^[a-z]{2,3}(-[a-z0-9]+)*$/i.exec(lesson.language ?? '')?.[0] ?? 'en'}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'" />
        <meta name="viewport" content="width=device-width" />
        <title>{lesson.title}</title>
        <style dangerouslySetInnerHTML={{ __html: STYLE }} />
      </head>
      <body>
        <p className="by" dir="auto">{course}</p>
        <Text as="h1">{lesson.title}</Text>
        {lesson.steps.map((s) => (
          <section key={s.id}>
            {s.title && <Text as="h2">{s.title}</Text>}
            <Text>{s.say}</Text>
            {s.lines.length > 0 && <ol>{s.lines.map((l, i) => <li key={i} dir="auto"><Text as="span">{l.text}</Text>{l.why && <> <small><Text as="span">{l.why}</Text></small></>}</li>)}</ol>}
            {s.question && <><Text>{s.question.ask}</Text><Text>{`**${answerText(s.question)}**`}</Text><Text>{s.question.because}</Text></>}
            {s.visual && <p><small>There is a picture here. Open the lesson in ProfX to use it.</small></p>}
            {s.sources.length > 0 && <p><small>{s.sources.map((x) => `${x.file}, ${place(x)}`).join('; ')}</small></p>}
          </section>
        ))}
      </body>
    </html>,
  )}`
}
