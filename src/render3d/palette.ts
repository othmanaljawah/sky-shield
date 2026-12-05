// One colour palette for the whole city, so every part reads as one designed place.
//
// Direction: a polished, friendly miniature. Facades are warm, light stone and plaster tones; roofs
// are a few natural materials (terracotta, slate, copper green); bright colour is kept for small
// accents (awnings, doors, signs, playground) so it draws the eye instead of filling the screen.
// Grass and fields are a little calmer than before, which also makes threats stand out in battle.
// Everything stays fictional: no brands, no real places, no real flags.

export const PALETTE = {
  // ---------- ground ----------
  grass: 0x84bf68,
  grassTones: [0x7cb862, 0x8cc46e, 0x80bb66, 0x92c874, 0x77b35e],
  fields: [0xb5d67c, 0x9fcb6e, 0xe2cf84, 0xd5bd72, 0x8fc365],
  lawn: 0x7fc06a,
  beach: 0xeedcae,
  cliff: 0xc29a6a,
  cliffDark: 0xa07b52,
  sea: 0x3a9fcc,
  shallow: 0x79cbe2,
  water: 0x68bde8,
  dirt: 0xd6c08e,

  // ---------- streets ----------
  asphalt: 0x6c7383,
  asphaltDark: 0x5c6373,
  laneLine: 0xf4f1e6,
  sidewalk: 0xd9d4c8,
  plaza: 0xe2dbc9,
  plazaEdge: 0xc9c0ab,
  padRing: 0xb4bac6,
  padCentre: 0x8e96a6,

  // ---------- buildings ----------
  /** Houses and low district buildings: light plaster and stone. */
  facades: [0xf1e7d6, 0xead4b4, 0xe9c3ad, 0xd3dcc6, 0xd6dee6, 0xe4ddd2, 0xedd59f],
  /** Downtown towers: limestone, sandstone and blue-grey glass and steel. */
  towers: [0xe4e9ef, 0xeadfcd, 0xcfd9e3, 0xf0e4cc, 0xbccbda, 0xe5d3be, 0xd8dde3],
  roofs: [0xc4674f, 0x56616f, 0x6e9e89, 0x8b6550, 0xb35a44],
  /** Flat-roof parapets and rooftop plant. */
  parapet: 0xbcc1c8,
  rooftop: 0xdde0e4,
  trim: 0xf7f4ee,
  dark: 0x343c4e,
  glass: 0x8db5d3,
  /** Small bright accents: awnings, doors, signs. */
  accents: [0xe06a55, 0x3f8fd2, 0xf2b84b, 0x4fae7a, 0x8c7bd6, 0xe8894a],

  // ---------- nature ----------
  trunk: 0x7a5236,
  trees: [0x4f9a55, 0x5aa65a, 0x438c4d],
  bush: 0x5aa85c,

  // ---------- traffic ----------
  /** Everyday car colours with a few cheerful ones. */
  cars: [0xf2f2f2, 0xb9bec7, 0x4a5161, 0x2f4f7f, 0xc8463c, 0x5c9bd6, 0x4f8f6a, 0xe2b04a],
  buses: [0xf2b84b, 0x3f8fd2, 0x4fae7a],
};
