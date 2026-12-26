import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { type Page, expect, test } from '@playwright/test'
import hadiths from '../content/hadiths.json' with { type: 'json' }

/** First-run setup as a parent would do it (Arabic UI, both languages, a girl, PIN 1357). */
async function onboard(page: Page) {
  await page.goto('./')
  await page.getByRole('button', { name: 'هَيَّا', exact: true }).click()
  await page.getByRole('button', { name: /التالي/ }).click()
  await page.getByTestId('gender-f').click()
  await page.getByTestId('name-ar').fill('Mimi')
  await page.getByTestId('name-en').fill('Mimi')
  await page.getByRole('button', { name: /التالي/ }).click()
  const pins = page.getByLabel(/رمز/)
  await pins.nth(0).fill('1357')
  await pins.nth(1).fill('1357')
  await page.getByRole('button', { name: /إنهاء/ }).click()
  await expect(page.getByText(/(صباح|مساء) الخير يا Mimi!/)).toBeVisible()
}

/** Through the parent gate (press and hold, then the PIN) to the "Learned" tab. */
async function openLearned(page: Page) {
  await page.goto('./#/parent/learned')
  const hold = page.getByRole('button', { name: /اضغط باستمرار/ })
  if (await hold.isVisible().catch(() => false)) {
    await hold.hover()
    await page.mouse.down()
    await page.waitForTimeout(3300)
    await page.mouse.up()
    await page.getByLabel(/الرمز السري/).fill('1357')
    await page.getByRole('button', { name: /تأكيد/ }).click()
  }
  await expect(page.getByTestId('learned-count-ar')).toBeVisible()
}

/** Answer every question of a revision session, whatever its format, until the celebration. */
async function playRevision(page: Page) {
  await page.getByRole('button', { name: /ابدأ|Start/ }).click()
  const done = page.getByRole('heading', { name: /أحسنتم|Well done|وقت الراحة/ }).or(page.getByRole('dialog', { name: /وَقْتُ|Movement|Calm/ }))
  const kinds = new Set<string>()
  for (let i = 0; i < 14; i++) {
    const choice = page.getByTestId('choice-answer').first()
    const grid = page.getByTestId('findall')
    await expect(choice.or(grid).or(done)).toBeVisible({ timeout: 15_000 })
    if (await done.isVisible()) return kinds
    if (await grid.isVisible()) {
      kinds.add('findall')
      for (const cell of await page.getByTestId('find-yes').all()) await cell.click()
    } else {
      kinds.add('choice')
      await choice.click()
    }
    const badge = page.locator('[class*="checkBadge"]')
    await expect(badge.first()).toBeVisible()
    await expect(badge).toHaveCount(0, { timeout: 15_000 })
  }
  await expect(done).toBeVisible()
  return kinds
}

