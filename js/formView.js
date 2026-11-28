// The form views (docs/DESIGN.md, "Three views"): the card as an ACBL
// template prints it, for the editor to draw over the template's page
// image. The boxes are the export's own: the card is filled as for a PDF
// (buildAcblPdf), and what each box ends up holding is read back, after
// the typography pass has sized, split and moved the values and the
// overflow has found its lines. So the view shows what the PDF prints.

import { PDFCheckBox, PDFTextField, TextAlignment } from 'pdf-lib'
import {
  buildAcblPdf, readEmbeddedPayload, boldBoxes, leadCirclePositions, sanitizeForWinAnsi,
  ACBL_FIELD_MAPS, ACBL_SPLIT_GROUPS,
} from './acblClassicFillPdf.js'
import { cardValues } from './checkCard.js'
import { ledCards } from './leads.js'
import { upgradeCard } from './migrate.js'
import { readPath } from './paths.js'
import { spellings } from './spec.js'

const canonical = path => (spellings(path) || [path])[0]
const ALIGN = { [TextAlignment.Left]: 'left', [TextAlignment.Center]: 'center', [TextAlignment.Right]: 'right' }

/** The card paths each box shows, from the fill map and the split groups. */
function mappedPaths(templateName) {
  const out = new Map()
  const add = (box, path) => {
    if (!out.has(box)) out.set(box, [])
    const p = canonical(path)
    if (!out.get(box).includes(p)) out.get(box).push(p)
  }
  for (const e of ACBL_FIELD_MAPS[templateName] || []) {
    if (!e.card) continue
    add(e.pdf, e.card)
    for (const p of e.any || []) add(e.pdf, p)
  }
  for (const g of ACBL_SPLIT_GROUPS[templateName] || []) for (const f of g.fields) add(f, g.card)
  return out
}

/**
 * The text as the card has it, suits as symbols, where the PDF's text is
 * the card's value with only the letters a PDF box can't show swapped
 * (♣ as C, a dash as -): `pieces` are the boxes' texts in order, which
 * the PDF broke at spaces. Null when they don't line up.
 */
function restore(pieces, value, suffix = '') {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const original = String(value).trim() + suffix
  const plain = sanitizeForWinAnsi(original)
  if (plain.length !== original.length) return null
  const joined = pieces.join(' ').replace(/\n/g, ' ')
  if (joined !== plain) return null
  const out = []
  let at = 0
  for (const piece of pieces) {
    out.push([...piece].map((c, i) => (c === '\n' ? '\n' : original[at + i])).join(''))
    at += piece.length + 1
  }
  return out
}

const qualifier = (cardData, path) =>
  readPath(cardData, `${path}_plus`) ? '+' : readPath(cardData, `${path}_minus`) ? '-' : ''

/**
 * The card on `templateName`'s first page, as boxes to draw:
 *
 *   { width, height,                  the page, in points
 *     boxes: [{ name, kind,           'text' | 'check'
 *               rects: [{ x, y, w, h }],   from the page's top left
 *               text, lines,          what it prints (text), split at its
 *                                     line breaks, suits as symbols
 *               size, align, bold,    the type
 *               checked,              a ticked box
 *               paths }],             the card fields it shows ([] for a
 *                                     box no setting fills yet)
 *     circles: [{ x, y, rx, ry, path }] }   the leads circled
 */
export async function formView(card, templateName = 'classic') {
  card = upgradeCard(card)
  const cardData = card?.card_data || {}
  const pdf = await buildAcblPdf(card, templateName, { secondPage: 'none' })
  const page = pdf.getPage(0)
  const { width, height } = page.getSize()
  const written = readEmbeddedPayload(pdf)?.pdf_fields || {}
  const mapped = mappedPaths(templateName)
  const overflow = written.overflow || {}
  const moved = written.moved || {}
  const bold = boldBoxes(pdf)

  const pathsOf = name => {
    if (overflow[name]) return overflow[name].paths.map(canonical)
    if (moved[name]) return mapped.get(moved[name]) || []
    return mapped.get(name) || []
  }

  const boxes = []
  const byName = new Map()
  for (const field of pdf.getForm().getFields()) {
    const isText = field instanceof PDFTextField
    if (!isText && !(field instanceof PDFCheckBox)) continue
    const name = field.getName()
    const rects = field.acroField.getWidgets()
      .filter(w => { const p = w.P(); return !p || p === page.ref })
      .map(w => w.getRectangle())
      .map(r => ({ x: r.x, y: height - r.y - r.height, w: r.width, h: r.height }))
    if (!rects.length) continue
    const box = { name, kind: isText ? 'text' : 'check', rects, paths: pathsOf(name) }
    if (isText) {
      const text = field.getText() || ''
      const da = field.acroField.getDefaultAppearance() || ''
      const m = da.match(/\/(\S+)\s+([\d.]+)\s+Tf/)
      Object.assign(box, {
        text, lines: text ? text.split('\n') : [],
        size: m ? Number(m[2]) : 0,
        align: ALIGN[field.getAlignment()] || 'left',
        bold: bold.has(name),
      })
    } else {
      box.checked = field.isChecked()
    }
    boxes.push(box)
    byName.set(name, box)
  }

  // Suits as symbols: a box holding one field's value
  for (const box of boxes) {
    if (box.kind !== 'text' || !box.text || overflow[box.name] || moved[box.name] || box.paths.length !== 1) continue
    const path = box.paths[0]
    const group = (ACBL_SPLIT_GROUPS[templateName] || []).find(g => canonical(g.card) === path)
    if (group) continue
    const back = restore([box.text], readPath(cardData, path), qualifier(cardData, path))
    if (back) box.lines = back[0].split('\n')
  }
  // ...and a split group's lines, read across its boxes
  for (const group of ACBL_SPLIT_GROUPS[templateName] || []) {
    const own = group.fields.map(n => byName.get(n)).filter(b => b?.text && !overflow[b.name] && !moved[b.name])
    const back = restore(own.map(b => b.text), readPath(cardData, group.card))
    if (back) own.forEach((b, i) => { b.lines = back[i].split('\n') })
  }

  // The leads circled, as drawLeadCircles draws them
  const values = cardValues(cardData)
  const circles = []
  const places = leadCirclePositions(templateName)
  for (const path of new Set(places.map(p => p.path))) {
    for (const n of ledCards(values.get(path))) {
      const place = places.find(p => p.path === path && p.n === n)
      if (place) circles.push({ x: place.x, y: height - place.y, rx: place.xScale, ry: place.yScale, path })
    }
  }

  return { width, height, boxes, circles }
}
