import { describe, expect, it } from 'vitest'
import { content } from '../../content/loader'
import { EDGE, History, PAPER, fillRegion, partCode, readRegions, regionAt, regionMask } from './regions'

/** A 6×2 strip: paper, area 1 ×2, a smoothed edge pixel, area 2 ×2 — the same on both rows. */
function strip() {
  const data = new Uint8ClampedArray(6 * 2 * 4)
  const put = (p: number, rgb: readonly number[], a = 255) => data.set([...rgb, a], p * 4)
  const [a, b] = [partCode(1), partCode(2)]
  for (const row of [0, 6]) {
    put(row + 1, a)
    put(row + 2, a)
    put(row + 3, a.map((v, i) => Math.round((v + (b[i] ?? 0)) / 2)))
    put(row + 4, b)
    put(row + 5, b)
  }
  return { width: 6, height: 2, data }
}

describe('colouring areas', () => {
  it('gives every area its own colour code', () => {
    const codes = new Set(Array.from({ length: 40 }, (_, i) => partCode(i + 1).join(',')))
    expect(codes.size).toBe(40)
  })

  it('reads paper, areas and edges from the coded picture', () => {
    expect([...readRegions(strip(), 2).slice(0, 6)]).toEqual([PAPER, 1, 1, EDGE, 2, 2])
  })

  it('a touch on an outline counts for the nearest area, never for nothing', () => {
    const map = readRegions(strip(), 2)
    expect(regionAt(map, 6, 1, 0)).toBe(1)
    expect([1, 2]).toContain(regionAt(map, 6, 3, 0))
    expect(regionAt(map, 6, 0, 0)).toBe(PAPER)
    expect(regionAt(map, 6, 9, 0)).toBeUndefined()
  })

  it('fills one area and leaves the others, the edge and the paper alone', () => {
    const map = readRegions(strip(), 2)
    const layer = { width: 6, height: 2, data: new Uint8ClampedArray(6 * 2 * 4) }
    expect(fillRegion(layer, map, 1, [255, 0, 0, 255])).toBe(true)
    const alpha = Array.from({ length: 6 }, (_, p) => layer.data[p * 4 + 3])
    expect(alpha).toEqual([0, 255, 255, 0, 0, 0])
    // The same colour again changes nothing, so it is not worth an undo step.
    expect(fillRegion(layer, map, 1, [255, 0, 0, 255])).toBe(false)
  })

  it('the brush mask covers exactly its own area', () => {
    const mask = regionMask(readRegions(strip(), 2), 2)
    expect(Array.from({ length: 6 }, (_, p) => mask[p * 4 + 3])).toEqual([0, 0, 0, 0, 255, 255])
  })
})

describe('undo and redo', () => {
  it('steps back and forward, and a new step forgets what was undone', () => {
    const h = new History<string>()
    h.push('blank')
    h.push('red apple')
    expect(h.undo('red apple, green leaf')).toBe('red apple')
    expect(h.undo('red apple')).toBe('blank')
    expect(h.canUndo).toBe(false)
    expect(h.redo('blank')).toBe('red apple')
    h.push('red apple')
    expect(h.canRedo).toBe(false)
  })

  it('keeps only the latest steps', () => {
    const h = new History<number>(3)
    for (let i = 0; i < 10; i++) h.push(i)
    expect([h.undo(10), h.undo(9), h.undo(8), h.undo(7)]).toEqual([9, 8, 7, undefined])
  })
})

describe('colouring library content', () => {
  const { themes, library } = content.studio
  it('starts with at least 24 pictures, every one on a shelf', () => {
    expect(library.length).toBeGreaterThanOrEqual(24)
    for (const p of library) expect(themes.some((t) => t.id === p.theme)).toBe(true)
  })
  it('every shelf has pictures and shows one of its own on its button', () => {
    for (const t of themes) {
      expect(library.some((p) => p.theme === t.id)).toBe(true)
      expect(library.find((p) => p.id === t.picture)?.theme).toBe(t.id)
    }
  })
})
