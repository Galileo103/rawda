import { assetUrl } from '../../content/assets'
import { loadImage } from './canvasTools'
import { mainRegion } from './listen'
import { PICTURE_SIZE, partCode, readRegions } from './regions'

/** A saved drawing of a library picture keeps the picture in `pageId` as "lib:<id>". */
const PREFIX = 'lib:'
export const libraryPageId = (pictureId: string) => `${PREFIX}${pictureId}`
export const libraryPictureOf = (pageId: string | undefined) => (pageId?.startsWith(PREFIX) ? pageId.slice(PREFIX.length) : undefined)
export const libraryUrl = (pictureId: string) => assetUrl(`coloring/lib/${pictureId}.svg`)

const svgUrl = (doc: Document) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`

export interface LoadedPicture {
  /** The outlines alone (areas left clear), to lay over the child's colours. */
  lines: HTMLImageElement
  linesUrl: string
  /** The finished picture in its model colours, to colour like. */
  modelUrl: string
  /** Which area each canvas pixel belongs to (see readRegions). */
  regions: Uint8Array
  /** The biggest area: the one "listen and colour" asks for. */
  main: number
  /** How many of the picture's areas can actually be touched (one hidden under another would not count). */
  areas: number
}

/** Reads a library picture: its outlines, and the map of its areas for tap-to-fill and the brush. */
export async function loadPicture(pictureId: string): Promise<LoadedPicture> {
  const text = await (await fetch(libraryUrl(pictureId))).text()
  const parse = () => new DOMParser().parseFromString(text, 'image/svg+xml')
  const size = String(PICTURE_SIZE)

  const outline = parse()
  outline.documentElement.setAttribute('width', size)
  outline.documentElement.setAttribute('height', size)
  for (const el of outline.querySelectorAll('#parts > *')) el.setAttribute('fill', 'none')
  const linesUrl = svgUrl(outline)

  const model = parse()
  for (const el of model.querySelectorAll('#parts > *')) el.setAttribute('fill', el.getAttribute('data-model') ?? '#fff')
  const modelUrl = svgUrl(model)

  // Each area painted flat in its own colour, bottom first, exactly as the picture stacks them.
  const coded = parse()
  coded.documentElement.setAttribute('width', size)
  coded.documentElement.setAttribute('height', size)
  coded.documentElement.setAttribute('shape-rendering', 'crispEdges')
  coded.querySelector('#lines')?.remove()
  const parts = [...coded.querySelectorAll('#parts > *')]
  parts.forEach((el, i) => {
    el.setAttribute('fill', `rgb(${partCode(i + 1).join(',')})`)
    el.removeAttribute('stroke')
  })

  const [lines, codes] = await Promise.all([loadImage(linesUrl), loadImage(svgUrl(coded))])
  const canvas = document.createElement('canvas')
  canvas.width = PICTURE_SIZE
  canvas.height = PICTURE_SIZE
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('no canvas')
  g.drawImage(codes, 0, 0, PICTURE_SIZE, PICTURE_SIZE)
  const regions = readRegions(g.getImageData(0, 0, PICTURE_SIZE, PICTURE_SIZE), parts.length)
  const seen = new Set(regions)
  seen.delete(0)
  seen.delete(255)
  return { lines, linesUrl, modelUrl, regions, main: mainRegion(regions), areas: seen.size }
}
