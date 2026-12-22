import type { JSX } from 'react'

import dust from './dust.svg'

/** Silinmiş tahtada kalan tebeşir tozu; hep durağandır. */
export default function ChalkBackdrop(): JSX.Element {
  return <div className="absolute inset-0" style={{ background: `url("${dust}") 0 0 / 100% 100%` }} />
}