test('learned control: the parent marks letters, revision asks only about them, and unmarking takes them out again', async ({ page }) => {
  await onboard(page)
  // Nothing learned yet: no questions, Hala leads to Discover.
  await page.getByTestId('my-revision').click()
  await expect(page.getByTestId('revision-empty')).toBeVisible()

  // A child cannot get here: the tab is behind the gate.
  await openLearned(page)
  await expect(page.getByTestId('learned-count-ar')).toContainText('٠')
  for (const id of ['ba', 'ta', 'jim']) await page.getByTestId(`learned-ar:${id}`).click()
  await page.getByTestId('learned-num:3').click()
  await expect(page.getByTestId('learned-ar:ba')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('learned-count-ar')).toContainText('٣')
  // English letters are separate: marking Arabic ones changes nothing there.
  await expect(page.getByTestId('learned-count-en')).toContainText('٠')

  await page.goto('./#/revision')
  await expect(page.getByTestId('revision-revision')).toBeVisible()
  await page.getByTestId('revision-test').click()
  const kinds = await playRevision(page)
  expect(kinds.has('choice')).toBe(true)

  // Every answer was saved under a marked letter or number, and none under anything else.
  const skills = await page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('rawda')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const req = open.result.transaction('attempts').objectStore('attempts').getAll()
          req.onsuccess = () => {
            open.result.close()
            resolve((req.result as { activityId: string; skill: string }[]).filter((a) => a.activityId === 'test').map((a) => a.skill))
          }
        }
      }),
  )
  expect(skills.length).toBeGreaterThanOrEqual(8)
  for (const s of skills) expect(s).toMatch(/^(ar\.(letter|sound)\.(ba|ta|jim)|num\.count\.3)$/)

  // The parent sees how it went (dots under the letters), and stars were earned.
  await openLearned(page)
  await expect(page.locator('[data-testid^="learned-ar:"] i').first()).toBeVisible()

  // Unmark everything: revision closes, but the answers and stars are still there.
  for (const id of ['ba', 'ta', 'jim']) await page.getByTestId(`learned-ar:${id}`).click()
  await page.getByTestId('learned-num:3').click()
  await expect(page.getByTestId('learned-ar:ba')).toHaveAttribute('aria-pressed', 'false')
  await page.goto('./#/revision')
  await expect(page.getByTestId('revision-empty')).toBeVisible()
  await page.goto('./#/home')
  await expect(page.getByRole('button', { name: /النجوم: [1-9]/ })).toBeVisible()

  // Marking one again brings its results straight back.
  await openLearned(page)
  await page.getByTestId('learned-ar:ba').click()
  await expect(page.locator('[data-testid="learned-ar:ba"] i').first()).toBeVisible()
  await page.goto('./#/revision')
  await expect(page.getByTestId('revision-revision')).toBeVisible()
})

test('a lesson marks its letter by itself, and the parent can still unmark it', async ({ page }) => {
  await onboard(page)
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('rawda')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('attempts', 'readwrite')
          for (const itemId of ['alif', 'ba']) tx.objectStore('attempts').add({ activityId: 'ar-discover', itemId, skill: `ar.letter.${itemId}`, areaId: 'letters', lang: 'ar', firstTry: true, misses: 0, hintsUsed: 0, durationMs: 1000, ts: Date.now() })
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
  )
  await openLearned(page)
  await expect(page.getByTestId('learned-ar:alif')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('learned-ar:ba')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('learned-ar:alif').click()
  await page.getByTestId('learned-ar:ba').click()
  await expect(page.getByTestId('learned-count-ar')).toContainText('٠')
  await page.goto('./#/revision')
  await expect(page.getByTestId('revision-empty')).toBeVisible()
})

test('hadiths: six cards with the school\'s exact wording, no play buttons without a recording', async ({ page }) => {
  await onboard(page)
  await page.goto('./#/map/islamic')
  await page.getByTestId('hadith-card').click()
  const out = process.env.HADITH_SHOTS
  if (out) mkdirSync(out, { recursive: true })
  for (const [i, h] of hadiths.items.entries()) {
    const card = page.getByTestId(`hadith-${h.id}`)
    await expect(card.getByTestId('hadith-text')).toHaveText(h.text)
    await expect(card).toContainText(hadiths.intro)
    await expect(card).toContainText(h.value.ar)
    await expect(card.getByRole('button')).toHaveCount(0)
    await card.scrollIntoViewIfNeeded()
    if (out) await card.screenshot({ path: join(out, `hadith-${i + 1}-${h.id}.png`) })
  }
  await expect(page.locator('[data-testid^="hadith-"][data-testid$="-text"], [data-testid="hadith-text"]')).toHaveCount(6)
})

test('the new school formats play to the end: finger counting, find the colour, circle the letter, colour the picture', async ({ page }) => {
  await onboard(page)
  for (const id of ['finger-counting', 'find-colors', 'ar-circle-letter', 'ar-colour-picture']) {
    await page.goto(`./#/play/${id}`)
    await playRevision(page)
  }
})
