#!/usr/bin/env node
// Field coverage: where each card field goes on every card we write, and
// which places on those cards no field fills.
//
//   node scripts/field-coverage.mjs
//
// Writes web/src/fields/coverage.json, which the fields page
// (bridge-craftwork.com/card/fields.html) reads. Generated; don't edit.
// Re-run after changing a format map, a template, the notes page, or after
// syncing the pack.
//
// It doesn't read the maps: it asks each export. For every field (and every
// option of an enum), a card holding just that value is exported and
// compared with the export of a blank card; whatever changed is where the
// field went. For the formats we also read, the export is read back, and a
// field whose value doesn't survive is "written" rather than "carried".
//
// Formats:
//   classic, new   the ACBL PDFs: the form boxes the value lands in, the lead
//                  circles, a spare line ("line") when the template has no box,
//                  the notes page ("notes")
//   bbo            BBO's card, by the Better BBO extension (slots: fields.X,
//                  conventions.X, leads.X)
//   bridgodex      Bridgodex JSON (settings.block.key)
//   swan           BridgeWinners' Swan JSON (block.key)
//   bba            BBA's .bbsa (key)

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { PDFCheckBox, PDFTextField } from 'pdf-lib'
import { setAssetLoader, TEMPLATE_FILES, FONT_FILE } from '../js/assets.js'
import { buildAcblPdf, readEmbeddedPayload, leadCirclePositions, notesPageOverflow, ACBL_FIELD_MAPS, checkText } from '../js/acblClassicFillPdf.js'
import { notesPageContent } from '../js/notesPage.js'
import { boldLead } from '../js/leadDefaults.js'
import { FIELDS, BBO_SLOTS, PACK, LEVEL_BANDS, fieldLevel, fieldType } from '../js/spec.js'
import { writePath, readPath } from '../js/paths.js'
import { CARD_SCHEMA_VERSION } from '../js/migrate.js'
import { exportBboCard, importBboJson } from '../js/bbo.js'
import { exportBridgodexJson, importBridgeodexJson } from '../js/bridgodex.js'
import { exportSwanJson, importSwanJson } from '../js/swan.js'
import { exportBbsa, importBbsa, parseBbsa } from '../js/bbsa.js'

const BRIDGODEX_LAYOUT = JSON.parse(fs.readFileSync(new URL('../spec/formats/bridgodex-pdf-layout.json', import.meta.url)))
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'web/src/fields/coverage.json')

setAssetLoader({
  template: name => fs.readFileSync(path.join(ROOT, 'assets/templates', TEMPLATE_FILES[name])),
  font: () => fs.readFileSync(path.join(ROOT, 'assets/fonts', FONT_FILE)),
})

// ─── Test values ───────────────────────────────────────────────────

const TEXT = 'Zq agreement'
const BID = '3♥'

/** The values to try for a field: one, or each option of an enum. */
function trials(p, f) {
  // A box that's on unless the card says otherwise is tried off
  if (f.kind === 'bool') return [f.default !== true]
  if (f.kind === 'enum') return (f.options || []).filter(o => o !== f.default).concat(f.default != null ? [f.default] : [])
  if (f.kind === 'text') {
    // Text the ACBL cards tick a box for ("Light" preempts), as well as words
    const ticks = Object.values(ACBL_FIELD_MAPS).flat()
      .filter(e => e.card === p && e.kind === 'check' && typeof e.value === 'string').map(e => checkText(e.value))
    return [f.bid ? BID : TEXT, ...new Set(ticks)]
  }
  if (f.kind === 'int') {
    if (p.includes('.lead_choice_')) {
      // Not the bold card alone: the card leaves that uncircled
      const n = boldLead(p, 'classic') === 1 ? 2 : 1
      return [Math.min(n, f.max ?? n)]
    }
    if (RANGE.test(p)) return [rangeValue(p, f)]
    const lo = f.min ?? 0, hi = f.max ?? 40
    const base = f.default != null ? f.default + 1 : Math.round((lo + hi) / 2)
    return [Math.max(lo, Math.min(hi, base))]
  }
  return []
}

