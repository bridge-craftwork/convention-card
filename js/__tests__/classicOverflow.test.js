import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
import { setAssetLoader, TEMPLATE_FILES, FONT_FILE } from '../assets.js'
import { renderAcblPdfBytes } from '../acblClassicFillPdf.js'
import { readCardFromPdf } from '../acblPdfImport.js'

// The Classic card: Texas's one box, and the values it has no box for
// (Tomasz's card, 2026-11-20: Texas 4♦/4♥ ticked, and a 2NT note).
const ROOT = path.resolve(import.meta.dirname, '../..')
const SEED = JSON.parse(fs.readFileSync(path.join(ROOT, 'crates/bridge-card/tests/fixtures/21_intermediate_card.json'), 'utf8'))

const cardWith = change => {
  const card_data = structuredClone(SEED)
  change(card_data)
  return { name: 'Test', card_data }
}
const load = async (card, opts) => PDFDocument.load(await renderAcblPdfBytes(card, 'classic', opts))
const text = (pdf, name) => pdf.getForm().getTextField(name).getText() || ''

beforeAll(() => setAssetLoader({
  template: name => fs.readFileSync(path.join(ROOT, 'assets/templates', TEMPLATE_FILES[name])),
  font: () => fs.readFileSync(path.join(ROOT, 'assets/fonts', FONT_FILE)),
}))

describe('the Classic Texas box', () => {
  const texas = t => ({ name: 'Texas', card_data: { schema_version: '2.0', notrump: { texas: t } } })

  it('is ticked by the 4♦ and 4♥ bids, as the editor sets them', async () => {
    const pdf = await load(texas({ play: false, bid_4d: true, bid_4h: true }))
    expect(pdf.getForm().getCheckBox('4d  4h  Transfer').isChecked()).toBe(true)
  })

  it('is ticked by the switch, and empty with neither', async () => {
    const on = await load(texas({ play: true }))
    const off = await load(texas({ play: false, bid_4c: true }))
    expect(on.getForm().getCheckBox('4d  4h  Transfer').isChecked()).toBe(true)
    expect(off.getForm().getCheckBox('4d  4h  Transfer').isChecked()).toBe(false)
  })

  it('unticked in a PDF editor, turns the bids off too', async () => {
    const pdf = await load(texas({ play: false, bid_4d: true, bid_4h: true }))
    pdf.getForm().getCheckBox('4d  4h  Transfer').uncheck()
    const read = await readCardFromPdf(await pdf.save({ updateFieldAppearances: false }))
    expect(read.card_data.notrump.texas).toEqual(expect.objectContaining({ bid_4d: false, bid_4h: false }))
  })
})

describe('a value the Classic has no box for', () => {
  const twoNtNote = (extra = () => {}) => cardWith(cd => {
    cd.notrump = { ...cd.notrump, two_nt: { ...cd.notrump?.two_nt, notes: '3NT: 4♥+5♠' } }
    extra(cd)
  })

  it('takes a free line in its own section, unlabelled there', async () => {
    const pdf = await load(twoNtNote(cd => { cd.notrump.two_nt.three_s_desc = 'puppet' }))
    expect(text(pdf, '3s')).toBe('3NT: 4H+5S')
  })

  it('goes to the extras lines, labelled, when its section has no room', async () => {
    const pdf = await load(twoNtNote(cd => {
      cd.notrump.two_nt.three_s_desc = 'puppet Stayman, then 3♦ denies a major and 3♥ shows both majors, 3NT neither'
    }))
    expect(text(pdf, '3s')).not.toContain('4H+5S')
    expect(`${text(pdf, '1_5')} ${text(pdf, '2_5')}`).toContain('2NT notes: 3NT: 4H+5S')
  })

  it('goes to a notes page when the extras lines are full', async () => {
    const card = twoNtNote(cd => {
      cd.notrump.two_nt.three_s_desc = 'puppet Stayman, then 3♦ denies a major and 3♥ shows both majors, 3NT neither'
      cd.other_conventions = { ...cd.other_conventions, notes_line_1: 'Inverted minors', notes_line_2: 'Ogust' }
    })
    const one = await load(card)
    expect(one.getPageCount()).toBe(2)
    // After the scoresheet, when that is the second page
    const two = await load(card, { secondPage: 'acbl' })
    expect(two.getPageCount()).toBe(3)
  })

  it('edited on its line in a PDF editor, reads back into its own field', async () => {
    const pdf = await load(twoNtNote(cd => { cd.notrump.two_nt.three_s_desc = 'puppet' }))
    pdf.getForm().getTextField('3s').setText('3NT: 4H+5S and 4C slam try')
    const read = await readCardFromPdf(await pdf.save({ updateFieldAppearances: false }))
    expect(read.card_data.notrump.two_nt.notes).toBe('3NT: 4♥+5♠ and 4C slam try')
    expect(read.card_data.notrump.two_nt.three_s_desc).toBe('puppet')
  })

  it('reads back untouched with no edits', async () => {
    const read = await readCardFromPdf(await renderAcblPdfBytes(twoNtNote(), 'classic'))
    expect([read.report.edits, read.report.skipped]).toEqual([[], []])
  })
})

