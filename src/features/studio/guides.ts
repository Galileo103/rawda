import { assetUrl } from '../../content/assets'

export const guideUrl = (guideId: string) => assetUrl(`coloring/guides/${guideId}.svg`)

const NOW = '#ff8a1f'
const LATER = '#cfc8ba'

/**
 * The guide to lay over her paper at one step: the lines to draw now stand out, the later ones are
 * faint dots, and what she has already drawn is left to her own lines. Nothing once every step is done.
 */
export function guideAt(svgText: string, step: number): string | undefined {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const groups = [...doc.querySelectorAll('#steps > g')]
  if (step >= groups.length) return undefined
  groups.forEach((g, i) => {
    if (i < step) return g.remove()
    const now = i === step
    g.setAttribute('stroke', now ? NOW : LATER)
    if (!now) {
      g.setAttribute('stroke-dasharray', '1 5.5')
      g.setAttribute('stroke-width', '2.6')
    }
    for (const dot of g.querySelectorAll('[data-dot]')) dot.setAttribute('fill', now ? NOW : 'none')
  })
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`
}
