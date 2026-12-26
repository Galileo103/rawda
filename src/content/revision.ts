import { type Rng, shuffle } from '../domain/rng'
import type { AreaId, Lang } from '../domain/types'
import { type Dict, fmt } from '../i18n'
import { letterLessonWords, sillyWordOk } from './funGames'
import { type Letter, firstLetterOf, lettersFor, numberName } from './games'
import { HAND_HEXES } from './pictureSources'
import type { Activity, ChoiceItem, FindAllItem, LexEntry, Visual } from './schemas'

/**
 * "My revision": questions in the school's own formats, made on the spot from what the child
 * has LEARNED (lessons taken, corrected by the parent's marks; see domain/learned.ts).
 * Every question is about a learned letter or number. Wrong options come from other learned
 * ones first, and from the rest of the alphabet only when there are not enough.
 * Pure (no Vite APIs), so the audio build can list every line it says.
 */

export const REVISION_ACTIVITY = 'revision'
export const TEST_ACTIVITY = 'test'
export type RevisionMode = typeof REVISION_ACTIVITY | typeof TEST_ACTIVITY
export const REVISION_LENGTH: Record<RevisionMode, number> = { revision: 6, test: 12 }
export const isRevisionActivity = (id: string): id is RevisionMode => id === REVISION_ACTIVITY || id === TEST_ACTIVITY

export type RevisionTask = ({ template: 'choice'; item: ChoiceItem } | { template: 'findall'; item: FindAllItem }) & { kind: QuestionKind; areaId: AreaId }

export type QuestionKind = 'letterPicture' | 'firstLetter' | 'paint' | 'findLetter' | 'small' | 'capital' | 'fingers' | 'countThings' | 'whichGroup'
const LETTER_KINDS: Record<Lang, readonly QuestionKind[]> = {
  ar: ['letterPicture', 'firstLetter', 'paint', 'findLetter'],
  en: ['letterPicture', 'firstLetter', 'paint', 'findLetter', 'small', 'capital'],
}
const NUMBER_KINDS: readonly QuestionKind[] = ['fingers', 'countThings', 'whichGroup']

/** The letter as the school sheets print it (أ, not a bare ا). */
export const letterGlyph = (l: Letter) => (l.id === 'alif' ? 'أ' : l.glyph)

/**
 * Letter id → picture words that really start with it, the school's words first (they lead the
 * Discover lesson: see applySchoolWords), then the lesson's and the lexicon's other words.
 */
export function revisionWords(activities: readonly Activity[], lang: Lang, lexicon: ReadonlyMap<string, LexEntry>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const pools = letterLessonWords(activities, lang, lexicon)
  for (const l of lettersFor(lang)) {
    const first = firstLetterOf(l.glyph, lang)
    const words = (pools.get(l.id) ?? []).filter((id) => {
      const e = lexicon.get(id)
      return sillyWordOk(e) && firstLetterOf(e[lang], lang) === first
    })
    if (words.length) out.set(l.id, words)
  }
  return out
}

export interface RevisionInput {
  lang: Lang
  d: Dict
  lexicon: ReadonlyMap<string, LexEntry>
  /** Learned letters and numbers: the only things a question may be about. */
  letters: readonly Letter[]
  numbers: readonly number[]
  /** From revisionWords(): every letter's words (also the unlearned ones, for wrong options). */
  words: ReadonlyMap<string, readonly string[]>
  /** Things to count (lexicon ids). */
  objects: readonly string[]
  rng: Rng
}

const glyph = (text: string): Visual => ({ kind: 'glyph', text })
const lex = (id: string): Visual => ({ kind: 'lex', id })
const numeral = (value: number): Visual => ({ kind: 'numeral', value })

/** Others of the same kind: learned ones first (shuffled), then the rest (shuffled). */
function othersFirst<T>(all: readonly T[], learned: readonly T[], not: T, rng: Rng): T[] {
  const rest = all.filter((x) => x !== not)
  return [...shuffle(rest.filter((x) => learned.includes(x)), rng), ...shuffle(rest.filter((x) => !learned.includes(x)), rng)]
}

