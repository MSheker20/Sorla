#!/usr/bin/env node
// Sahne seslendirmesi: src/scenes/*/<dil>.json → public/voice/<dil>/<sahne>.mp3 + manifest.json (süreler).
// Kullanım:
//   node scripts/voice.mjs --dry                 # üretmeden karakter sayısı (kredi tahmini)
//   node scripts/voice.mjs --lang tr             # yalnız değişen TR sahneleri
//   node scripts/voice.mjs --only 08-this-or-that --force
//   node scripts/voice.mjs voices tr             # kütüphaneden aday sesler (önizleme bağlantılarıyla, kredi harcamaz)
//   node scripts/voice.mjs sync                  # elle/MCP ile konan mp3'lerin süresini (ffprobe) manifest'e yazar
// Anahtar: video/.env içinde ELEVENLABS_API_KEY (git'e girmez).
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const API = 'https://api.elevenlabs.io';
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);

if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
const KEY = process.env.ELEVENLABS_API_KEY;
const needKey = () => {
  if (!KEY) {
    console.error('ELEVENLABS_API_KEY yok: video/.env dosyasına ELEVENLABS_API_KEY=... satırını ekleyin.');
    process.exit(1);
  }
};

if (args[0] === 'voices') {
  needKey();
  const lang = args[1] ?? 'tr';
  const q = new URLSearchParams({language: lang, gender: 'female', age: 'young', page_size: '15', sort: 'trending'});
  const res = await fetch(`${API}/v1/shared-voices?${q}`, {headers: {'xi-api-key': KEY}});
  if (!res.ok) throw new Error(`shared-voices ${res.status}: ${await res.text()}`);
  for (const v of (await res.json()).voices) {
    console.log(`${v.voice_id}\t${v.name}\t${v.accent ?? ''}\t${v.descriptive ?? v.use_case ?? ''}\t${v.preview_url}`);
  }
  process.exit(0);
}

const config = JSON.parse(readFileSync(join(ROOT, 'voice.config.json'), 'utf8'));
const hashOf = (text, voiceId) => createHash('sha256').update(JSON.stringify([text, voiceId, config.model, config.settings])).digest('hex').slice(0, 16);
const manifestPath = join(ROOT, 'public/voice/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const scenesDir = join(ROOT, 'src/scenes');
const scenes = readdirSync(scenesDir, {withFileTypes: true}).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const langs = opt('lang') ? [opt('lang')] : ['tr', 'en'];
const only = opt('only');

if (args[0] === 'sync') {
  for (const lang of langs) {
    for (const id of scenes) {
      const file = `voice/${lang}/${id}.mp3`;
      if (!existsSync(join(ROOT, 'public', file))) continue;
      const text = JSON.parse(readFileSync(join(scenesDir, id, `${lang}.json`), 'utf8')).voice;
      const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(ROOT, 'public', file)], {encoding: 'utf8'});
      manifest[lang] ??= {};
      manifest[lang][id] = {file, seconds: Math.round(Number(out) * 100) / 100, hash: hashOf(text, config.voices[lang])};
    }
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log('manifest güncellendi');
  process.exit(0);
}

let total = 0;
for (const lang of langs) {
  const voiceId = config.voices[lang];
  const texts = scenes.map((id) => [id, JSON.parse(readFileSync(join(scenesDir, id, `${lang}.json`), 'utf8')).voice]);
  for (const [i, [id, text]] of texts.entries()) {
    if (only && only !== id) continue;
    const hash = hashOf(text, voiceId);
    const prev = manifest[lang]?.[id];
    if (!flag('force') && prev?.hash === hash && existsSync(join(ROOT, 'public', prev.file))) continue;
    total += text.length;
    console.log(`${lang}/${id}: ${text.length} karakter`);
    if (flag('dry')) continue;
    needKey();
    if (!voiceId) throw new Error(`voice.config.json içinde voices.${lang} boş`);
    const res = await fetch(`${API}/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: {'xi-api-key': KEY, 'content-type': 'application/json'},
      body: JSON.stringify({
        text,
        model_id: config.model,
        ...(config.settings ? {voice_settings: config.settings} : {}),
        // Komşu sahneler tonlamayı sürekli tutar.
        previous_text: texts[i - 1]?.[1],
        next_text: texts[i + 1]?.[1],
      }),
    });
    if (!res.ok) throw new Error(`${lang}/${id}: ${res.status} ${await res.text()}`);
    const body = await res.json();
    const file = `voice/${lang}/${id}.mp3`;
    writeFileSync(join(ROOT, 'public', file), Buffer.from(body.audio_base64, 'base64'));
    const ends = body.alignment.character_end_times_seconds;
    manifest[lang] ??= {};
    manifest[lang][id] = {file, seconds: Math.round(ends[ends.length - 1] * 100) / 100, hash};
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }
}
console.log(`Toplam ${total} karakter${flag('dry') ? ' (deneme, üretilmedi)' : ''}.`);
