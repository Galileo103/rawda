import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { AR_LETTERS, EN_LETTERS, firstLetterOf, lettersFor } from '../../content/games'
import { content } from '../../content/loader'
import { collectNarration } from '../../content/narration'
import { visualKey } from '../../content/parse'
import { REVISION_LENGTH, type RevisionInput, buildRevision, revisionLines, revisionWords } from '../../content/revision'
import type { FindAllItem, Hadith } from '../../content/schemas'
import { hadithMark, isLearned, lessonMarkKey, letterMark, numberMark, setMark } from '../../domain/learned'
import { seededRng } from '../../domain/rng'
import type { Lang } from '../../domain/types'
import { dict, dictionaries, rawDictionaries } from '../../i18n'
import { db } from '../../services/db'
import { hashPin } from '../../services/parentGate'
import { recordCompletion, recordItemResult, totalStars } from '../../services/repos/progress'
import { getSettings, updateSettings } from '../../services/repos/settings'
import { FindAllTemplate } from '../activities/templates/FindAllTemplate'
import { ChoiceTemplate } from '../activities/templates/ChoiceTemplate'
import { introducedSkills } from '../common'
import { HadithCard } from './HadithScreen'

const letter = (lang: Lang, id: string) => lettersFor(lang).find((l) => l.id === id)!
const input = (lang: Lang, letterIds: string[], numbers: number[], seed = 1): RevisionInput => ({
  lang,
  d: dictionaries[lang],
  lexicon: content.lexicon,
  letters: letterIds.map((id) => letter(lang, id)),
  numbers,
  words: revisionWords(content.activities, lang, content.lexicon),
  objects: ['apple', 'star'],
  rng: seededRng(seed),
})
/** The letter or number a question is about, from its skill ("ar.sound.ba" → "ba", "num.count.3" → "3"). */
const targetOf = (skill: string) => skill.split('.').pop()!

describe('the school\'s words', () => {
  it('lead their letter: first in the Discover lesson, and the answer of "which picture starts with…"', () => {
    for (const lang of ['ar', 'en'] as const) {
      const lesson = content.activities.find((a) => a.id === `${lang}-discover`)!
      const picture = content.activities.find((a) => a.id === `${lang}-letter-picture`)!
      const paint = content.activities.find((a) => a.id === `${lang}-colour-picture`)!
      expect(Object.keys(content.schoolWords[lang]).length).toBeGreaterThan(10)
      for (const [id, words] of Object.entries(content.schoolWords[lang])) {
        const item = lesson.items.find((i) => i.id === id) as { examples: string[] }
        expect(item.examples.slice(0, words.length), `${lang}/${id}`).toEqual(words)
        for (const act of [picture, paint]) {
          const q = act.items.find((i) => i.id === id) as { answer: { kind: string; id: string } } | undefined
          if (q) expect(words, `${act.id}/${id} asks for ${q.answer.id}`).toContain(q.answer.id)
        }
      }
    }
  })

  it('every school word has a picture and really starts with its letter', () => {
    for (const lang of ['ar', 'en'] as const)
      for (const [id, words] of Object.entries(content.schoolWords[lang]))
        for (const w of words) {
          const e = content.lexicon.get(w)!
          expect(e, w).toBeDefined()
          expect(firstLetterOf(e[lang], lang), `${w} (${e[lang]})`).toBe(firstLetterOf(letter(lang, id).glyph, lang))
        }
  })

  it('letters the school has not covered yet keep their own words', () => {
    const lesson = content.activities.find((a) => a.id === 'ar-discover')!
    const dad = lesson.items.find((i) => i.id === 'dad') as { examples: string[] }
    expect(content.schoolWords.ar.dad).toBeUndefined()
    expect(dad.examples.length).toBeGreaterThan(0)
  })

  it('revision shows the school word first for a letter, and keeps the others as variety', () => {
    const words = revisionWords(content.activities, 'ar', content.lexicon)
    expect(words.get('ba')?.slice(0, 2)).toEqual(['duck', 'watermelon'])
    expect(words.get('ba')!.length).toBeGreaterThan(2)
    const asked = new Map<string, number>()
    for (let seed = 1; seed <= 60; seed++)
      for (const t of buildRevision(input('ar', ['ba'], [], seed), 6)) if (t.kind === 'letterPicture' && t.template === 'choice') asked.set(visualKey(t.item.answer), (asked.get(visualKey(t.item.answer)) ?? 0) + 1)
    const total = [...asked.values()].reduce((a, b) => a + b, 0)
    expect((asked.get('lex:duck') ?? 0) / total).toBeGreaterThan(0.5)
    expect(asked.size).toBeGreaterThan(1)
  })
})