type Made = RevisionTask extends infer T ? (T extends unknown ? Omit<T, 'areaId'> : never) : never

function letterTask(kind: QuestionKind, l: Letter, x: RevisionInput): Made | undefined {
  const { lang, d, rng } = x
  const say = d.school.say
  const others = othersFirst(lettersFor(lang), x.letters, l, rng)
  const mine = x.words.get(l.id) ?? []
  // The school's word leads (two times in three); the other words keep it fresh.
  const word = mine.length ? (rng() < 0.67 ? mine[0] : shuffle(mine, rng)[0]) : undefined
  const otherWords = (n: number) => {
    const out: string[] = []
    for (const o of others) {
      const w = shuffle(x.words.get(o.id) ?? [], rng)[0]
      if (w && !out.some((seen) => x.lexicon.get(seen)?.image === x.lexicon.get(w)?.image)) out.push(w)
      if (out.length >= n) break
    }
    return out
  }
  const base = { difficulty: 1, say: { [lang]: '' } }
  const line = (text: string) => ({ [lang]: text })
  switch (kind) {
    case 'letterPicture':
    case 'paint': {
      const wrong = otherWords(kind === 'paint' ? 1 : 2)
      if (!word || !wrong.length) return undefined
      const show = glyph(lang === 'en' ? `${l.glyph}${l.glyph.toLowerCase()}` : letterGlyph(l))
      return {
        template: 'choice',
        kind,
        item: { ...base, id: `${kind === 'paint' ? 'paint' : 'picture'}.${l.id}`, skill: `${lang}.sound.${l.id}`, say: line(fmt(kind === 'paint' ? say.paint : say.letterPicture, { letter: l.name })), show, answer: lex(word), choices: [lex(word), ...wrong.map(lex)], ...(kind === 'paint' ? { paint: true } : {}) },
      }
    }
    case 'firstLetter': {
      const entry = word ? x.lexicon.get(word) : undefined
      if (!word || !entry || others.length < 1) return undefined
      return {
        template: 'choice',
        kind,
        item: { ...base, id: `first.${l.id}`, skill: `${lang}.sound.${l.id}`, say: line(fmt(say.firstLetter, { word: entry[lang] })), show: lex(word), answer: glyph(letterGlyph(l)), choices: [glyph(letterGlyph(l)), ...others.slice(0, 2).map((o) => glyph(letterGlyph(o)))] },
      }
    }
    case 'findLetter': {
      if (others.length < 2) return undefined
      const hits = 3 + Math.floor(rng() * 2)
      const fillers = others.slice(0, 5)
      const things = [...Array.from({ length: hits }, () => ({ v: glyph(letterGlyph(l)), yes: true })), ...Array.from({ length: 12 - hits }, (_, i) => ({ v: glyph(letterGlyph(fillers[i % fillers.length] as Letter)), yes: false }))]
      return { template: 'findall', kind, item: { ...base, id: `find.${l.id}`, skill: `${lang}.letter.${l.id}`, say: line(fmt(say.findLetter, { letter: l.name })), show: glyph(letterGlyph(l)), things: shuffle(things, rng) } }
    }
    case 'small':
    case 'capital': {
      if (lang !== 'en' || others.length < 1) return undefined
      const face = (o: Letter) => glyph(kind === 'small' ? o.glyph.toLowerCase() : o.glyph)
      return {
        template: 'choice',
        kind,
        item: { ...base, id: `${kind}.${l.id}`, skill: `${lang}.letter.${l.id}`, say: line(fmt(kind === 'small' ? say.small : say.capital, { letter: l.name })), show: glyph(kind === 'small' ? l.glyph : l.glyph.toLowerCase()), answer: face(l), choices: [face(l), ...others.slice(0, 2).map(face)] },
      }
    }
    default:
      return undefined
  }
}

