import { describe, expect, it } from 'vitest'
import { guideAt } from './guides'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" fill="none" stroke="#000"><g id="steps">' +
  '<g><circle cx="36" cy="36" r="13"/></g><g><path d="M1 1H9"/></g><g><circle r="2" fill="#000" data-dot="1"/></g></g></svg>'
const read = (url: string | undefined) => new DOMParser().parseFromString(decodeURIComponent((url ?? '').split(',')[1] ?? ''), 'image/svg+xml')

describe('guideAt', () => {
  it('shows the step to draw now, and the later steps as faint dots', () => {
    const steps = [...read(guideAt(SVG, 0)).querySelectorAll('#steps > g')]
    expect(steps).toHaveLength(3)
    expect(steps[0]?.getAttribute('stroke')).toBe('#ff8a1f')
    expect(steps[0]?.hasAttribute('stroke-dasharray')).toBe(false)
    expect(steps[1]?.getAttribute('stroke-dasharray')).toBe('1 5.5')
    expect(steps[2]?.querySelector('[data-dot]')?.getAttribute('fill')).toBe('none')
  })

  it('leaves the steps she has drawn to her own lines', () => {
    const steps = [...read(guideAt(SVG, 2)).querySelectorAll('#steps > g')]
    expect(steps).toHaveLength(1)
    expect(steps[0]?.querySelector('[data-dot]')?.getAttribute('fill')).toBe('#ff8a1f')
  })

  it('has no guide once every step is done', () => {
    expect(guideAt(SVG, 3)).toBeUndefined()
  })
})
