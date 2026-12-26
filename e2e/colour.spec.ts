import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { type Page, expect, test } from '@playwright/test'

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

const canvas = (page: Page) => page.getByTestId('colour-canvas')

/** The colour layer's pixel at a point given as a fraction of the picture (0–1). */
const pixel = (page: Page, fx: number, fy: number) =>
  canvas(page).evaluate(
    (c, [x, y]) => {
      const el = c as HTMLCanvasElement
      return [...(el.getContext('2d') as CanvasRenderingContext2D).getImageData(Math.round(x * el.width), Math.round(y * el.height), 1, 1).data]
    },
    [fx, fy] as const,
  )

const at = async (page: Page, fx: number, fy: number) => {
  const box = (await canvas(page).boundingBox())!
  return { x: box.x + box.width * fx, y: box.y + box.height * fy }
}

async function openPicture(page: Page, theme: string, picture: string) {
  await page.goto('./#/colour')
  await page.getByTestId(`theme-${theme}`).click()
  await page.getByTestId(`picture-${picture}`).click()
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true')
}

/** Saves a screenshot when COLOUR_SHOTS names a folder (for looking at the screens). */
async function shot(page: Page, name: string) {
  const dir = process.env.COLOUR_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: join(dir, `${name}.png`) })
}

for (const size of [
  { name: 'tablet', width: 1024, height: 768 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`colouring on a ${size.name}: fill, brush inside the lines, undo and redo, done`, async ({ page }) => {
    await page.setViewportSize(size)
    await onboard(page)
    await page.goto('./#/studio')
    await page.getByTestId('studio-colouring').click()
    await expect(page.getByTestId('theme-animals')).toBeVisible()
    // Four shelves; the first one's six pictures show, plus the blank page.
    await expect(page.locator('[data-testid^="theme-"]')).toHaveCount(4)
    await expect(page.locator('[data-testid^="picture-"]')).toHaveCount(7)
    await shot(page, `${size.name}-shelf`)

    await openPicture(page, 'fruit', 'orange')
    // The whole picture and every tool fit on the screen without scrolling.
    for (const id of ['colour-canvas', 'tool-fill', 'colour-white', 'colour-done']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 0.98 })

    // Tap the orange: the whole fruit fills, the paper around it stays clean.
    await page.getByTestId('colour-orange').click()
    const middle = await at(page, 0.5, 0.6)
    await page.mouse.click(middle.x, middle.y)
    expect(await pixel(page, 0.5, 0.6)).toEqual([255, 140, 26, 255])
    expect(await pixel(page, 0.35, 0.5)).toEqual([255, 140, 26, 255])
    expect((await pixel(page, 0.04, 0.04))[3]).toBe(0)

    // Undo takes the colour away, redo brings it back.
    await page.getByTestId('colour-undo').click()
    expect((await pixel(page, 0.5, 0.6))[3]).toBe(0)
    await page.getByTestId('colour-redo').click()
    expect(await pixel(page, 0.5, 0.6)).toEqual([255, 140, 26, 255])

    // The brush starts inside the fruit and runs off the picture: no colour lands on the paper.
    await page.getByTestId('tool-brush').click()
    await page.getByTestId('colour-blue').click()
    const from = await at(page, 0.5, 0.6)
    const to = await at(page, 0.02, 0.6)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 6 })
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await page.mouse.up()
    expect(await pixel(page, 0.4, 0.6)).toEqual([47, 125, 225, 255])
    expect((await pixel(page, 0.04, 0.6))[3]).toBe(0)
    await shot(page, `${size.name}-colouring`)

    // "Start again" asks first, and undo brings the picture back.
    await page.getByTestId('colour-clear').click()
    await page.getByTestId('clear-yes').click()
    expect((await pixel(page, 0.4, 0.6))[3]).toBe(0)
    await page.getByTestId('colour-undo').click()
    expect(await pixel(page, 0.4, 0.6)).toEqual([47, 125, 225, 255])

    // Done: it lands in her gallery, and opens again with her colours.
    await page.getByTestId('colour-done').click()
    await expect(page.getByTestId('colour-finished')).toBeVisible()
    await expect(page).toHaveURL(/#\/studio\/gallery$/)
    const saved = page.locator('main img').first()
    await expect(saved).toBeVisible()
    await shot(page, `${size.name}-gallery`)
    await saved.click()
    await expect(page).toHaveURL(/#\/colour\/orange\?open=/)
    await expect(canvas(page)).toHaveAttribute('data-ready', 'true')
    await expect.poll(() => pixel(page, 0.4, 0.6)).toEqual([47, 125, 225, 255])
  })
}

test('leaving a picture half-way keeps her work', async ({ page }) => {
  await onboard(page)
  await openPicture(page, 'vehicles', 'car')
  const body = await at(page, 0.3, 0.52)
  await page.mouse.click(body.x, body.y)
  await page.getByTestId('colour-back').click()
  await expect(page.getByTestId('theme-animals')).toBeVisible()
  await page.goto('./#/studio/gallery')
  await expect(page.locator('main img')).toHaveCount(1)
})

test('a grown-up can let the brush cross the lines', async ({ page }) => {
  await onboard(page)
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('rawda')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const store = open.result.transaction('settings', 'readwrite').objectStore('settings')
          const get = store.get('main')
          get.onsuccess = () => {
            store.put({ ...get.result, colourInsideLines: false }).onsuccess = () => resolve()
          }
        }
      }),
  )
  await page.reload()
  await openPicture(page, 'fruit', 'orange')
  await page.getByTestId('tool-brush').click()
  const from = await at(page, 0.5, 0.6)
  const to = await at(page, 0.03, 0.6)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
  expect((await pixel(page, 0.05, 0.6))[3]).toBe(255)
})

test('old drawings from the free studio still open there', async ({ page }) => {
  await onboard(page)
  await page.goto('./#/studio')
  const board = page.locator('canvas')
  const box = (await board.boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 250, box.y + 200, { steps: 5 })
  await page.mouse.up()
  await page.getByRole('button', { name: /حفظ/ }).click()
  await page.goto('./#/studio/gallery')
  await page.locator('main img').first().click()
  await expect(page).toHaveURL(/#\/studio\?open=/)
})
