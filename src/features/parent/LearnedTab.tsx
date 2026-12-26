import { useLiveQuery } from 'dexie-react-hooks'
import { useApp } from '../../app/AppState'
import { lettersFor } from '../../content/games'
import { content } from '../../content/loader'
import { isRevisionActivity, letterGlyph } from '../../content/revision'
import { type LearnedMarks, hadithMark, isLearned, letterMark, numberMark } from '../../domain/learned'
import type { Lang } from '../../domain/types'
import { fmt, numeral } from '../../i18n'
import { db } from '../../services/db'
import { takenLessonItems } from '../../services/repos/progress'
import { Panel } from '../../design/ui'
import s from './parent.module.css'

const NUMBER_ITEMS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const LESSONS = ['ar-discover', 'en-discover', 'num-discover']
/** How many of the latest revision / test answers the dots show. */
const DOTS = 5

interface Cell {
  key: string
  face: string
  lang?: Lang
  /** Finished its Discover lesson (what counts when the parent has not said otherwise). */
  byLesson: boolean
  /** Skills whose revision and test answers this item's dots show. */
  skills: string[]
  wide?: boolean
}

/**
 * "Learned": the parent's say on what revision, tests, the Remember Box and the games ask about.
 * Tap an item to mark it learned or to unmark it. Marks are kept apart from progress, so
 * unmarking removes nothing and marking again brings everything back.
 */
export function LearnedTab() {
  const { settings, t, update } = useApp()
  // Both alphabets when the child learns both, whichever one is on screen right now.
  const learns = (lang: Lang) => settings.learningMode === 'both' || settings.learningMode === lang
  const L = t.school.parent
  const ui = settings.uiLang
  const marks: LearnedMarks = settings.learnedMarks ?? {}
  const taken = useLiveQuery(() => takenLessonItems(LESSONS), [], new Map<string, Set<string>>())
  // Latest revision and test answers per skill, newest first.
  const results = useLiveQuery(
    async () => {
      const out = new Map<string, boolean[]>()
      const rows = await db.attempts.where('activityId').anyOf(['revision', 'test']).toArray()
      for (const r of rows.sort((a, b) => b.ts - a.ts)) {
        if (!isRevisionActivity(r.activityId)) continue
        const list = out.get(r.skill) ?? []
        if (list.length < DOTS) out.set(r.skill, [...list, r.firstTry])
      }
      return out
    },
    [],
    new Map<string, boolean[]>(),
  )

  const set = (cells: readonly Cell[], learned: boolean) => void update({ learnedMarks: { ...marks, ...Object.fromEntries(cells.map((c) => [c.key, learned])) } })

  const letterCells = (lang: Lang): Cell[] =>
    lettersFor(lang).map((l) => ({
      key: letterMark(lang, l.id),
      face: lang === 'en' ? `${l.glyph}${l.glyph.toLowerCase()}` : letterGlyph(l),
      lang,
      byLesson: !!taken.get(`${lang}-discover`)?.has(l.id),
      skills: [`${lang}.letter.${l.id}`, `${lang}.sound.${l.id}`],
    }))
  const numberCells: Cell[] = NUMBER_ITEMS.map((id, i) => ({ key: numberMark(i + 1), face: numeral(i + 1, ui), byLesson: !!taken.get('num-discover')?.has(id), skills: [`num.count.${i + 1}`] }))
  const hadithCells: Cell[] = (content.hadiths?.items ?? []).map((h) => ({ key: hadithMark(h.id), face: h.text, lang: 'ar', byLesson: false, skills: [], wide: true }))

  const section = (id: string, title: string, cells: Cell[]) => {
    if (!cells.length) return null
    const on = (c: Cell) => isLearned(marks, c.key, c.byLesson)
    const count = cells.filter(on).length
    return (
      <Panel key={id} className={s.learnedPanel}>
        <div className={s.learnedHead}>
          <h2>{title}</h2>
          <span className={s.learnedCount} data-testid={`learned-count-${id}`}>
            {fmt(L.count, { n: numeral(count, ui), total: numeral(cells.length, ui) })}
          </span>
          <button type="button" className={s.linkBtn} onClick={() => set(cells, true)}>
            {L.markAll}
          </button>
          <button type="button" className={s.linkBtn} onClick={() => set(cells, false)}>
            {L.unmarkAll}
          </button>
        </div>
        <div className={cells[0]?.wide ? s.learnedList : s.learnedGrid} dir={cells[0]?.lang === 'en' ? 'ltr' : undefined}>
          {cells.map((c) => {
            const learned = on(c)
            const dots = c.skills.flatMap((k) => results.get(k) ?? []).slice(0, DOTS)
            const right = dots.filter(Boolean).length
            return (
              <button
                key={c.key}
                type="button"
                className={[s.learnedCell, c.wide ? s.learnedWide : '', learned ? s.learnedOn : ''].join(' ')}
                aria-pressed={learned}
                aria-label={`${c.face}: ${learned ? L.learned : L.notLearned}`}
                title={dots.length ? fmt(L.result, { right: numeral(right, ui), total: numeral(dots.length, ui) }) : undefined}
                onClick={() => set([c], !learned)}
                data-testid={`learned-${c.key}`}
              >
                <span className={s.learnedFace} lang={c.lang} dir={c.lang === 'ar' ? 'rtl' : undefined}>
                  {c.face}
                </span>
                {dots.length > 0 && (
                  <span className={s.learnedDots} aria-hidden="true">
                    {dots.map((ok, i) => (
                      <i key={i} className={ok ? s.dotOk : s.dotTry} />
                    ))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </Panel>
    )
  }

  return (
    <div className={s.stack}>
      <p className={s.note}>{L.intro}</p>
      {learns('ar') && section('ar', L.arLetters, letterCells('ar'))}
      {learns('en') && section('en', L.enLetters, letterCells('en'))}
      {section('num', L.numbers, numberCells)}
      {section('hadith', L.hadiths, hadithCells)}
      <p className={s.note}>{L.legend}</p>
    </div>
  )
}