// The New card had no overflow: a value with no box was left off (#145:
// the second 1NT range's seat and vulnerability).
describe('a value the New card has no box for', () => {
  const ranges = { name: 'Ranges', card_data: { schema_version: '2.0', notrump: {
    one_nt: { range_min: '15', range_max: '17', seat_vul: 'Vul' },
    one_nt_alt: { range_min: '12', range_max: '14', seat_vul: 'NV' },
  } } }
  const loadNew = async card => PDFDocument.load(await renderAcblPdfBytes(card, 'new'))

  it('takes the 1NT notes\' second line, labelled', async () => {
    const pdf = await loadNew(ranges)
    expect(text(pdf, '1NT.t.3')).toBe('Vul')
    expect(text(pdf, '1NT.t.37')).toBe('Alternate 1NT seat / vulnerability: NV')
    expect(pdf.getPageCount()).toBe(1)
  })

  it('goes to the OTHER lines when the 1NT notes fill both', async () => {
    const card = structuredClone(ranges)
    card.card_data.notrump.notes = 'Superaccept with four trumps and a doubleton; Smolen after Stayman; 4NT quantitative over every major'
    const pdf = await loadNew(card)
    expect(`${text(pdf, 'O.t.8')} ${text(pdf, 'O.t.9')}`).toContain('Alternate 1NT seat / vulnerability: NV')
  })

  it('reads back into its own field', async () => {
    const read = await readCardFromPdf(await renderAcblPdfBytes(ranges, 'new'))
    expect([read.report.edits, read.report.skipped]).toEqual([[], []])
    expect(read.card_data.notrump.one_nt_alt.seat_vul).toBe('NV')
  })
})

// Acrobat hides a scrolling field's text behind a "+" when it measures it
// as too long (Rick's tests, 2026-11-21): no field scrolls.
describe('the text fields in Acrobat', () => {
  it.each(['classic', 'new'])('do not scroll on the %s card', async template => {
    const pdf = await PDFDocument.load(await renderAcblPdfBytes({ name: 'Test', card_data: SEED }, template))
    const fields = pdf.getForm().getFields().filter(f => f.constructor.name === 'PDFTextField')
    expect(fields.length).toBeGreaterThan(50)
    expect(fields.filter(f => f.isScrollable())).toEqual([])
  })

  // Preview reads the font and size from the widget only
  it.each(['classic', 'new'])('give each widget its field\'s font and size on the %s card', async template => {
    const pdf = await PDFDocument.load(await renderAcblPdfBytes({ name: 'Test', card_data: SEED }, template))
    const DA = PDFName.of('DA')
    const missing = pdf.getForm().getFields()
      .filter(f => f.constructor.name === 'PDFTextField' && f.acroField.dict.get(DA))
      .filter(f => f.acroField.getWidgets().some(w => String(w.dict.get(DA)) !== String(f.acroField.dict.get(DA))))
      .map(f => f.getName())
    expect(missing).toEqual([])
  })
})