function numberTask(kind: QuestionKind, n: number, x: RevisionInput): Made | undefined {
  const { lang, d, rng } = x
  const say = d.school.say
  const others = othersFirst([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], x.numbers, n, rng).slice(0, 2)
  const object = shuffle(x.objects, rng)[0]
  const base = { difficulty: 1, skill: `num.count.${n}` }
  const line = (text: string) => ({ [lang]: text })
  switch (kind) {
    case 'fingers': {
      const hand = HAND_HEXES[n - 1]
      if (!hand) return undefined
      return { template: 'choice', kind, item: { ...base, id: `fingers.${n}`, say: line(say.fingers), show: { kind: 'img', hex: hand }, answer: numeral(n), choices: [numeral(n), ...others.map(numeral)] } }
    }
    case 'countThings':
      if (!object) return undefined
      return { template: 'choice', kind, item: { ...base, id: `count.${n}`, say: line(say.countThings), show: { kind: 'group', id: object, count: n }, answer: numeral(n), choices: [numeral(n), ...others.map(numeral)] } }
    case 'whichGroup': {
      if (!object) return undefined
      const group = (count: number): Visual => ({ kind: 'group', id: object, count })
      return { template: 'choice', kind, item: { ...base, id: `group.${n}`, say: line(fmt(say.whichGroup, { number: numberName(n, d) })), show: numeral(n), answer: group(n), choices: [group(n), ...others.map(group)] } }
    }
    default:
      return undefined
  }
}

/**
 * Up to `count` questions. Learned letters and numbers take turns (shuffled), each getting a
 * question format it has not had yet, so a child with one learned letter still gets a short,
 * varied session and one with many meets as many of them as fit. Nothing learned → no questions.
 */
export function buildRevision(x: RevisionInput, count: number): RevisionTask[] {
  type Target = { letter: Letter; kinds: QuestionKind[] } | { n: number; kinds: QuestionKind[] }
  const targets: Target[] = shuffle(
    [...x.letters.map((letter) => ({ letter, kinds: shuffle(LETTER_KINDS[x.lang], x.rng) })), ...x.numbers.map((n) => ({ n, kinds: shuffle(NUMBER_KINDS, x.rng) }))],
    x.rng,
  )
  const out: RevisionTask[] = []
  let progressed = true
  while (out.length < count && progressed) {
    progressed = false
    for (const t of targets) {
      if (out.length >= count) break
      let task: RevisionTask | undefined
      while (!task && t.kinds.length) {
        const kind = t.kinds.shift() as QuestionKind
        const made = 'letter' in t ? letterTask(kind, t.letter, x) : numberTask(kind, t.n, x)
        task = made && { ...made, areaId: 'letter' in t ? 'letters' : 'numbers' }
      }
      if (task) {
        out.push(task)
        progressed = true
      }
    }
  }
  return out
}

/** Every line My revision can say in one language (fed into collectNarration). */
export function revisionLines(lang: Lang, d: Dict, lexicon: ReadonlyMap<string, LexEntry>, activities: readonly Activity[]): string[] {
  const s = d.school
  const out: string[] = [s.hello, s.empty, s.hadithSaid, s.say.fingers, s.say.countThings]
  const words = revisionWords(activities, lang, lexicon)
  for (const l of lettersFor(lang)) {
    out.push(fmt(s.say.letterPicture, { letter: l.name }), fmt(s.say.paint, { letter: l.name }), fmt(s.say.findLetter, { letter: l.name }))
    if (lang === 'en') out.push(fmt(s.say.small, { letter: l.name }), fmt(s.say.capital, { letter: l.name }))
    for (const w of words.get(l.id) ?? []) {
      const e = lexicon.get(w)
      if (e) out.push(fmt(s.say.firstLetter, { word: e[lang] }))
    }
  }
  for (let n = 1; n <= 10; n++) out.push(fmt(s.say.whichGroup, { number: numberName(n, d) }))
  return out
}
