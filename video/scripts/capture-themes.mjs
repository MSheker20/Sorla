#!/usr/bin/env node
// Tema kayıtları: gerçek display ekranının soru açılışını (/theme-scene) her tema ve dil için public/themes/<dil>/<tema>.mp4 yapar.
// Kullanım (temaların bulunduğu dalda `npm --prefix frontend run dev -- --port 5174` açıkken; API gerekmez):
//   node scripts/capture-themes.mjs <frontend klasörü> [http://localhost:5174] [tr,en]
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const [frontend, base = 'http://localhost:5174', langs] = process.argv.slice(2);
if (!frontend) throw new Error('frontend klasörünü verin');
const {chromium} = createRequire(resolve(frontend, 'package.json'))('@playwright/test');
const OUT = new URL('../public/themes/', import.meta.url).pathname;
/** Kayıt "SORU 3" kartından soruya geçişte başlar (sahne oynadıktan FROM sn sonra) ve şıklar gelene dek sürer. */
const FROM = 2.2;
const LENGTH = 2.6;

// Renkler ve yazı tipi sistem temalarının tek kaynağından (cmd/seed/sounds.go) okunur.
const seed = readFileSync(resolve(frontend, '../backend/cmd/seed/sounds.go'), 'utf8');
const themes = ['minimal', 'chalk', 'cyberpunk', 'arcade', 'studio', 'space'].map((style) => {
  const block = seed.match(new RegExp(`\\{dir: "${style}"[\\s\\S]*?ThemeColors\\{([\\s\\S]*?)\\}`));
  if (!block) throw new Error(`${style} teması sounds.go içinde yok`);
  const colors = Object.fromEntries([...block[1].matchAll(/(\w+): "(#\w+)"/g)].map(([, k, v]) => [k.replace(/(?!^)[A-Z]/g, '_$&').toLowerCase(), v]));
  return {style, font_family: block[0].match(/font: "(\w+)"/)[1], colors, assets: {}};
});

const browser = await chromium.launch();
for (const lang of langs ? langs.split(',') : ['tr', 'en']) {
  mkdirSync(join(OUT, lang), {recursive: true});
  for (const theme of themes) {
    const page = await browser.newPage({viewport: {width: 1920, height: 1080}, locale: lang === 'tr' ? 'tr-TR' : 'en-US'});
    await page.route('**/__cap', (r) =>
      r.fulfill({contentType: 'text/html', body: '<body style="margin:0"><iframe src="/theme-scene" style="border:0;width:1920px;height:1080px"></iframe>'}));
    await page.goto(`${base}/__cap`);
    const frame = page.frames()[1];
    const send = (kind) => page.evaluate((m) => document.querySelector('iframe').contentWindow.postMessage(m, location.origin), {kind, loud: false, scene: 'question', theme, run: kind === 'show' ? 1 : 2});
    // Önce durgun hâl: stil paketi ve yazı tipleri insin.
    await page.waitForLoadState('networkidle');
    await send('show');
    await frame.waitForSelector(`[data-style="${theme.style}"]`);
    await page.waitForTimeout(1500);

    const cdp = await page.context().newCDPSession(page);
    const frames = [];
    cdp.on('Page.screencastFrame', ({data, metadata, sessionId}) => {
      frames.push([metadata.timestamp, data]);
      // Kayıt biterken yolda kalan kare: sayfa kapanmış olabilir.
      cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => undefined);
    });
    await cdp.send('Page.startScreencast', {format: 'jpeg', quality: 95, maxWidth: 1920, maxHeight: 1080});
    const t0 = Date.now() / 1000;
    await send('play');
    await page.waitForTimeout((FROM + LENGTH) * 1000 + 200);
    await cdp.send('Page.stopScreencast');

    const dir = mkdtempSync(join(tmpdir(), 'tema-'));
    const list = frames.map(([at, data], i) => {
      writeFileSync(join(dir, `${i}.jpg`), Buffer.from(data, 'base64'));
      const next = frames[i + 1]?.[0] ?? at + 1;
      return `file ${i}.jpg\nduration ${(next - at).toFixed(4)}`;
    });
    writeFileSync(join(dir, 'list.txt'), list.join('\n'));
    const skip = Math.max(0, t0 + FROM - frames[0][0]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', join(dir, 'list.txt'), '-ss', String(skip), '-t', String(LENGTH), '-r', '30', '-vf', 'scale=1280:720', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', join(OUT, lang, `${theme.style}.mp4`)]);
    rmSync(dir, {recursive: true});
    console.log(`${lang}/${theme.style}: ${frames.length} kare`);
    await page.close();
  }
}
await browser.close();