describe('learned marks', () => {
  const taken = new Map([['ar-discover', new Set(['ba', 'ta'])], ['num-discover', new Set(['one'])]])

  it('a lesson counts until the parent says otherwise; the parent\'s mark always wins', () => {
    expect(lessonMarkKey('ar-discover', 'ba')).toBe('ar:ba')
    expect(lessonMarkKey('en-discover', 'b')).toBe('en:b')
    expect(lessonMarkKey('num-discover', 'three')).toBe('num:3')
    expect(lessonMarkKey('colors-discover', 'red')).toBeUndefined()
    expect(isLearned(undefined, 'ar:ba', true)).toBe(true)
    expect(isLearned({ 'ar:ba': false }, 'ar:ba', true)).toBe(false)
    expect(isLearned({ 'ar:jim': true }, 'ar:jim', false)).toBe(true)
  })

  it('marking adds a letter without its lesson; unmarking removes one whose lesson was taken; marking again restores it', () => {
    expect(introducedSkills(taken).has('ar.letter.ba')).toBe(true)
    expect(introducedSkills(taken).has('ar.letter.jim')).toBe(false)
    let marks = setMark(undefined, letterMark('ar', 'jim'), true)
    expect(introducedSkills(taken, marks).has('ar.letter.jim')).toBe(true)
    marks = setMark(marks, letterMark('ar', 'ba'), false)
    const off = introducedSkills(taken, marks)
    expect(off.has('ar.letter.ba')).toBe(false)
    expect(off.has('ar.sound.ba')).toBe(false)
    expect(off.has('ar.letter.ta')).toBe(true)
    marks = setMark(marks, letterMark('ar', 'ba'), true)
    expect(introducedSkills(taken, marks).has('ar.letter.ba')).toBe(true)
  })

  it('Arabic and English letters, and numbers, are marked separately', () => {
    const marks = { [letterMark('en', 'b')]: true, [numberMark(4)]: true, [numberMark(1)]: false }
    const skills = introducedSkills(taken, marks)
    expect(skills.has('en.letter.b')).toBe(true)
    expect(skills.has('ar.letter.ba')).toBe(true)
    expect(skills.has('num.count.4')).toBe(true)
    expect(skills.has('num.count.1')).toBe(false)
  })

  it('unmarking and marking again never touches progress: attempts, mastery and stars stay', async () => {
    await db.delete()
    await db.open()
    await recordItemResult({ activityId: 'ar-find-letter', itemId: 'ba', skill: 'ar.letter.ba', areaId: 'letters', lang: 'ar', firstTry: true, misses: 0, hintsUsed: 0, durationMs: 900 })
    await recordCompletion({ activityId: 'ar-find-letter', areaId: 'letters', lang: 'ar', items: 3 }, [])
    const before = { attempts: await db.attempts.toArray(), mastery: await db.mastery.toArray(), stars: await totalStars() }
    expect(before.stars).toBeGreaterThan(0)
    await updateSettings({ learnedMarks: setMark(undefined, 'ar:ba', false) })
    expect((await getSettings()).learnedMarks).toEqual({ 'ar:ba': false })
    expect({ attempts: await db.attempts.toArray(), mastery: await db.mastery.toArray(), stars: await totalStars() }).toEqual(before)
    await updateSettings({ learnedMarks: setMark((await getSettings()).learnedMarks, 'ar:ba', true) })
    expect({ attempts: await db.attempts.toArray(), mastery: await db.mastery.toArray(), stars: await totalStars() }).toEqual(before)
  })
})

