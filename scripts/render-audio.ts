/**
 * npm run audio:render — pre-renders every spoken line to MP3 so narration works offline
 * on every device (Arabic TTS is not available everywhere). The app never goes online.
 *
 * Engines (build machine only; ffmpeg must be on PATH, see docs/BUILD.md):
 *  - neural: Microsoft neural voices, which read fully vowelled Modern Standard Arabic
 *    correctly. Needs Python + `pip install edge-tts` (no key), or AZURE_SPEECH_KEY +
 *    AZURE_SPEECH_REGION for the official Azure AI Speech service (same voices).
 *  - gemini: Google AI Studio (Gemini TTS) voices, steered to read slowly and exactly as
 *    vowelled. Needs GEMINI_API_KEY; select with RAWDA_AR_VOICE=gemini:<voice>.
 *  - piper:  offline Piper TTS. Needs `pip install piper-tts` and a voice in .tools/voices.
 *
 * Incremental: existing clips are kept. Changing a language's voice re-renders that
 * language's clips beside the old ones and swaps when complete (see switchVoice; the
 * manifest records which voice produced each language).
 * Compare Arabic voices first with `npm run audio:sample`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { collectNarration } from '../src/content/narration'
import type { Lang } from '../src/domain/types'
import { rawDictionaries } from '../src/i18n'
import { clipKey } from '../src/services/audio/clipKey'
import { ROOT, loadBundle } from './lib/contentFs'

export type VoiceSpec =
  | { engine: 'neural'; voice: string; rate: string }
  | { engine: 'piper'; model: string }
  | { engine: 'gemini'; model: string; voice: string; tempo: number }

/** Default Arabic voice: Modern Standard Arabic (الفصحى). Override with RAWDA_AR_VOICE. */
export const DEFAULT_AR_VOICE = 'ar-SA-ZariyahNeural'
/** A little slower than normal speech: clearer for young children. */
export const CHILD_RATE = '-10%'
/** Gemini TTS model (Google AI Studio). Override with RAWDA_GEMINI_MODEL. */
export const GEMINI_MODEL = process.env.RAWDA_GEMINI_MODEL ?? 'gemini-2.5-flash-preview-tts'
/**
 * Gemini has no speaking-rate setting, so its clips are slowed afterwards (pitch kept).
 * 0.9 = 10% slower, matching CHILD_RATE. Override with RAWDA_GEMINI_TEMPO.
 */
export const GEMINI_TEMPO = Number(process.env.RAWDA_GEMINI_TEMPO ?? '0.9')

/** "gemini:Kore" selects a Gemini voice (needs GEMINI_API_KEY); anything else is a Microsoft neural voice. */
export function arabicVoice(name: string): VoiceSpec {
  return name.startsWith('gemini:')
    ? { engine: 'gemini', model: GEMINI_MODEL, voice: name.slice('gemini:'.length), tempo: GEMINI_TEMPO }
    : { engine: 'neural', voice: name, rate: CHILD_RATE }
}

const VOICES: Record<Lang, VoiceSpec> = {
  ar: arabicVoice(process.env.RAWDA_AR_VOICE ?? DEFAULT_AR_VOICE),
  en: { engine: 'piper', model: join(ROOT, '.tools', 'voices', 'en_US-hfc_female-medium.onnx') },
}
const AUDIO_DIR = join(ROOT, 'public', 'assets', 'audio')
const MANIFEST = join(ROOT, 'src', 'content', 'generated', 'audio-manifest.json')
const TMP = join(ROOT, '.audio-cache')
const PYTHON = process.env.PYTHON ?? 'python'

interface Manifest {
  version: number
  /** Which voice rendered each language, e.g. "neural:ar-SA-ZariyahNeural@-10%". */
  voices?: Partial<Record<Lang, string>>
  clips: Record<string, string>
}

export function voiceId(spec: VoiceSpec): string {
  if (spec.engine === 'neural') return `neural:${spec.voice}@${spec.rate}`
  if (spec.engine === 'gemini') return `gemini:${spec.model}/${spec.voice}@${spec.tempo}`
  return `piper:${basename(spec.model, '.onnx')}`
}

/**
 * Runs the engine for a batch of lines. Returns the intermediate file per key (absent
 * when the engine failed for that line). Shared with scripts/sample-voices.ts.
 */
export function synthesize(spec: VoiceSpec, jobs: { key: string; text: string }[], outDir: string): Map<string, string> {
  mkdirSync(outDir, { recursive: true })
  const ext = spec.engine === 'neural' ? 'mp3' : 'wav'
  const files = new Map(jobs.map((j) => [j.key, join(outDir, `${j.key}.${ext}`)]))
  const jobsFile = join(outDir, 'jobs.json')
  writeFileSync(jobsFile, JSON.stringify(jobs.map((j) => ({ text: j.text, out: files.get(j.key) }))), 'utf8')
  if (spec.engine === 'neural') {
    execFileSync(PYTHON, [join(ROOT, 'scripts', 'neural_batch.py'), spec.voice, spec.rate, jobsFile], { stdio: 'inherit' })
  } else if (spec.engine === 'gemini') {
    execFileSync(PYTHON, [join(ROOT, 'scripts', 'gemini_batch.py'), spec.model, spec.voice, jobsFile], { stdio: 'inherit' })
  } else {
    execFileSync(PYTHON, [join(ROOT, 'scripts', 'piper_batch.py'), spec.model, jobsFile], { stdio: 'inherit' })
  }
  // A refused request can leave an empty file: that is a missing clip, not a silent one.
  for (const [key, file] of files) if (!existsSync(file) || statSync(file).size === 0) files.delete(key)
  return files
}