// A range's ends go together (BBA keeps 1NT 15-17 as one choice): each end
// is tried with the other set
const RANGE = /(range_min|range_max)$/
const rangeValue = (p, f) => {
  const min = p.endsWith('range_min')
  const lo = Math.max(f.min ?? 0, 15)
  return min ? lo : Math.min(f.max ?? 40, lo + 2)
}

/**
 * What a field means nothing without, as [path, value]: the field it
 * requires, the number a + or - qualifies, a range's other end. The
 * comparison is with a card holding just this.
 */
function context(p) {
  const out = []
  for (const r of [].concat(FIELDS[p]?.requires || [])) out.push([r, true])
  const q = p.match(/^(.*)_(plus|minus)$/)
  if (q && FIELDS[q[1]]?.kind === 'int') out.push([q[1], RANGE.test(q[1]) ? rangeValue(q[1], FIELDS[q[1]]) : 15], ...context(q[1]))
  if (RANGE.test(p)) {
    const other = p.endsWith('range_min') ? p.replace(/range_min$/, 'range_max') : p.replace(/range_max$/, 'range_min')
    if (FIELDS[other]) out.push([other, rangeValue(other, FIELDS[other])])
  }
  return out
}

function cardOf(pairs) {
  const cd = { schema_version: CARD_SCHEMA_VERSION, metadata: { name: 'Coverage' } }
  for (const [path, v] of pairs) writePath(cd, path, v)
  return cd
}
const cardWith = (p, value) => cardOf([...context(p), [p, value]])
const baseFor = p => cardOf(context(p))

const same = (a, b) => {
  if (a === false && b === false) return true
  if (a == null || b == null) return false
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify([].concat(a)) === JSON.stringify([].concat(b))
  if (typeof a === 'string' || typeof b === 'string') return String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
  return a === b
}

const flatten = (o, prefix = '', out = {}) => {
  for (const [k, v] of Object.entries(o || {})) {
    const q = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, q, out)
    else out[q] = v
  }
  return out
}
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  .filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort()

// ─── Formats ───────────────────────────────────────────────────────

const FORMATS = {
  bbo: {
    name: 'BBO',
    slots: cd => {
      const c = exportBboCard(cd, { name: 'Coverage' })
      const out = {}
      for (const g of ['fields', 'conventions', 'leads']) for (const [k, v] of Object.entries(c[g] || {})) out[`${g}.${k}`] = v
      return out
    },
    back: cd => importBboJson({ cards: [exportBboCard(cd, { name: 'Coverage' })] }).card_data,
  },
  bridgodex: {
    name: 'Bridgodex',
    slots: cd => flatten(exportBridgodexJson(cd)?.settings || exportBridgodexJson(cd)),
    back: cd => importBridgeodexJson(exportBridgodexJson(cd)).card_data,
  },
  swan: {
    name: 'BridgeWinners (Swan)',
    slots: cd => flatten(exportSwanJson(cd)),
    back: cd => importSwanJson(exportSwanJson(cd)).card_data,
  },
  bba: {
    name: 'BBA (.bbsa)',
    slots: cd => Object.fromEntries(parseBbsa(exportBbsa(cd).text)),
    back: cd => importBbsa(exportBbsa(cd).text).card_data,
  },
}

/** A PDF's boxes as { name: value }, and the payload's overflow lines. */
async function pdfSlots(cd, template) {
  const pdf = await buildAcblPdf({ name: 'Coverage', card_data: cd }, template, { secondPage: 'none' })
  const out = {}
  for (const f of pdf.getForm().getFields()) {
    if (f instanceof PDFTextField) { const t = f.getText(); if (t) out[f.getName()] = t }
    else if (f instanceof PDFCheckBox) { if (f.isChecked()) out[f.getName()] = true }
  }
  const written = readEmbeddedPayload(pdf)?.pdf_fields || {}
  const { small, rest } = notesPageOverflow(pdf)
  return { boxes: out, overflow: new Set(Object.keys(written.overflow || {})), notes: new Set([...small, ...rest]) }
}