describe('My revision questions', () => {
  it('nothing learned → no questions', () => {
    expect(buildRevision(input('ar', [], []), REVISION_LENGTH.revision)).toEqual([])
    expect(buildRevision(input('en', [], []), REVISION_LENGTH.test)).toEqual([])
  })

  it('every question is about a learned letter or number, in both languages and both lengths', () => {
    for (const lang of ['ar', 'en'] as const) {
      const ids = lang === 'ar' ? ['alif', 'ba', 'jim', 'sad'] : ['a', 'b', 'h', 'm']
      for (const mode of ['revision', 'test'] as const)
        for (let seed = 1; seed <= 25; seed++) {
          const tasks = buildRevision(input(lang, ids, [1, 3, 5], seed), REVISION_LENGTH[mode])
          expect(tasks.length).toBe(REVISION_LENGTH[mode])
          for (const t of tasks) {
            const target = targetOf(t.item.skill)
            if (t.item.skill.startsWith('num.')) expect([1, 3, 5]).toContain(Number(target))
            else expect(ids, `${t.kind} ${t.item.skill}`).toContain(target)
            expect(t.areaId).toBe(t.item.skill.startsWith('num.') ? 'numbers' : 'letters')
          }
        }
    }
  })

  it('one learned letter still gives a short, varied session about that letter only', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const tasks = buildRevision(input('ar', ['ba'], [], seed), REVISION_LENGTH.test)
      expect(tasks.length).toBeGreaterThanOrEqual(3)
      expect(new Set(tasks.map((t) => t.kind)).size).toBe(tasks.length)
      for (const t of tasks) expect(targetOf(t.item.skill)).toBe('ba')
    }
  })

  it('two learned letters: the other learned letter is always among the wrong letters; the rest come from elsewhere', () => {
    for (let seed = 1; seed <= 30; seed++)
      for (const t of buildRevision(input('ar', ['ba', 'jim'], [], seed), REVISION_LENGTH.revision)) {
        if (t.kind !== 'firstLetter' || t.template !== 'choice') continue
        const other = targetOf(t.item.skill) === 'ba' ? 'ج' : 'ب'
        expect(t.item.choices!.map((c) => (c.kind === 'glyph' ? c.text : ''))).toContain(other)
        expect(t.item.choices!.length).toBe(3)
      }
  })

  it('with enough learned letters, no unlearned letter appears as a wrong letter', () => {
    const ids = ['alif', 'ba', 'ta', 'tha', 'jim', 'hha', 'kha']
    const glyphs = new Set(ids.map((id) => (id === 'alif' ? 'أ' : letter('ar', id).glyph)))
    for (let seed = 1; seed <= 30; seed++)
      for (const t of buildRevision(input('ar', ids, [], seed), REVISION_LENGTH.test)) {
        const shown = t.template === 'findall' ? t.item.things.map((x) => x.v) : t.kind === 'firstLetter' ? t.item.choices! : []
        for (const v of shown) if (v.kind === 'glyph') expect(glyphs.has(v.text), `${t.kind}: ${v.text}`).toBe(true)
      }
  })

  it('numbers: finger counting only up to five, and wrong numbers come from learned ones first', () => {
    for (let seed = 1; seed <= 30; seed++)
      for (const t of buildRevision(input('ar', [], [2, 4, 7, 9], seed), REVISION_LENGTH.test)) {
        if (t.kind === 'fingers') expect(Number(targetOf(t.item.skill))).toBeLessThanOrEqual(5)
        if (t.template === 'choice' && t.kind !== 'whichGroup') for (const c of t.item.choices!) if (c.kind === 'numeral') expect([2, 4, 7, 9]).toContain(c.value)
      }
  })

  it('every answer is among its options, and every line it can say is collected for the audio build', () => {
    const lines = new Set(collectNarration(content, rawDictionaries).map((l) => `${l.lang}|${l.text}`))
    for (const lang of ['ar', 'en'] as const) {
      for (const line of revisionLines(lang, dictionaries[lang], content.lexicon, content.activities)) expect(lines.has(`${lang}|${line.replace(/\s+/g, ' ').trim()}`), line).toBe(true)
      const all = (lang === 'ar' ? AR_LETTERS : EN_LETTERS).map((l) => l.id)
      for (const t of buildRevision(input(lang, all, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3), 60)) {
        expect(lines.has(`${lang}|${t.item.say[lang]}`), t.item.say[lang]).toBe(true)
        if (t.template === 'choice') expect(t.item.choices!.map(visualKey)).toContain(visualKey(t.item.answer))
      }
    }
  })
})

