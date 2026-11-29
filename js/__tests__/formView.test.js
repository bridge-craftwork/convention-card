import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { setAssetLoader, TEMPLATE_FILES, FONT_FILE, BOLD_FONT_FILE } from '../assets.js'
import { formView } from '../formView.js'
import { focusSelectors, entryIdOfPath, rowKeyOfPath, sectionOfPath } from '../../web/src/editor/cardFields.js'

// The form views' boxes (docs/DESIGN.md, "Three views"): what each box of
// the ACBL Classic prints, read back from the export, and the fields it
// opens in the guided view.
const ROOT = path.resolve(import.meta.dirname, '../..')

beforeAll(() => setAssetLoader({
  template: name => fs.readFileSync(path.join(ROOT, 'assets/templates', TEMPLATE_FILES[name])),
  font: () => fs.readFileSync(path.join(ROOT, 'assets/fonts', FONT_FILE)),
  boldFont: () => fs.readFileSync(path.join(ROOT, 'assets/fonts', BOLD_FONT_FILE)),
}))

const CARD = { name: 'Test', card_data: { schema_version: '2.0',
  metadata: { partner_names: 'Ann - Bob' },
  notrump: {
    one_nt: { range_min: 15, range_max: 17, range_min_plus: true, seat_vul: 'Vul' },
    one_nt_alt: { range_min: 12, range_max: 14, seat_vul: 'NV' },
    smolen: { play: true },
    responses: { '3c': 'Puppet over 1♣ only' },
  },
  leads: { vs_suits: { honors: { lead_choice_AKx: 1 } } },
  preempts: { three_level_style: 'Light' },
} }

describe('the Classic form view', () => {
  let view
  const box = name => view.boxes.find(b => b.name === name)
  beforeAll(async () => { view = await formView(CARD, 'classic') })

  it('is the card page, in points', () => {
    expect([view.width, view.height]).toEqual([576, 612])
    for (const b of view.boxes) for (const r of b.rects) {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.y + r.h).toBeLessThanOrEqual(612.5)
    }
  })

  it('shows what each box prints, with the field it opens', () => {
    expect(box('to_4')).toMatchObject({ kind: 'text', text: '15+', lines: ['15+'], paths: ['notrump.one_nt.range_min'] })
    expect(box('Smolen')).toMatchObject({ kind: 'check', checked: true, paths: ['notrump.smolen.play'] })
    expect(box('Puppet')).toMatchObject({ checked: false })
    expect(box('NAMES').bold).toBe(true)
  })

  it('centers a number or a bid in its blank, and keeps words at the left', () => {
    expect(box('to_4').align).toBe('center')
    expect(box('NOTRUMP OPENING BIDS').align).toBe('left')
  })

  it('shows suits as symbols where the PDF has letters', () => {
    expect(box('NOTRUMP OPENING BIDS').text).toBe('Puppet over 1C only')
    expect(box('NOTRUMP OPENING BIDS').lines.join(' ')).toBe('Puppet over 1♣ only')
  })

  it('opens an overflow line\'s own field', () => {
    const line = view.boxes.find(b => b.text?.startsWith('Alternate 1NT seat'))
    expect(line.paths).toEqual(['notrump.one_nt_alt.seat_vul'])
  })

  it('ticks a preempt style box for the style as written, and a click writes it', () => {
    expect(box('Light')).toMatchObject({ checked: true, toggle: { path: 'preempts.three_level_style', text: 'Light' } })
    expect(box('Very Light')).toMatchObject({ checked: false, toggle: { text: 'Very light' } })
    expect(box('Smolen').toggle).toBeUndefined()
  })

  it('names no field for a box no setting fills yet', () => {
    expect(box('Forcing Stayman').paths).toEqual([])
  })

  it('circles the leads', () => {
    expect(view.circles).toEqual([expect.objectContaining({ path: 'leads.vs_suits.honors.lead_choice_akx' })])
  })
})

describe('going to a field from a box', () => {
  it('finds a convention\'s row, and a range end\'s', () => {
    expect(sectionOfPath('notrump.smolen.play')).toBe('notrump')
    expect(entryIdOfPath('notrump.smolen.play')).toBe('smolen')
    expect(focusSelectors('notrump.smolen.play')).toContain('[data-entry="smolen"]')
    expect(rowKeyOfPath('notrump.one_nt.range_max')).toBe('notrump.one_nt.range_min')
  })
})

// How each value prints, for the editor to say beside its box, and the
// notes page (Rick, 2026-11-28)
describe('what the form view says about each value', () => {
  const GAMBLING = 'Long minor: AKQ-7, or AK-8, no outside A or K'
  const card = extra => ({ name: 'Fit', card_data: { schema_version: '2.0',
    notrump: { gambling_3nt: { play: true, description: GAMBLING } }, ...extra } })

  it('sets a long value smaller, on two lines, and whites out the rule it crosses', async () => {
    const view = await formView(card(), 'classic')
    expect(view.fit['notrump.gambling_3nt.description']).toEqual({ status: 'smaller', size: 7.25 })
    // The 3NT box's own underline, under its second line
    expect(view.erased).toEqual([expect.objectContaining({ w: expect.any(Number) })])
    expect(view.erased[0].y).toBeGreaterThan(612 - 422)
    expect(view.erased[0].y).toBeLessThan(612 - 418)
  })

  it('keeps the rule under a value that fits on it', async () => {
    const view = await formView(card({ notrump: { gambling_3nt: { play: true, description: 'Solid minor' } } }), 'classic')
    expect(view.fit['notrump.gambling_3nt.description'].status).toBe('fits')
    expect(view.erased).toEqual([])
  })

  it('says a value with no box prints on a spare line', async () => {
    const view = await formView(CARD, 'new')
    expect(view.fit['notrump.one_nt_alt.seat_vul'].status).toBe('line')
  })

  it('gives the notes page, each item with the field it comes from', async () => {
    const view = await formView(card({ notes: { notrump_notes: 'Smolen after Stayman' } }), 'classic')
    expect(view.notes.needed).toBe(false)
    const items = view.notes.blocks.flatMap(b => b.items)
    expect(items).toContainEqual({ text: 'Smolen after Stayman', path: 'notes.notrump_notes' })
  })
})

// The ACBL cards print the standard lead in bold: "circle card led, if not
// in bold" (js/leadDefaults.js).
describe('the leads in bold', () => {
  const card = leads => ({ name: 'Leads', card_data: { schema_version: '2.0', leads } })
  const xxx = n => ({ vs_suits: { length: { lead_choice_xxx: n } } })
  const circled = view => view.circles.filter(c => c.path === 'leads.vs_suits.length.lead_choice_xxx').length

  it('circles no lead the card prints in bold, and every other', async () => {
    // The Classic bolds the low card of xxx; the New bolds no length lead
    expect(circled(await formView(card(xxx(3)), 'classic'))).toBe(0)
    expect(circled(await formView(card(xxx(1)), 'classic'))).toBe(1)
    expect(circled(await formView(card(xxx(3)), 'new'))).toBe(1)
    // Either of two cards: both circled, the bold one too
    expect(circled(await formView(card(xxx([1, 3])), 'classic'))).toBe(2)
  })

  it('offers every card of a holding to click, saying which the card leads', async () => {
    const view = await formView(card(xxx(3)), 'classic')
    const cards = view.leadCards.filter(c => c.path === 'leads.vs_suits.length.lead_choice_xxx')
    expect(cards.map(c => [c.n, c.led])).toEqual([[1, false], [2, false], [3, true]])
    for (const c of cards) expect(c.w).toBeGreaterThan(0)
  })
})
