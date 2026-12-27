// Ana ekran simgelerini public/favicon.svg'den üretir (DESIGN §9.1). Marka değişince: `node scripts/app-icons.mjs`.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const PAPER = '#F6F1E8'
const svg = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8')

/** `mark`: işaretin kenara oranı. Maskable'da telefon kenarları kırpar; işaret ortadaki %80'lik dairede kalır. */
const ICONS = [
  { file: 'icon-192.png', size: 192, mark: 1, background: 'transparent' },
  { file: 'icon-512.png', size: 512, mark: 1, background: 'transparent' },
  { file: 'icon-maskable-512.png', size: 512, mark: 0.6, background: PAPER },
  { file: 'apple-touch-icon.png', size: 180, mark: 0.7, background: PAPER },
]

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await browser.newPage()
for (const { file, size, mark, background } of ICONS) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>body{margin:0;height:100vh;display:grid;place-items:center;background:${background}}svg{width:${String(size * mark)}px;display:block}</style>${svg}`,
  )
  await page.screenshot({ path: join(PUBLIC, 'icons', file), omitBackground: background === 'transparent' })
}
await browser.close()