describe('new question formats', () => {
  const item: FindAllItem = {
    id: 'find.ba',
    skill: 'ar.letter.ba',
    difficulty: 1,
    say: { ar: 'x' },
    things: [
      { v: { kind: 'glyph', text: 'ب' }, yes: true },
      { v: { kind: 'glyph', text: 'ت' }, yes: false },
      { v: { kind: 'glyph', text: 'ب' }, yes: true },
      { v: { kind: 'glyph', text: 'ث' }, yes: false },
    ],
  }

  it('circle every one: solved only when all are found; a wrong tap is a gentle try-again', async () => {
    const onCorrect = vi.fn()
    const onWrong = vi.fn()
    render(<FindAllTemplate item={item} lang="ar" hintLevel={0} locked={false} onCorrect={onCorrect} onWrong={onWrong} rng={seededRng(1)} />)
    await userEvent.click(screen.getAllByTestId('find-no')[0]!)
    expect(onWrong).toHaveBeenCalledTimes(1)
    const yes = screen.getAllByTestId('find-yes')
    await userEvent.click(yes[0]!)
    expect(onCorrect).not.toHaveBeenCalled()
    await userEvent.click(yes[0]!) // tapping a found one again changes nothing
    await userEvent.click(yes[1]!)
    expect(onCorrect).toHaveBeenCalledTimes(1)
    expect(yes.every((b) => b.getAttribute('aria-pressed') === 'true')).toBe(true)
  })

  it('colour the correct picture: pictures wait uncoloured and the right one is painted', async () => {
    const onCorrect = vi.fn()
    render(
      <ChoiceTemplate
        item={{ id: 'paint.ba', skill: 'ar.sound.ba', difficulty: 1, say: { ar: 'x' }, answer: { kind: 'lex', id: 'duck' }, choices: [{ kind: 'lex', id: 'duck' }, { kind: 'lex', id: 'fish' }], paint: true }}
        pool={[]}
        lang="ar"
        hintLevel={0}
        locked={false}
        onCorrect={onCorrect}
        onWrong={vi.fn()}
        rng={seededRng(1)}
      />,
    )
    const answer = screen.getByTestId('choice-answer')
    expect(answer.className).toMatch(/unpainted/)
    await userEvent.click(answer)
    expect(onCorrect).toHaveBeenCalled()
    expect(answer.className).toMatch(/painted/)
    expect(answer.className).not.toMatch(/unpainted/)
  })

  it('the new activities are in the app: finger counting, find the colour, clothes and colours, circle the letter, colour the picture', () => {
    const ids = content.activities.map((a) => a.id)
    for (const id of ['finger-counting', 'find-colors', 'clothes-colors', 'ar-circle-letter', 'en-circle-letter', 'ar-colour-picture', 'en-colour-picture']) expect(ids, id).toContain(id)
    const shapes = content.activities.find((a) => a.id === 'shapes-around-us')!
    for (const id of ['circle-clock', 'square-window', 'triangle-watermelon', 'rectangle-door']) expect(shapes.items.map((i) => i.id)).toContain(id)
    expect(content.errors).toEqual([])
  })
})

