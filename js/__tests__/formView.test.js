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

  it('shows suits as symbols where the PDF has letters', () => {
    expect(box('NOTRUMP OPENING BIDS').text).toBe('Puppet over 1C only')
    expect(box('NOTRUMP OPENING BIDS').lines.join(' ')).toBe('Puppet over 1♣ only')
  })

  it('opens an overflow line\'s own field', () => {
    const line = view.boxes.find(b => b.text?.startsWith('Alternate 1NT seat'))
    expect(line.paths).toEqual(['notrump.one_nt_alt.seat_vul'])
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