// ─── Run ───────────────────────────────────────────────────────────

const paths = Object.keys(FIELDS).filter(p => !FIELDS[p].retired)
const blank = { schema_version: CARD_SCHEMA_VERSION, metadata: { name: 'Coverage' } }

const fields = {}
for (const p of paths) {
  const f = FIELDS[p]
  fields[p] = {
    section: p.split('.')[0], label: f.label, kind: f.kind, type: fieldType(p),
    ...(fieldLevel(p) != null ? { level: fieldLevel(p) } : {}),
    ...(f.hidden ? { hidden: true } : {}),
    ...(f.note ? { note: true } : {}),
    ...(f.skill ? { skill: [].concat(f.skill)[0] } : {}),
    ...(f.options ? { options: f.options } : {}),
    formats: {},
  }
}

// Each cell: { status, where: [slots], options?: { option: status } }
// status: carried | line | notes | written | none
const RANK = ['none', 'written', 'notes', 'line', 'carried']
const worst = list => list.reduce((a, b) => (RANK.indexOf(a) <= RANK.indexOf(b) ? a : b))

function cell(results) {
  // results: [{ option, status, where }]
  // The best any value does; `partial` when some values do worse (an enum
  // with a box for some options only)
  const where = [...new Set(results.flatMap(r => r.where))].sort()
  const status = results.length ? results.map(r => r.status).reduce((a, b) => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b)) : 'none'
  const c = { status, where }
  if (results.length > 1) {
    c.options = Object.fromEntries(results.map(r => [String(r.option), r.status]))
    if (worst(results.map(r => r.status)) !== status) c.partial = true
  }
  return c
}

// Non-PDF formats
const unfilledSlots = {}
for (const [key, fmt] of Object.entries(FORMATS)) {
  const blankSlots = fmt.slots(blank)
  const used = new Set()
  for (const p of paths) {
    const results = []
    const base = context(p).length ? fmt.slots(baseFor(p)) : blankSlots
    for (const v of trials(p, FIELDS[p])) {
      const cd = cardWith(p, v)
      let where = []
      let status = 'none'
      try {
        where = diff(base, fmt.slots(cd))
        if (where.length) {
          let back
          try { back = fmt.back(cd) } catch { back = null }
          status = back && same(readPath(back, p) ?? FIELDS[p].default ?? (FIELDS[p].kind === 'bool' ? false : null), v) ? 'carried' : 'written'
        }
      } catch (e) { status = 'none'; where = [] }
      where.forEach(w => used.add(w))
      results.push({ option: v, status, where })
    }
    fields[p].formats[key] = cell(results)
  }
  unfilledSlots[key] = { used: [...used].sort() }
  process.stderr.write(`${key} done\n`)
}

// BBO's slots no field fills (BBO_SLOTS is every slot on its card)
{
  const used = new Set(unfilledSlots.bbo.used)
  const all = Object.entries(BBO_SLOTS).flatMap(([g, slots]) => Object.entries(slots).map(([k, a]) => ({ slot: `${g}.${k}`, ...a })))
  unfilledSlots.bbo.all = all.map(s => ({ slot: s.slot, section: s.section, label: s.label }))
  unfilledSlots.bbo.unused = all.filter(s => !used.has(s.slot)).map(s => s.slot)
}

// Bridgodex's card, by where it draws each box (bridgodex-pdf-layout.json)
const bridgodexCard = (() => {
  const [width, height] = BRIDGODEX_LAYOUT.page
  const used = new Set(unfilledSlots.bridgodex.used)
  const boxes = BRIDGODEX_LAYOUT.fields.filter(([name]) => name !== 'meta').map(([name, kind, x, y, w, h]) => {
    const slot = name.replace('#', '.')
    return { name: slot, kind, rects: [[x, +(height - y - h).toFixed(1), w, h]] }
  })
  const base = n => n.replace(/-\d+$/, '')
  return { width, height, boxes, unused: [...new Set(boxes.map(b => b.name).filter(n => !used.has(n) && !used.has(base(n))))].sort() }
})()