/**
 * Trims leading/trailing silence and encodes mono 48 kbps: plenty for speech, small for the offline bundle.
 * A tempo below 1 slows the speech without changing its pitch.
 */
export function finalize(input: string, mp3: string, tempo = 1): void {
  const trim = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse'
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', input,
    '-af', tempo === 1 ? trim : `${trim},atempo=${tempo}`,
    '-ac', '1', '-b:a', '48k', mp3,
  ])
}

/** The post-processing tempo a voice needs (only Gemini voices are slowed afterwards). */
export function tempoOf(spec: VoiceSpec): number {
  return spec.engine === 'gemini' ? spec.tempo : 1
}

function readManifest(): Manifest {
  try {
    return JSON.parse(readFileSync(MANIFEST, 'utf8')) as Manifest
  } catch {
    return { version: 2, clips: {} }
  }
}

/**
 * A voice change renders the new voice beside the old one, in .audio-cache/next/, so the app
 * keeps speaking with the old clips until the new set is complete; then the folders swap.
 * Only lines the old voice already speaks are re-voiced: caption-only lines stay caption-only.
 * RENDER_LIMIT=n renders at most n clips per run (free API tiers); run again to continue.
 * Returns the voice the language's clips now come from.
 */
function switchVoice(lang: Lang, spec: VoiceSpec, before: string, dir: string, wanted: Map<string, { text: string }>): string {
  const id = voiceId(spec)
  const next = join(TMP, 'next', lang, id.replace(/[^\w.@-]+/g, '_'))
  mkdirSync(next, { recursive: true })
  const keys = readdirSync(dir).map((f) => f.replace(/\.mp3$/, '')).filter((k) => wanted.has(k))
  const pending = () => keys.filter((k) => !existsSync(join(next, `${k}.mp3`)))

  const batch = pending().slice(0, Number(process.env.RENDER_LIMIT ?? Infinity))
  if (batch.length) {
    console.log(`${lang}: voice change ${before} → ${id}; rendering ${batch.length} of ${pending().length} remaining clip(s)…`)
    const rendered = synthesize(spec, batch.map((k) => ({ key: k, text: wanted.get(k)!.text })), join(TMP, lang))
    for (const [key, file] of rendered) finalize(file, join(next, `${key}.mp3`), tempoOf(spec))
  }

  const left = pending().length
  if (left > 0) {
    console.log(`${lang}: ${keys.length - left}/${keys.length} clips ready in the new voice; the app keeps ${before} until all are done`)
    return before
  }
  rmSync(dir, { recursive: true, force: true })
  renameSync(next, dir)
  console.log(`${lang}: all ${keys.length} clips ready — switched to ${id}`)
  return id
}

function main() {
  const { bundle, errors } = loadBundle()
  if (errors.length) {
    console.error('Fix content problems first (npm run validate:content).')
    process.exit(1)
  }

  const lines = collectNarration(bundle, rawDictionaries)
  const wanted = new Map<string, { lang: Lang; text: string }>()
  for (const l of lines) wanted.set(clipKey(l.lang, l.text), l)
  console.log(`narration: ${wanted.size} distinct lines`)

  const previous = readManifest()
  const voices: Partial<Record<Lang, string>> = {}

  // RENDER_LANGS=en renders one language only (e.g. while the online Arabic voice is unavailable).
  const only = process.env.RENDER_LANGS?.split(',')
  for (const lang of ['ar', 'en'] as const) {
    if (only && !only.includes(lang)) {
      if (previous.voices?.[lang]) voices[lang] = previous.voices[lang]
      continue
    }
    const spec = VOICES[lang]
    const id = voiceId(spec)
    const dir = join(AUDIO_DIR, lang)
    mkdirSync(dir, { recursive: true })
    const before = previous.voices?.[lang]
    if (before && before !== id) {
      voices[lang] = switchVoice(lang, spec, before, dir, wanted)
      continue
    }
    // Record the configured voice only once every clip of the language comes from it.
    voices[lang] = before ?? id

    const todo = [...wanted].filter(([key, l]) => l.lang === lang && !existsSync(join(dir, `${key}.mp3`)))
    if (todo.length === 0) {
      console.log(`${lang}: all clips present`)
      continue
    }
    if (spec.engine === 'piper' && !existsSync(spec.model)) {
      console.error(`${lang}: voice model missing at ${spec.model} — skipping (app will fall back to device speech)`)
      continue
    }
    console.log(`${lang}: rendering ${todo.length} clip(s) with ${id}…`)
    const rendered = synthesize(spec, todo.map(([key, l]) => ({ key, text: l.text })), join(TMP, lang))
    for (const [key, file] of rendered) finalize(file, join(dir, `${key}.mp3`), tempoOf(spec))
    if (rendered.size === todo.length) voices[lang] = id
    else console.error(`${lang}: ${todo.length - rendered.size} clip(s) failed; run again to retry`)
  }

  // Remove clips no longer referenced by any text, then write the manifest from what exists.
  const clips: Record<string, string> = {}
  for (const lang of ['ar', 'en'] as const) {
    for (const file of readdirSync(join(AUDIO_DIR, lang))) {
      const key = file.replace(/\.mp3$/, '')
      if (!wanted.has(key)) {
        rmSync(join(AUDIO_DIR, lang, file))
        continue
      }
      clips[key] = `${lang}/${file}`
    }
  }
  const manifest: Manifest = { version: 2, voices, clips }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n', 'utf8')
  const missing = [...wanted.keys()].filter((k) => !(k in clips))
  console.log(`manifest: ${Object.keys(clips).length} clips${missing.length ? `, ${missing.length} still missing` : ''}`)
}

if (process.argv[1] && basename(process.argv[1]).startsWith('render-audio')) main()
