import { Fragment, type JSX } from 'react'

import { parseRich } from '@/lib/richText'

/** `**kalın**` / `*italik*` işaretli metni çizer (PC §3.8); HTML yorumlanmaz. */
export function RichText({ text }: { text: string }): JSX.Element {
  return (
    <>
      {parseRich(text).map((s) => {
        const inner = s.italic ? <em className="italic">{s.text}</em> : s.text
        return s.bold ? (
          <strong key={s.at} className="font-extrabold">
            {inner}
          </strong>
        ) : (
          <Fragment key={s.at}>{inner}</Fragment>
        )
      })}
    </>
  )
}
