// The form views (docs/DESIGN.md, "Three views"): the card as an ACBL
// template prints it, for the editor to draw over the template's page
// image. The boxes are the export's own: the card is filled as for a PDF
// (buildAcblPdf), and what each box ends up holding is read back, after
// the typography pass has sized, split and moved the values and the
// overflow has found its lines. So the view shows what the PDF prints.

import { PDFCheckBox, PDFTextField, TextAlignment } from 'pdf-lib'
import {
  buildAcblPdf, readEmbeddedPayload, boldBoxes, leadCirclePositions, placedLead, sanitizeForWinAnsi,
  notesPageOverflow, erasedRules, SMALL_SIZE, ACBL_FIELD_MAPS, ACBL_SPLIT_GROUPS, checkText, oneLineCardData,
} from './acblClassicFillPdf.js'
import { notesPageContent } from './notesPage.js'
import { cardValues } from './checkCard.js'
import { ledCards } from './leads.js'
import { circledLeads } from './leadDefaults.js'
import { upgradeCard } from './migrate.js'
import { readPath } from './paths.js'
import { field as specField, spellings } from './spec.js'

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
 * A box that stands for one way of filling in a text field (the Classic's
 * preempt style: Sound, Light, Very Light), as `{ path, text }`: a click
 * writes `text` into the field, or clears it, rather than opening the
 * field's text box.
 */
function toggleOf(templateName, name) {
  const entry = (ACBL_FIELD_MAPS[templateName] || []).find(e => e.pdf === name && e.card)
  if (entry?.kind !== 'check' || typeof entry.value !== 'string') return null
  if (specField(entry.card)?.kind !== 'text') return null
  return { path: canonical(entry.card), text: checkText(entry.value) }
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

/**
 * How a text value prints on the card, worst first where it is in several
 * boxes: as it is ('fits'), carried into the box below ('wraps'), set
 * smaller than the card's usual type ('smaller'), on a spare line, the
 * template having no box for it ('line'), too small to read and so
 * repeated on the notes page ('tiny'), or on the notes page only, with no
 * room on the card ('notes').
 */
export const FIT_STATUS = ['fits', 'wraps', 'smaller', 'line', 'tiny', 'notes']
// The usual type is 9pt; a value at 8 or more reads as it
const FIT_SIZE = 8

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
 *               toggle,               { path, text }: a box a click ticks
 *                                     or unticks by writing a text field
 *               paths }],             the card fields it shows ([] for a
 *                                     box no setting fills yet)
 *     circles: [{ x, y, rx, ry, path }],   the leads circled
 *     leadCards: [{ path, n, x, y, w, h, led }],   every card of the
 *                                     leads that could be circled, `led`
 *                                     when the card leads it
 *     erased: [{ x, y, w, h }],       printed rules the card whites out
 *                                     where its text crosses them
 *     fit: { [path]: { status, size } },   how each text value prints
 *                                     (FIT_STATUS)
 *     notes: { title, blocks, needed } }   the notes page (notesPage.js),
 *                                     `needed` when the card can't print
 *                                     without it
 */
export async function formView(card, templateName = 'classic') {
  card = upgradeCard(card)
  // The card's boxes print each note on one line (oneLine)
  const cardData = oneLineCardData(card?.card_data || {})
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
      const toggle = toggleOf(templateName, name)
      if (toggle) box.toggle = toggle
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

  // The leads circled, as drawLeadCircles draws them, and every card that
  // could be (`leadCards`), for a click to circle it
  const values = cardValues(cardData)
  const circles = []
  const places = leadCirclePositions(templateName)
  const leadCards = places.map(p => ({
    path: p.path, n: p.n, x: p.x - p.xScale, y: height - p.y - p.yScale, w: 2 * p.xScale, h: 2 * p.yScale,
    led: ledCards(placedLead(values, p)).includes(p.n),
  }))
  for (const path of new Set(places.map(p => p.path))) {
    const first = places.find(p => p.path === path)
    for (const n of circledLeads(path, ledCards(placedLead(values, first)), templateName)) {
      const place = places.find(p => p.path === path && p.n === n)
      if (place) circles.push({ x: place.x, y: height - place.y, rx: place.xScale, ry: place.yScale, path })
    }
  }

  // How each value prints
  const fit = {}
  const mark = (path, status, size = null) => {
    const was = fit[path]
    if (was && FIT_STATUS.indexOf(was.status) > FIT_STATUS.indexOf(status)) return
    if (was && was.status === status && was.size != null && size != null && was.size <= size) return
    fit[path] = { status, size }
  }
  const hasText = path => { const v = readPath(cardData, path); return (typeof v === 'string' && v.trim()) || typeof v === 'number' }
  for (const box of boxes) {
    if (box.kind !== 'text' || !box.text) continue
    if (overflow[box.name]) { for (const p of box.paths) mark(p, 'line', box.size); continue }
    for (const p of box.paths) {
      if (!hasText(p)) continue
      if (moved[box.name]) mark(p, 'wraps', box.size)
      else mark(p, box.size < SMALL_SIZE ? 'tiny' : box.size < FIT_SIZE ? 'smaller' : 'fits', box.size)
    }
  }
  const { small, rest } = notesPageOverflow(pdf)
  for (const p of rest) mark(canonical(p), 'notes')
  const notes = { ...notesPageContent(card, { small: [...small, ...rest] }), needed: rest.length > 0 }

  const erased = erasedRules(pdf).filter(e => e.page === 0)
    .map(e => ({ x: e.x, y: height - e.y - e.h, w: e.w, h: e.h }))

  return { width, height, boxes, circles, leadCards, erased, fit, notes }
}