// The PDFs
const pdfBoxes = {}
for (const template of ['classic', 'new']) {
  const { boxes: blankBoxes } = await pdfSlots(blank, template)
  const places = leadCirclePositions(template)
  const used = new Set()
  for (const p of paths) {
    const results = []
    const base = context(p).length ? (await pdfSlots(baseFor(p), template)).boxes : blankBoxes
    for (const v of trials(p, FIELDS[p])) {
      const cd = cardWith(p, v)
      let status = 'none', where = []
      if (p.includes('.lead_choice_')) {
        const spots = places.filter(x => x.path === p || (x.also || []).includes(p))
        if (spots.length) { status = 'carried'; where = [`circle:${p.split('.').slice(1, 2)[0]}:${p.split('lead_choice_')[1]}`] }
      } else {
        const { boxes, overflow, notes } = await pdfSlots(cd, template)
        where = diff(base, boxes)
        if (where.length) status = where.some(w => !overflow.has(w)) ? 'carried' : 'line'
        else if (notes.has(p)) status = 'notes'
      }
      if (status === 'none') {
        const notes = notesPageContent({ name: 'Coverage', card_data: cd })
        if (notes.blocks.some(b => b.items.some(i => i.path === p))) status = 'notes'
      }
      where.forEach(w => used.add(w))
      results.push({ option: v, status, where })
    }
    fields[p].formats[template] = cell(results)
  }
  // Every box on the template, and which no field fills
  const pdf = await buildAcblPdf({ name: 'Coverage', card_data: blank }, template, { secondPage: 'none' })
  const page = pdf.getPage(0)
  const { width, height } = page.getSize()
  const boxes = []
  for (const f of pdf.getForm().getFields()) {
    if (!(f instanceof PDFTextField || f instanceof PDFCheckBox)) continue
    const rects = f.acroField.getWidgets()
      .filter(w => { const pg = w.P(); return !pg || pg === page.ref })
      .map(w => w.getRectangle())
      .map(r => [+(r.x).toFixed(1), +(height - r.y - r.height).toFixed(1), +(r.width).toFixed(1), +(r.height).toFixed(1)])
    if (rects.length) boxes.push({ name: f.getName(), kind: f instanceof PDFTextField ? 'text' : 'check', rects })
  }
  const circles = places.map(x => ({
    path: x.path, n: x.n,
    rect: [+(x.x - x.xScale).toFixed(1), +(height - x.y - x.yScale).toFixed(1), +(2 * x.xScale).toFixed(1), +(2 * x.yScale).toFixed(1)],
  }))
  pdfBoxes[template] = { width, height, boxes, circles, unused: boxes.map(b => b.name).filter(n => !used.has(n)).sort() }
  process.stderr.write(`${template} done\n`)
}

const doc = {
  about: 'Where each card field goes on every card we write. Generated by scripts/field-coverage.mjs; don\'t edit.',
  pack: PACK.source_commit,
  levels: LEVEL_BANDS,
  formats: {
    classic: 'ACBL Classic PDF', new: 'ACBL New PDF',
    bbo: FORMATS.bbo.name, bridgodex: FORMATS.bridgodex.name, swan: FORMATS.swan.name, bba: FORMATS.bba.name,
  },
  fields,
  cards: {
    classic: pdfBoxes.classic, new: pdfBoxes.new,
    bbo: { slots: unfilledSlots.bbo.all, unused: unfilledSlots.bbo.unused },
    bridgodex: bridgodexCard,
  },
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n')
console.log(`wrote ${path.relative(ROOT, OUT)}: ${paths.length} fields`)
