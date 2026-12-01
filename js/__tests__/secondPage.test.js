import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument, PDFRef } from 'pdf-lib'
import { setAssetLoader, TEMPLATE_FILES, FONT_FILE } from '../assets.js'
import { renderAcblPdfBytes, lastEditDate } from '../acblClassicFillPdf.js'
import { notesPageContent } from '../notesPage.js'
import { MARK_TEXT } from '../pdfMark.js'
import { importCard } from '../importCard.js'
import { readCardFromPdf } from '../acblPdfImport.js'

const ROOT = path.resolve(import.meta.dirname, '../..')
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/src/cards/2-1-intermediate.json')))
const card = { name: 'Test card', card_data: raw.card_data || raw }

// A PDF ends after the card page unless a second page is asked for:
// smaller, quicker, and what a shared or printed card needs.
describe('the page after the card', () => {
  beforeAll(() => setAssetLoader({
    template: name => fs.readFileSync(path.join(ROOT, 'assets/templates', TEMPLATE_FILES[name])),
    font: () => fs.readFileSync(path.join(ROOT, 'assets/fonts', FONT_FILE)),
  }))

  it('leaves the Classic scoresheet out by default, with its fields and objects', async () => {
    // The card's conventions without a box need no notes page here
    const plain = structuredClone(card)
    plain.card_data.other_conventions = {}
    plain.card_data.competitive = { ...plain.card_data.competitive, lead_directing_double: { play: false } }
    const one = await renderAcblPdfBytes(plain, 'classic')
    const two = await renderAcblPdfBytes(plain, 'classic', { secondPage: 'acbl' })
    const [a, b] = await Promise.all([PDFDocument.load(one), PDFDocument.load(two)])
    expect(a.getPageCount()).toBe(1)
    expect(b.getPageCount()).toBe(2)
    expect(a.getForm().getFields().length).toBeLessThan(b.getForm().getFields().length)
    expect(one.length).toBeLessThan(two.length * 0.85)
  })

  it('writes no object that nothing refers to, and none that is missing', async () => {
    const pdf = await PDFDocument.load(await renderAcblPdfBytes(card, 'classic', { flatten: true }))
    for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
      const refs = String(obj?.dict ?? obj).match(/\d+ 0 R/g) || []
      for (const r of refs) expect(pdf.context.lookup(PDFRef.of(Number(r.split(' ')[0])))).toBeDefined()
    }
  })

  it('still carries the card, so a one-page PDF imports', async () => {
    const back = await importCard(await renderAcblPdfBytes(card, 'classic'))
    expect(back.card_data.notrump).toEqual(expect.objectContaining({ stayman: expect.anything() }))
  })

  it('refuses a second page it does not have', async () => {
    await expect(renderAcblPdfBytes(card, 'classic', { secondPage: 'teams' })).rejects.toThrow(/No second page/)
  })

  const noted = {
    name: 'Noted',
    card_data: {
      ...card.card_data,
      metadata: { partner_names: 'Rick – Pat' },
      notes: {
        notrump_notes: 'After 1NT–2♣–2♦, 2♥ is weak with both majors.',
        supplementary: '# Relays after 1♣\n1♦ = 0–7\n\n# Defence to Multi\nDouble = 13+ balanced',
      },
      other_agreements: [{ id: 'bidding_conventions/smolen', section: 'notrump', text: 'Smolen' }, { text: 'Lead the queen from KQ doubleton' }],
    },
  }

  it('adds notes pages after the card, on either template', async () => {
    for (const t of ['classic', 'new']) {
      const pdf = await PDFDocument.load(await renderAcblPdfBytes(noted, t, { secondPage: 'notes', flatten: true }))
      expect(pdf.getPageCount()).toBe(2)
      expect(pdf.getPage(1).getSize()).toEqual(pdf.getPage(0).getSize())
    }
  })

  it('gathers the notes under the spec\'s headings, supplementary pages last', () => {
    const { title, blocks } = notesPageContent(noted)
    expect(title).toBe('Notes: Rick – Pat')
    expect(blocks.map(b => b.heading)).toEqual(['Notrump openings', 'Other conventions', 'Supplementary notes'])
    // A convention named as its own text needs no label
    expect(blocks[0].items).toEqual([{ text: 'Smolen' }, { text: 'After 1NT–2♣–2♦, 2♥ is weak with both majors.', path: 'notes.notrump_notes' }])
    expect(blocks[1].items.map(i => i.text)).toEqual(['Lead the queen from KQ doubleton'])
    // Each item names the field it comes from, for the editor to open
    expect(blocks[2].items.map(({ path, ...i }) => i)).toEqual([
      { subheading: 'Relays after 1♣' }, { text: '1♦ = 0–7\n' },
      { subheading: 'Defence to Multi' }, { text: 'Double = 13+ balanced' },
    ])
  })

  it('repeats in full a value the card sets too small to read', () => {
    const long = { card_data: { two_level: { two_clubs: { notes: '2♦ waiting; 2♥ = 0-4 HCP, then 2♠ relays' } } } }
    const { blocks } = notesPageContent(long, { small: ['two_level.two_clubs.notes'] })
    const two = blocks.find(b => b.heading === 'Two-level openings')
    expect(two?.items).toEqual([{ label: '2♣: responses / rebids', text: '2♦ waiting; 2♥ = 0-4 HCP, then 2♠ relays', path: 'two_level.two_clubs.notes' }])
  })

  it('marks the card page and keeps the names clear of it', async () => {
    for (const t of ['classic', 'new']) {
      const pdf = await PDFDocument.load(await renderAcblPdfBytes(noted, t))
      const field = pdf.getForm().getTextField(t === 'new' ? 'Name.t.1' : 'NAMES')
      expect(field.getText()).toBe('Rick - Pat')
      expect(field.acroField.getWidgets()[0].getRectangle().width).toBeLessThan(190)
    }
    expect(MARK_TEXT).toBe('bridge-craftwork.com')
  })

  it('prints when the card was last saved, and nothing for a card never saved', async () => {
    const saved = { ...noted, updated_at: '2026-10-29T15:00:00Z' }
    expect(lastEditDate(saved)).toBe('Oct 29, 2026')
    expect(lastEditDate(noted)).toBe(null)
    for (const t of ['classic', 'new']) {
      const field = t === 'new' ? 'OV.t.1' : 'GENERAL APPROACH'
      const width = async c => (await PDFDocument.load(await renderAcblPdfBytes(c, t))).getForm().getTextField(field).acroField.getWidgets()[0].getRectangle().width
      expect(await width(saved)).toBeLessThan(await width(noted) - 30)
    }
  })
})

describe('the defense to 1NT on the PDF', () => {
  const card = { name: 'T', card_data: { competitive: { vs_1nt_strong_includes: 16, vs_1nt_weak: { system: 'natural' } } } }

  it.each(['classic', 'new'])('%s: prints where strong starts, and reads back unchanged', async template => {
    const bytes = await renderAcblPdfBytes(card, template, {})
    const form = (await PDFDocument.load(bytes)).getForm()
    const box = n => form.getTextField(n).getText()
    expect(template === 'classic' ? box('DEFENSE VS NOTRUMP') : box('V1NT.t.1')).toBe('Strong 16+')
    expect(template === 'classic' ? box('1') : box('V1NT.t.2')).toBe('Weak No 16: Natural')
    const back = await readCardFromPdf(bytes)
    expect(back.report.edits).toEqual([])
    expect(back.card_data.competitive.vs_1nt_strong_includes).toBe(16)
  })
})
