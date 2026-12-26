import type { ColorKey, StudioContent } from '../../content/schemas'

/** Colours Hala asks for: white would not show on the paper, and black hides the outlines. */
export const ASK_COLORS = ['red', 'blue', 'yellow', 'green', 'orange', 'purple', 'pink', 'brown'] as const satisfies readonly ColorKey[]
export type AskColor = (typeof ASK_COLORS)[number]
export const isAskColor = (v: string | null): v is AskColor => (ASK_COLORS as readonly string[]).includes(v ?? '')

/** How much of the asked area must carry the asked colour before Hala cheers (a brush leaves gaps). */
export const ASK_DONE = 0.6

export interface Learned {
  words: readonly string[]
  numbers: readonly number[]
  colors: readonly ColorKey[]
}

type Picture = StudioContent['library'][number]

/**
 * Pictures "listen and colour" may ask for: the numbers and picture words she has learned, so
 * the game revises what she knows. Until she has learned any, the simplest pictures.
 */
export function listenPool(library: readonly Picture[], learned: Learned | undefined): Picture[] {
  const known = library.filter((p) => (p.number !== undefined && learned?.numbers.includes(p.number)) || (p.lex !== undefined && learned?.words.includes(p.lex)))
  return known.length >= 3 ? known : library.filter((p) => p.level === 1)
}

/** The next request: a picture (not the one just coloured) and a colour she has learned, if she has learned enough. */
export function pickAsk(library: readonly Picture[], learned: Learned | undefined, except: string | undefined, rng: () => number = Math.random): { picture: Picture; color: AskColor } | undefined {
  const pool = listenPool(library, learned).filter((p) => p.id !== except)
  const picture = pool[Math.floor(rng() * pool.length)]
  if (!picture) return undefined
  const known = ASK_COLORS.filter((c) => learned?.colors.includes(c))
  const colors = known.length >= 2 ? known : ASK_COLORS
  return { picture, color: colors[Math.floor(rng() * colors.length)] as AskColor }
}

/** The share (0–1) of one area that carries a colour, on the colour layer. */
export function regionShare(layer: { data: Uint8ClampedArray }, map: Uint8Array, region: number, color: readonly [number, number, number, number]): number {
  let all = 0
  let hit = 0
  const d = layer.data
  for (let p = 0, i = 0; p < map.length; p++, i += 4) {
    if (map[p] !== region) continue
    all++
    if (d[i] === color[0] && d[i + 1] === color[1] && d[i + 2] === color[2] && d[i + 3] === color[3]) hit++
  }
  return all ? hit / all : 0
}

/** The biggest area of a picture (1-based), which is what "colour the apple red" means. */
export function mainRegion(map: Uint8Array): number {
  const sizes = new Map<number, number>()
  for (const v of map) if (v !== 0 && v !== 255) sizes.set(v, (sizes.get(v) ?? 0) + 1)
  let best = 1
  for (const [region, n] of sizes) if (n > (sizes.get(best) ?? 0)) best = region
  return best
}
