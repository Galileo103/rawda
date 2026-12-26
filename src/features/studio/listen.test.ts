import { describe, expect, it } from 'vitest'
import { content } from '../../content/loader'
import { ASK_COLORS, isAskColor, listenPool, mainRegion, pickAsk, regionShare } from './listen'

const { library } = content.studio
const first = () => 0

describe('listen and colour', () => {
  it('before she has learned anything it asks for the simplest pictures', () => {
    const pool = listenPool(library, undefined)
    expect(pool.length).toBeGreaterThan(10)
    expect(pool.every((p) => p.level === 1)).toBe(true)
  })

  it('asks only for numbers and words she has learned, once there are a few', () => {
    const pool = listenPool(library, { numbers: [1, 2], words: ['duck'], colors: [] })
    expect(pool.map((p) => p.id).sort()).toEqual(['duck', 'num-1', 'num-2', 'num-ar-1', 'num-ar-2'])
  })

  it('never asks for the picture she has just coloured', () => {
    const learned = { numbers: [1, 2], words: ['duck'], colors: [] }
    for (let i = 0; i < 20; i++) expect(pickAsk(library, learned, 'duck')?.picture.id).not.toBe('duck')
  })

  it('asks for colours she has learned, and any asking colour until she knows two', () => {
    expect(pickAsk(library, { numbers: [], words: [], colors: ['green', 'pink'] }, undefined, first)?.color).toBe('green')
    expect(pickAsk(library, { numbers: [], words: [], colors: ['green'] }, undefined, first)?.color).toBe(ASK_COLORS[0])
  })

  it('never asks for white or black, and ignores a made-up colour in the address', () => {
    expect(isAskColor('white')).toBe(false)
    expect(isAskColor('black')).toBe(false)
    expect(isAskColor('sparkly')).toBe(false)
    expect(isAskColor('red')).toBe(true)
  })

  it('finds the biggest area and how much of it carries a colour', () => {
    const map = Uint8Array.from([0, 1, 2, 2, 2, 255])
    expect(mainRegion(map)).toBe(2)
    const data = new Uint8ClampedArray(6 * 4)
    data.set([255, 0, 0, 255], 2 * 4)
    data.set([255, 0, 0, 255], 3 * 4)
    data.set([0, 0, 255, 255], 4 * 4)
    expect(regionShare({ data }, map, 2, [255, 0, 0, 255])).toBeCloseTo(2 / 3)
    expect(regionShare({ data }, map, 1, [255, 0, 0, 255])).toBe(0)
  })

  it('the library reaches 60 pictures, with numbers 1–10 in both numeral forms and three levels', () => {
    expect(library.length).toBeGreaterThanOrEqual(60)
    for (const theme of ['numbers', 'numbers-ar']) expect(library.filter((p) => p.theme === theme).map((p) => p.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(new Set(library.map((p) => p.level))).toEqual(new Set([1, 2, 3]))
    for (const p of library) if (p.lex) expect(content.lexicon.has(p.lex)).toBe(true)
  })
})
