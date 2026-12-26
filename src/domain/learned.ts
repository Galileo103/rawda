import type { Lang } from './types'

/**
 * What counts as "learned". A letter or number is learned once the child finishes its Discover
 * lesson, and the parent has the last word: they can mark anything as learned, or unmark it
 * (parent area → "Learned"). Revision, tests, the Remember Box and the games only ask about
 * learned things. Marks live in the settings, apart from progress: unmarking removes nothing
 * (stars, mastery and history stay), so marking again brings everything back.
 */
export type LearnedMarks = Readonly<Record<string, boolean>>

/** Arabic and English letters are separate: "ar:ba", "en:b". Numbers: "num:3". Hadiths: "hadith:<id>". */
export const letterMark = (lang: Lang, letterId: string) => `${lang}:${letterId}`
export const numberMark = (n: number) => `num:${n}`
export const hadithMark = (id: string) => `hadith:${id}`

const NUMBER_IDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

/** The mark key for a Discover lesson item, or undefined for lessons the parent does not mark (colours, shapes…). */
export function lessonMarkKey(activityId: string, itemId: string): string | undefined {
  if (activityId === 'ar-discover') return letterMark('ar', itemId)
  if (activityId === 'en-discover') return letterMark('en', itemId)
  if (activityId === 'num-discover') {
    const n = NUMBER_IDS.indexOf(itemId) + 1
    return n > 0 ? numberMark(n) : undefined
  }
  return undefined
}

/** The parent's mark wins; without one, `byLesson` (did the child take the lesson?) decides. */
export function isLearned(marks: LearnedMarks | undefined, key: string | undefined, byLesson: boolean): boolean {
  const mark = key === undefined ? undefined : marks?.[key]
  return mark ?? byLesson
}

/** Marks after the parent taps one item: `learned` is what they want it to be now. */
export function setMark(marks: LearnedMarks | undefined, key: string, learned: boolean): Record<string, boolean> {
  return { ...marks, [key]: learned }
}
