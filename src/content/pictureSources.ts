/**
 * Where each picture comes from. Almost everything is OpenMoji; a few animals use
 * Google's Noto Emoji instead because OpenMoji's versions are hard for small children
 * to tell apart (its cat and dog are near-identical orange side views, and its lion
 * has no clear mane). Pure, so scripts/fetch-assets.ts can use it too.
 */
export const NOTO_VERSION = 'v2.047'

/** Hex codes drawn from Noto Emoji (bundled in public/assets/noto). */
export const NOTO_HEXES: ReadonlySet<string> = new Set(['1F431', '1F436', '1F981'])

/**
 * Rawda's own drawings, under private-use codes (no emoji has them). The child's hero in
 * personalized stories must be obviously a boy or a girl, and the emoji boy and girl are
 * just two similar faces; these are full-body characters in public/assets/art.
 * E003 is Hungry Monster and E004 is Hala saying "Oops!" (Play World game icons).
 * E006 / E007 are the Silly Hala judge badges: a white thumb up / down on a green / coral badge.
 * E005 is OpenMoji's doe (its own E003, CC BY-SA), kept here for غَزَال: OpenMoji's deer has antlers.
 * E010–E013 are school words no emoji shows (igloo, jam, doll, dates); E014–E018 are hands showing
 * one to five fingers (finger counting); E019–E01F are clothes in one flat colour each (hoodie red,
 * shirt yellow, skirt green, trousers blue, dress purple, shorts orange, socks pink).
 */
export const HAND_HEXES: readonly string[] = ['E014', 'E015', 'E016', 'E017', 'E018']
export const ART_HEXES: ReadonlySet<string> = new Set([
  'E001', 'E002', 'E003', 'E004', 'E005', 'E006', 'E007',
  'E010', 'E011', 'E012', 'E013', ...HAND_HEXES, 'E019', 'E01A', 'E01B', 'E01C', 'E01D', 'E01E', 'E01F',
])

/** Path under public/assets for a picture code. */
export function picturePath(hex: string): string {
  if (ART_HEXES.has(hex)) return `art/${hex}.svg`
  return NOTO_HEXES.has(hex) ? `noto/${hex}.svg` : `openmoji/${hex}.svg`
}