// Acrobat and Chrome type with the embedded font, and leave a letter it
// lacks blank (Rick's test in Chrome, 2026-11-21): a fillable card carries
// the whole font, a flattened one only the letters it uses.
describe('the embedded font', () => {
  const fontBytes = async opts => {
    const pdf = await PDFDocument.load(await renderAcblPdfBytes({ name: 'Test', card_data: SEED }, 'classic', opts))
    const { PDFDict, PDFRawStream, decodePDFRawStream } = await import('pdf-lib')
    const programs = [...pdf.context.enumerateIndirectObjects()]
      .filter(([, o]) => o instanceof PDFDict && /Barlow/.test(String(o.get(PDFName.of('FontName')))))
      .map(([, o]) => o.lookup(PDFName.of('FontFile2')))
      .filter(s => s instanceof PDFRawStream)
      .map(s => decodePDFRawStream(s).decode().length)
    return Math.max(...programs)
  }
  it('is whole on a fillable card, and a subset on a flattened one', async () => {
    const whole = fs.statSync(path.join(ROOT, 'assets/fonts', FONT_FILE)).size
    expect(await fontBytes()).toBeGreaterThan(whole * 0.9)
    expect(await fontBytes({ flatten: true })).toBeLessThan(whole / 4)
  })
})

// Chrome grows a short entry to fill a size-to-fit box (Rick's test,
// 2026-11-21): an empty box gets a size, in our font.
describe('the empty boxes of a fillable card', () => {
  it.each(['classic', 'new'])('have a size and our font on the %s card', async template => {
    const pdf = await PDFDocument.load(await renderAcblPdfBytes({ name: 'Test', card_data: SEED }, template))
    const DA = PDFName.of('DA')
    const empty = pdf.getForm().getFields().filter(f => f.constructor.name === 'PDFTextField' && !f.getText())
    expect(empty.length).toBeGreaterThan(20)
    const da = f => String(f.acroField.dict.get(DA)).match(/\/(\S+) ([\d.]+) Tf/)
    expect(empty.filter(f => !/Barlow/.test(da(f)?.[1]) || !(Number(da(f)[2]) > 0)).map(f => f.getName())).toEqual([])
    expect(Math.max(...empty.map(f => Number(da(f)[2])))).toBe(9)
  })
})

describe('a convention the card plays and the template has no box for', () => {
  const plays = cd => ({ name: 'Conventions', card_data: { schema_version: '2.0', ...cd } })

  it('is written by name on a spare line, its section\'s first', async () => {
    const pdf = await load(plays({ two_level: { multi: { play: true } }, notrump: { minor_transfers: { play: true } } }))
    expect(text(pdf, '3s 1')).toBe('Minor-suit transfers')
    expect(text(pdf, '1_5')).toBe('Multi 2D')
  })

  it('is left off when another of its boxes shows it, and gives way to a treatment of it', async () => {
    const pdf = await load(plays({ slam: { rkcb: { play: true, style: '1430' }, kickback: { play: true, rkcb_1430: true } } }))
    expect(text(pdf, '1_5')).toBe('Kickback 1430')
  })

  it('lists no setting without a convention behind it, and nothing that is off', async () => {
    const pdf = await load(plays({ notrump: { one_nt: { allow_5422: true } }, two_level: { multi: { play: false } } }))
    expect(text(pdf, '1_5')).toBe('')
    expect(text(pdf, '3s 1')).toBe('')
  })

  it('goes on the notes page when the lines are full', async () => {
    const many = { two_level: { multi: { play: true }, ogust: { play: true }, mccabe: { play: true }, benjamin: { play: true } },
      slam: { minorwood: { play: true }, exclusion_blackwood: { play: true }, western_cuebid: { play: true }, spiral_cuebids: { play: true } },
      competitive: { sandwich_nt: { play: true }, lead_directing_double: { play: true }, snapdragon: { play: true }, ghestem: { play: true } },
      other_conventions: { checkback: { play: true }, wolff_signoff: { play: true }, roudi: { play: true }, sos_redouble: { play: true } } }
    const pdf = await load(plays(many))
    expect(pdf.getPageCount()).toBe(2)
  })
})

describe('the spare lines\' words', () => {
  const card = cd => ({ name: 'Words', card_data: { schema_version: '2.0', ...cd } })

  it('prints a code as words, and a convention once, by name', async () => {
    const pdf = await load(card({
      two_level: { two_hearts: { meaning: 'weak', rebid_2nt: 'ogust' }, two_spades: { meaning: 'weak', rebid_2nt: 'ogust' }, ogust: { play: true } },
      slam: { gerber: { play: true, over: '1nt_2nt_only' } },
    }))
    expect(text(pdf, '1_5')).toBe('Ogust; Gerber applies over: 1NT 2NT only')
  })

  it('fits the starter card on one page', async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/src/cards/2-1-intermediate.json'), 'utf8'))
    const pdf = await load({ name: 'Starter', card_data: raw })
    expect(pdf.getPageCount()).toBe(1)
  })
})
