import type { PixelBuffer, RGBA } from './canvasTools'

/** Colouring pictures are drawn in a 72-unit box; the canvas is that box scaled up. */
export const PICTURE_UNITS = 72
export const PICTURE_SIZE = 864

/** In a region map: the paper around the picture. */
export const PAPER = 0
/** In a region map: a pixel on the edge between two areas (always under an outline). */
export const EDGE = 255

/**
 * The colour area number `n` (1-based) is painted with when the region map is built. Each area
 * gets a colour no blend of two others is likely to produce, so smoothed edge pixels are never
 * mistaken for an area.
 */
export function partCode(n: number): [number, number, number] {
  return [(n * 37) % 256, (n * 101 + 50) % 256, (n * 197 + 90) % 256]
}

/**
 * Which area each pixel belongs to: the buffer holds the areas painted in their `partCode`
 * colours, bottom area first. Returns one number per pixel: 1…count, PAPER, or EDGE.
 */
export function readRegions(buf: PixelBuffer, count: number): Uint8Array {
  const codes = new Map<number, number>()
  for (let n = 1; n <= count; n++) {
    const [r, g, b] = partCode(n)
    codes.set((r << 16) | (g << 8) | b, n)
  }
  const d = buf.data
  const map = new Uint8Array(buf.width * buf.height)
  for (let p = 0, i = 0; p < map.length; p++, i += 4) {
    const a = d[i + 3] ?? 0
    if (a === 0) map[p] = PAPER
    else map[p] = (a === 255 && codes.get(((d[i] ?? 0) << 16) | ((d[i + 1] ?? 0) << 8) | (d[i + 2] ?? 0))) || EDGE
  }
  return map
}

/**
 * The area under a touch. A touch on an outline counts for the nearest area within `reach`
 * pixels, so a small finger never taps "nothing". Returns undefined outside the canvas.
 */
export function regionAt(map: Uint8Array, width: number, x: number, y: number, reach = 26): number | undefined {
  const height = map.length / width
  x = Math.floor(x)
  y = Math.floor(y)
  if (x < 0 || y < 0 || x >= width || y >= height) return undefined
  const here = map[y * width + x] ?? EDGE
  if (here !== EDGE) return here
  for (let r = 2; r <= reach; r += 2) {
    for (let k = 0; k < 16; k++) {
      const px = Math.round(x + r * Math.cos((k * Math.PI) / 8))
      const py = Math.round(y + r * Math.sin((k * Math.PI) / 8))
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      const v = map[py * width + px] ?? EDGE
      if (v !== EDGE && v !== PAPER) return v
    }
  }
  return PAPER
}

/** Paint every pixel of one area. Returns false when the area was already that colour. */
export function fillRegion(layer: PixelBuffer, map: Uint8Array, region: number, color: RGBA): boolean {
  const d = layer.data
  let changed = false
  for (let p = 0, i = 0; p < map.length; p++, i += 4) {
    if (map[p] !== region) continue
    if (d[i] !== color[0] || d[i + 1] !== color[1] || d[i + 2] !== color[2] || d[i + 3] !== color[3]) changed = true
    d[i] = color[0]
    d[i + 1] = color[1]
    d[i + 2] = color[2]
    d[i + 3] = color[3]
  }
  return changed
}

/** An image that is solid where the area is and clear elsewhere: the brush is cut to it. */
export function regionMask(map: Uint8Array, region: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(map.length * 4)
  for (let p = 0; p < map.length; p++) if (map[p] === region) out[p * 4 + 3] = 255
  return out
}

/** Undo and redo for anything: a new step forgets what was undone. */
export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private readonly max: number
  constructor(max = 12) {
    this.max = max
  }

  /** Remember the state as it is just before a change. */
  push(before: T): void {
    this.past.push(before)
    if (this.past.length > this.max) this.past.shift()
    this.future = []
  }

  /** Step back: give the current state, get the one before it. */
  undo(current: T): T | undefined {
    const prev = this.past.pop()
    if (prev !== undefined) this.future.push(current)
    return prev
  }

  redo(current: T): T | undefined {
    const next = this.future.pop()
    if (next !== undefined) this.past.push(current)
    return next
  }

  /** Forget the step just pushed (the change turned out to do nothing). */
  drop(): void {
    this.past.pop()
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }
}
