import type { JSX } from 'react'

/** Seyrek piksel yıldızlar (x, y, boy; 0–100 ve rem). Yazıyla karışmasın diye soluk; hep durağandır. */
const STARS: readonly (readonly [number, number, number])[] = [
  [4, 22, 0.5], [9, 71, 0.375], [14, 44, 0.375], [18, 90, 0.5], [24, 13, 0.375], [29, 62, 0.5], [35, 33, 0.375], [38, 84, 0.375],
  [44, 2, 0.5], [49, 52, 0.375], [54, 77, 0.5], [58, 26, 0.375], [63, 93, 0.375], [67, 47, 0.5], [73, 16, 0.375], [77, 68, 0.375],
  [82, 38, 0.5], [87, 86, 0.375], [91, 11, 0.375], [96, 57, 0.5],
]

export default function ArcadeBackdrop(): JSX.Element {
  return (
    <>
      {STARS.map(([x, y, size]) => (
        <span
          key={x}
          className="absolute bg-ink opacity-35"
          style={{ left: `${String(x)}%`, top: `${String(y)}%`, width: `${String(size)}rem`, height: `${String(size)}rem` }}
        />
      ))}
    </>
  )
}