describe('hadiths', () => {
  const hadiths = content.hadiths!

  it('six hadiths, each with its value, word for word as the school sheet has them', () => {
    expect(hadiths.items.length).toBe(6)
    const dir = join(process.cwd(), 'data_to_learn')
    const file = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.txt')) : undefined
    // The school sheet is the family's own file and may not be on every machine.
    if (!file) return
    const sheet = readFileSync(join(dir, file), 'utf8')
    for (const h of hadiths.items) {
      expect(sheet.includes(h.text), h.text).toBe(true)
      expect(sheet.includes(`قيمه ${h.value.ar}`), h.value.ar).toBe(true)
    }
    expect(sheet.includes(hadiths.intro)).toBe(true)
    // The same six, in the sheet's order, with nothing between the quote marks left out.
    const quoted = [...sheet.matchAll(/"\s*([^"]+?)\s*"/g)].map((m) => m[1])
    expect(hadiths.items.map((h) => h.text)).toEqual(quoted)
  })

  it('has no generated voice: a hadith is never sent to the narration build', () => {
    const spoken = collectNarration(content, rawDictionaries).map((l) => l.text)
    for (const h of hadiths.items) expect(spoken.some((line) => line.includes(h.text.replace(/\.$/, '')))).toBe(false)
  })

  const player = () => ({ current: null, waiting: null, error: false, repeat: false, setRepeat: vi.fn(), play: vi.fn(), stop: vi.fn() })

  it('without a recording there are no play buttons; the text and the school\'s line are shown', () => {
    const h = hadiths.items[0]!
    expect(hadiths.items.every((x) => !x.audio)).toBe(true)
    render(<HadithCard hadith={h} intro={hadiths.intro} learned={false} t={dict('ar')} ui="ar" plain={player()} echo={player()} />)
    const card = screen.getByTestId(`hadith-${h.id}`)
    expect(within(card).getByTestId('hadith-text').textContent).toBe(h.text)
    expect(within(card).getByText(hadiths.intro)).toBeInTheDocument()
    expect(within(card).queryAllByRole('button')).toEqual([])
  })

  it('with a recording: listen, repeat, and listen-then-say', async () => {
    const h: Hadith = { ...hadiths.items[0]!, audio: 'hadith/cleanliness.mp3' }
    const plain = player()
    const echo = player()
    render(<HadithCard hadith={h} intro={hadiths.intro} learned t={dict('en')} ui="en" plain={plain} echo={echo} />)
    await userEvent.click(screen.getByRole('button', { name: 'Listen' }))
    expect(plain.play).toHaveBeenCalledWith([{ key: h.id, file: 'hadith/cleanliness.mp3' }])
    expect(plain.setRepeat).toHaveBeenLastCalledWith(false)
    await userEvent.click(screen.getByRole('button', { name: 'Repeat' }))
    expect(plain.setRepeat).toHaveBeenLastCalledWith(true)
    await userEvent.click(screen.getByRole('button', { name: 'Listen, then say it' }))
    expect(echo.play).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Learned')).toBeInTheDocument()
  })
})

describe('in the app', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
    await updateSettings({ onboarded: true, pinSalt: 'salt', pinHash: await hashPin('1234', 'salt') })
  })

  it('nothing learned: My revision gently leads to Discover instead of asking anything', async () => {
    window.location.hash = '#/revision'
    render(<App />)
    expect(await screen.findByTestId('revision-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('revision-test')).toBeNull()
  })

  it('a letter marked by the parent opens revision; unmarking it closes it again', async () => {
    await updateSettings({ learnedMarks: { [letterMark('ar', 'ba')]: true } })
    window.location.hash = '#/revision'
    const view = render(<App />)
    expect(await screen.findByTestId('revision-revision')).toBeInTheDocument()
    expect(screen.getByTestId('revision-test')).toBeInTheDocument()
    view.unmount()
    await updateSettings({ learnedMarks: { [letterMark('ar', 'ba')]: false } })
    render(<App />)
    expect(await screen.findByTestId('revision-empty')).toBeInTheDocument()
  })

  it('a learned hadith is offered in My revision to say together; an unmarked one is not', async () => {
    const h = content.hadiths!.items[2]!
    await updateSettings({ learnedMarks: { [letterMark('ar', 'ba')]: true, [hadithMark(h.id)]: true } })
    window.location.hash = '#/revision'
    const view = render(<App />)
    expect(within(await screen.findByTestId('revision-hadith')).getByText(h.text)).toBeInTheDocument()
    view.unmount()
    await updateSettings({ learnedMarks: { [letterMark('ar', 'ba')]: true, [hadithMark(h.id)]: false } })
    render(<App />)
    await screen.findByTestId('revision-revision')
    expect(screen.queryByTestId('revision-hadith')).toBeNull()
  })

  it('the hadith screen shows all six cards', async () => {
    window.location.hash = '#/hadith'
    render(<App />)
    await waitFor(() => expect(screen.getAllByTestId('hadith-text').length).toBe(6))
    expect(screen.getAllByTestId('hadith-text').map((p) => p.textContent)).toEqual(content.hadiths!.items.map((h) => h.text))
  })
})
