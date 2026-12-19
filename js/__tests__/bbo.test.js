import { describe, it, expect } from 'vitest'
import { checkCard } from '../checkCard.js'
import fs from 'fs'
import { isBboCard, importBboJson, exportBboCard, exportBboFile, isBboFile } from '../bbo.js'
import { importCards } from '../importCard.js'
import { field } from '../spec.js'
import { upgradeCardData } from '../migrate.js'

// A compact fixture modelled on a real BBO ACBL export
// (source: "bbo-acbl", cards[].fields with flat slot keys).
function bboFixture(fields = {}) {
  return {
    schema_version: '1.1',
    exported_at: '2026-06-26T15:42:58.334Z',
    source: 'bbo-acbl',
    cards: [
      {
        cc_key: 'ACBL/N/partner/123_kemistry/456',
        title: '2/1 Shirley-Rick',
        partner: 'lopina360',
        owner: 'lopina360',
        style: 'ACBL',
        fields
      }
    ]
  }
}

describe('isBboCard', () => {
  it('detects a card with source "bbo-acbl"', () => {
    expect(isBboCard({ source: 'bbo-acbl', cards: [] })).toBe(true)
  })

  it('detects a card with a cards[] array even without source', () => {
    expect(isBboCard({ cards: [{ fields: {} }] })).toBe(true)
  })

  it('rejects a bridgeodex card (settings block)', () => {
    expect(isBboCard({ settings: { overview: {} } })).toBe(false)
  })

  it('rejects null / non-objects', () => {
    expect(isBboCard(null)).toBe(false)
    expect(isBboCard('nope')).toBe(false)
    expect(isBboCard(42)).toBe(false)
  })
})

describe('importBboJson', () => {
  it('throws on empty / non-object input', () => {
    expect(() => importBboJson(null)).toThrow(/empty or not JSON/i)
  })

  it('throws when the cards array is empty', () => {
    expect(() => importBboJson({ source: 'bbo-acbl', cards: [] })).toThrow(/no cards/i)
  })

  it('uses the card title as the name and partner_names', () => {
    const { name, description, card_data } = importBboJson(bboFixture())
    expect(name).toBe('2/1 Shirley-Rick')
    expect(description).toMatch(/BBO/)
    expect(card_data.metadata.source).toBe('bbo')
    expect(card_data.metadata.partner_names).toBe('2/1 Shirley-Rick')
  })

  it('parses the leading integer out of range strings ("14+" -> 14)', () => {
    const { card_data } = importBboJson(bboFixture({
      '1NTMin1': '14+',
      '1NTMax1': '17',
      '2NTMin': '20',
      '2NTMax': '21'
    }))
    expect(card_data.notrump.one_nt.range_min).toBe(14)
    expect(card_data.notrump.one_nt.range_max).toBe(17)
    expect(card_data.notrump.two_nt.range_min).toBe(20)
    expect(card_data.notrump.two_nt.range_max).toBe(21)
  })

  it('maps 1NT responses and system-on, normalizing suit shorthand', () => {
    const { card_data } = importBboJson(bboFixture({
      '1NSysOn': 'X or 2C',
      '1N3C': 'puppet stayman',
      '1N3D': '55 mm GF',
      '1N2S': 'Range ask or clubs',
      '1N2N': 'to diamonds'
    }))
    expect(card_data.notrump.one_nt.sys_on_vs).toBe('X or 2♣')
    expect(card_data.notrump.responses['3c']).toBe('puppet stayman')
    expect(card_data.notrump.responses['3d']).toBe('55 mm GF')
    expect(card_data.notrump.responses['2s_other']).toBe('Range ask or clubs')
    expect(card_data.notrump.responses['2nt_other']).toBe('to diamonds')
  })

  it('keeps the 2C minimum as a raw string but parses weak-two HCP as numbers', () => {
    const { card_data } = importBboJson(bboFixture({
      '2CMin': '22',
      '2DMin': '6',
      '2DMax': '11',
      '2DOther1': 'Rule of 2-3-4',
      '2DOther2': 'Raise=NF, Ogust'
    }))
    expect(card_data.two_level.two_clubs.min_hcp_str).toBe('22')
    expect(card_data.two_level.two_diamonds.min_hcp).toBe(6)
    expect(card_data.two_level.two_diamonds.max_hcp).toBe(11)
    expect(card_data.two_level.two_diamonds.description).toBe('Rule of 2-3-4')
    expect(card_data.two_level.two_diamonds.notes).toBe('Raise=NF, Ogust')
  })

  it('maps overcall + NT-overcall ranges and defense vs 1NT', () => {
    const { card_data } = importBboJson(bboFixture({
      ocallMin: '6',
      ocallMax: '16',
      '1NOcallDMin': '15',
      '1NOcallDMax': '18',
      vs1NT2C1: 'I suited',
      vs1NTDbl1: 'Penalty'
    }))
    expect(card_data.overcalls.one_level_min).toBe(6)
    expect(card_data.overcalls.one_level_max).toBe(16)
    expect(card_data.nt_overcalls.direct.range_min).toBe(15)
    expect(card_data.nt_overcalls.direct.range_max).toBe(18)
    expect(card_data.competitive.vs_1nt_strong['2c']).toBe('I suited')
    expect(card_data.competitive.vs_1nt_strong.dbl).toBe('Penalty')
  })

  it('spreads the 2C describe/response Other slots across separate lines', () => {
    const { card_data: c } = importBboJson(bboFixture({
      '2COther1': 'Or 9+ tricks',
      '2COther4': '2H bust',
      '2COther5': 'Kokish Relay',
      '2COther6': 'Parrish Relay'
    }))
    const tc = c.two_level.two_clubs
    expect(tc.description).toBe('Or 9+ tricks')          // DESCRIBE line 1
    expect(tc.notes).toMatch(/bust/)                     // RESPONSES line 1
    expect(tc.continuation_response).toBe('Kokish Relay') // RESPONSES line 2
    expect(tc.continuation_describe).toBe('Parrish Relay') // spills to DESCRIBE line 2
  })

  it('joins multiple "Other" slots into a single newline-separated note', () => {
    const { card_data } = importBboJson(bboFixture({
      '1NOther1': 'xfer on over 2 level',
      '1NOther2': 'Stolen bid'
    }))
    expect(card_data.notes.notrump_notes).toBe('xfer on over 2 level\nStolen bid')
  })

  it('maps special-doubles "thru" levels and slam/NT-overcall conv lines', () => {
    const { card_data: c } = importBboJson(bboFixture({
      dblOther2: '4!H', dblOther3: '3!S', dblOther4: '2!H', dblOther5: 'snapdragon',
      '1NOcallOther1': 'direct conv', '1NOcallOther2': '19-21 in balancing seat',
      slamOther1: 'RKC 1430', slamOther2: 'Std Gerber'
    }))
    expect(c.doubles.negative.through).toBe('4♥')
    expect(c.doubles.responsive.through).toBe('3♠')
    expect(c.doubles.support.through).toBe('2♥')
    expect(c.doubles.notes).toBe('snapdragon')
    expect(c.nt_overcalls.direct.conv_text).toBe('direct conv')
    expect(c.nt_overcalls.balance.conv_text).toBe('19-21 in balancing seat')
    expect(c.slam.control_bids).toBe('RKC 1430')
    expect(c.slam.vs_interference).toBe('Std Gerber')
  })

  it('normalizes suit shorthand in free text (vsPreTOThru "4H" -> "4♥")', () => {
    const { card_data } = importBboJson(bboFixture({ vsPreTOThru: '4H' }))
    expect(card_data.vs_preempts.takeout_double_thru).toBe('4♥')
  })

  it('prefers fields.names for the partnership name', () => {
    const fx = bboFixture()
    fx.cards[0].fields.names = 'Rick and Art'
    expect(importBboJson(fx).card_data.metadata.partner_names).toBe('Rick and Art')
  })

  it('applies convention checkboxes from the conventions object', () => {
    const fx = bboFixture({})
    fx.cards[0].conventions = {
      '1NStayman': 'y',
      '1N2DTrans': 'y',
      '1NTexas': 'y',
      'major2NTRaise': 'y',
      'majorSplinter': 'y',
      '1430': 'y',
      '2CStrong': 'y',
      'NMF': 'y'
    }
    const { card_data: c } = importBboJson(fx)
    expect(c.notrump.stayman.forcing).toBe(true)
    expect(c.schema_version).toBe('2.0')
    expect(c.notrump.jacoby_transfers.play).toBe(true)
    expect(c.notrump.texas.play).toBe(true)
    expect(c.major_openings.jacoby_2nt.play).toBe(true)
    expect(c.major_openings.splinters.play).toBe(true)
    expect(c.slam.rkcb).toEqual({ play: true, style: '1430' })
    expect(c.two_level.two_clubs.meaning).toBe('strong')
    expect(c.other_conventions.new_minor_forcing.play).toBe(true)
  })

  it('expands Drury and min-length convention keys', () => {
    const fx = bboFixture({})
    fx.cards[0].conventions = { druryRev: 'y', 'major12-5': 'y', minorC3: 'y', minorD3: 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.major_openings.drury.play).toBe(true)
    expect(c.major_openings.drury.reverse).toBe(true)
    expect(c.major_openings.min_length_1st_2nd).toBe(5)
    expect(c.minor_openings.one_club.min_length).toBe(3)
    expect(c.minor_openings.one_diamond.min_length).toBe(3)
  })

  it('maps lead-circle choices to lead_choice_* positions', () => {
    const fx = bboFixture({})
    fx.cards[0].leads = { 'ls-akx-a': 'y', 'ln-xxxx-3': 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.leads.vs_suits.honors.lead_choice_akx).toBe(1)   // 'a' is 1st in "akx"
    expect(c.leads.vs_nt.length.lead_choice_xxxx).toBe(3)     // bare digit position
  })

  it('reads two circles in one holding as a list, and writes both back', () => {
    const fx = bboFixture({})
    fx.cards[0].leads = { 'ls-akx-a': 'y', 'ls-akx-k': 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.leads.vs_suits.honors.lead_choice_akx).toEqual([1, 2])
    expect(exportBboCard(c).leads).toEqual({ 'ls-akx-a': 'y', 'ls-akx-k': 'y' })
    c.leads.vs_suits.honors.lead_choice_akx = 2
    expect(exportBboCard(c).leads).toEqual({ 'ls-akx-k': 'y' })
    c.leads.vs_suits.honors.lead_choice_akx = [2, 1]
    c.leads.vs_nt = { honors: { lead_choice_akxx: [1, 2] } }
    expect(exportBboCard(c).leads).toEqual({ 'ls-akx-a': 'y', 'ls-akx-k': 'y', 'ln-akjx-a': 'y', 'ln-akjx-k': 'y' })
  })

  it('reads a small card as x1, x2… and files Hxx with the lengths, as the spec does', () => {
    const fx = bboFixture({})
    fx.cards[0].leads = { 'ls-xx-x1': 'y', 'ln-hxx-x2': 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.leads.vs_suits.length.lead_choice_xx).toBe(1)
    expect(c.leads.vs_nt.length.lead_choice_hxx).toBe(3)
  })

  it('reads BBO\'s 10 as the spec\'s T, counting positions in cards', () => {
    const fx = bboFixture({})
    fx.cards[0].leads = { 'ls-kj10x-10': 'y', 'ln-a1098-8': 'y', 'ln-akjx-x': 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.leads.vs_suits.honors.lead_choice_kjtx).toBe(3)
    expect(c.leads.vs_nt.honors.lead_choice_at98).toBe(4)
    expect(c.leads.vs_nt.honors.lead_choice_akjx).toBe(4)
  })

  it('writes the small card of an honour holding as x, and BBO\'s 10s, for a card made in the editor', () => {
    const { card_data: c } = importBboJson(bboFixture({}))
    c.leads = { vs_suits: { honors: { lead_choice_akx: 3, lead_choice_kjtx: 3 } }, vs_nt: { length: { lead_choice_xxx: 2 } } }
    expect(exportBboCard(c).leads).toEqual({ 'ls-akx-x': 'y', 'ls-kj10x-10': 'y', 'ln-xxx-x2': 'y' })
  })

  it('writes a lead BBO\'s card has no row for on the Other Leads line, after its own words', () => {
    const { card_data: c } = importBboJson(bboFixture({}))
    c.leads = { vs_nt: { honors: { lead_choice_kt9x: 3 } }, vs_suits: { honors: { lead_choice_kt9x: 2 } } }
    c.notes = { ...(c.notes || {}), leads_notes: 'Jack denies' }
    const out = exportBboCard(c)
    expect(out.leads).toEqual({ 'ls-k109x-10': 'y' })
    expect(out.fields.leadsOther).toBe('Jack denies; vs NT K109x: 9')
    const back = importBboJson({ cards: [out] }).card_data
    expect(back.leads.vs_nt.honors.lead_choice_kt9x).toBe(3)
    expect(back.notes.leads_notes).toBe('Jack denies')
  })

  it('writes the vs NT lead note on the Other Leads line, and reads it back', () => {
    const { card_data: c } = importBboJson(bboFixture({}))
    const trip = (leads, leads_notes) => {
      const out = exportBboCard({ ...c, leads, notes: { leads_notes } })
      return { line: out.fields.leadsOther, back: importBboJson({ cards: [out] }).card_data }
    }
    const note = trip({ vs_nt: { length: { attitude_text: 'K for count, A for attitude' } } })
    expect(note.line).toBe('Leads vs NT: K for count, A for attitude')
    expect(note.back.leads.vs_nt.length.attitude_text).toBe('K for count, A for attitude')
    expect(note.back.notes?.leads_notes).toBeUndefined()

    // With the card's own words, a lead with no row, and a semicolon in the note
    const all = trip({ vs_nt: { length: { attitude_text: 'K count; A attitude' }, honors: { lead_choice_kt9x: 3 } } }, 'Jack denies')
    expect(all.line).toBe('Jack denies; Leads vs NT: K count; A attitude; vs NT K109x: 9')
    expect(all.back.leads.vs_nt.length.attitude_text).toBe('K count; A attitude')
    expect(all.back.leads.vs_nt.honors.lead_choice_kt9x).toBe(3)
    expect(all.back.notes.leads_notes).toBe('Jack denies')
  })

  it('rewrites the Other Leads line when a note or lead on it changes, and leaves it alone otherwise', () => {
    const line = 'Jack denies ;Leads vs NT: A attitude; vs NT K109x: 9'
    const { card_data: c } = importBboJson(bboFixture({ leadsOther: line }))
    expect(exportBboCard(c).fields.leadsOther).toBe(line)
    c.leads.vs_nt.length.attitude_text = 'K count'
    expect(exportBboCard(c).fields.leadsOther).toBe('Jack denies; Leads vs NT: K count; vs NT K109x: 9')
    delete c.leads.vs_nt.length.attitude_text
    delete c.leads.vs_nt.honors.lead_choice_kt9x
    expect(exportBboCard(c).fields.leadsOther).toBe('Jack denies')
    delete c.notes.leads_notes
    expect(exportBboCard(c).fields.leadsOther).toBeUndefined()
  })

  it('maps the Drury boxes by the words printed on them, not their swapped ids', () => {
    const fx = bboFixture({})
    fx.cards[0].conventions = { druryFit: 'y' }
    expect(importBboJson(fx).card_data.major_openings.drury).toEqual({ play: true, two_d: true })
    fx.cards[0].conventions = { drury2Way: 'y' }
    expect(importBboJson(fx).card_data.major_openings.drury).toEqual({ play: true, fit: true })
  })

  it('ticks a length box for the editor\'s "5" as for the import\'s 5', () => {
    const { card_data: c } = importBboJson(bboFixture({}))
    c.major_openings = { min_length_1st_2nd: '5' }
    expect(exportBboCard(c).conventions['major12-5']).toBe('y')
  })

  it('reads 2♣ "Other" as natural, and ticks it for natural or conventional', () => {
    const fx = bboFixture({})
    fx.cards[0].conventions = { '2COther': 'y' }
    const { card_data: c } = importBboJson(fx)
    expect(c.two_level.two_clubs.meaning).toBe('natural')
    c.two_level.two_clubs.meaning = 'conventional'
    expect(exportBboCard(c).conventions['2COther']).toBe('y')
    c.two_level.two_clubs.meaning = 'strong'
    expect(exportBboCard(c).conventions).toMatchObject({ '2CStrong': 'y' })
    expect(exportBboCard(c).conventions['2COther']).toBeUndefined()
  })

  it('keeps a + or - on a notrump range', () => {
    const { card_data: c } = importBboJson(bboFixture({ '1NTMin1': '14+', '1NTMax1': '17-' }))
    expect(c.notrump.one_nt).toMatchObject({ range_min: 14, range_min_plus: true, range_max: 17, range_max_minus: true })
  })

  it('routes the OTHER-section text slots to their distinct lines', () => {
    const { card_data: c } = importBboJson(bboFixture({
      other2: '1m,2M conv',
      other4: 'Kokish game tries, western cue',
      other5: 'xyz, spiral'
    }))
    expect(c.other_conventions.weak_jump_shifts_notes).toBe('1m,2M conv')
    expect(c.other_conventions.notes_line_1).toBe('Kokish game tries, western cue')
    expect(c.other_conventions.notes_line_2).toBe('xyz, spiral')
  })

  it('maps the weak-1NT column of the defense-vs-1NT table', () => {
    const { card_data: c } = importBboJson(bboFixture({
      vs1NTHead1: 'Strong 1NT',
      vs1NTHead2: 'Weak 1NT',
      vs1NT2C2: 'Same'
    }))
    expect(c.competitive.vs_1nt_strong.system).toBe('Strong 1NT')
    expect(c.competitive.vs_1nt_weak.system).toBe('Weak 1NT')
    expect(c.competitive.vs_1nt_weak['2c']).toBe('Same')
  })

  it('preserves the raw blob and prunes empty sections', () => {
    const { card_data } = importBboJson(bboFixture({ '1NTMin1': '15' }))
    expect(card_data._bbo_raw).toBeTruthy()
    expect(card_data._bbo_raw.title).toBe('2/1 Shirley-Rick')
    // No doubles fields in this fixture → the doubles section is pruned away.
    expect(card_data.doubles).toBeUndefined()
  })
})

// A card as BBO's cc_fetch.php returns it (the extension's
// tests/fixtures/cc_fetch_sample.xml), with a slot and a box no map covers.
function bmw() {
  return {
    schema_version: '1.1',
    exported_at: '2026-06-26T15:42:58.334Z',
    source: 'bbo-acbl',
    cards: [{
      cc_key: 'ACBL/N/kemistry/1399129902_4125_aam135/1399129902',
      title: 'BMW', partner: 'aam135', owner: 'kemistry', stock: false, default: false, style: 'ACBL',
      fields: {
        names: 'Rick and Art', approach: '2/1 Game forcing', majorOther1: 'Bergen Raises',
        major3NTMin: '13', major3NTMax: '15', '1NTMin1': '15', '1NTMax1': '17',
        slamOther1: 'RKC 1430 & specific kings', vsPreTOThru: 'thru 4!H', someNewSlot: 'kept',
      },
      conventions: { 'major12-5': 'y', '2CStrong': 'y', '1NStayman': 'y', someNewBox: 'y' },
      leads: { 'ls-xx-x1': 'y', 'ln-akjx-k': 'y' },
    }],
  }
}

const dense = () => JSON.parse(fs.readFileSync(new URL('./fixtures/dense-convention-card.json', import.meta.url))).card_data

describe('exportBboCard', () => {
  it('reads one card as the extension takes it out of BBO, and gives it back as it came', () => {
    const one = bmw().cards[0]
    expect(exportBboCard(importBboJson(one).card_data)).toEqual(one)
  })

  it('gives back a card from the extension\'s earlier file as it came', () => {
    const input = bmw()
    const { card_data } = importBboJson(input)
    expect(exportBboCard(card_data)).toEqual(input.cards[0])
  })

  it('writes the slots, boxes and circles whose fields changed', () => {
    const { card_data: c } = importBboJson(bmw())
    c.notrump.one_nt.range_min = 14
    c.notrump.one_nt.range_min_plus = true
    delete c.notrump.stayman.forcing
    c.notrump.smolen = { play: true }
    c.general.system = '2/1, 1♥-1NT forcing'
    c.leads.vs_suits.length.lead_choice_xx = 2
    const card = exportBboCard(c)
    expect(card.fields).toMatchObject({ '1NTMin1': '14+', '1NTMax1': '17', approach: '2/1, 1!H-1NT forcing', vsPreTOThru: 'thru 4!H' })
    expect(card.conventions['1NStayman']).toBeUndefined()
    expect(card.conventions).toMatchObject({ '1NSmolen': 'y', someNewBox: 'y', '2CStrong': 'y' })
    expect(card.leads).toEqual({ 'ls-xx-x2': 'y', 'ln-akjx-k': 'y' })
  })

  it('names the card on BBO by the title given, and writes changed partner names', () => {
    const { card_data: c } = importBboJson(bmw())
    c.metadata.partner_names = 'Rick and Dan'
    const card = exportBboCard(c, { name: 'BMW 2' })
    expect(card).toMatchObject({ title: 'BMW 2', cc_key: 'ACBL/N/kemistry/1399129902_4125_aam135/1399129902' })
    expect(card.fields.names).toBe('Rick and Dan')
  })

  it('ticks every BBO box a card field stands for (a 1.x card: upgraded first)', () => {
    const card = exportBboCard({
      major_openings: { min_length_1st_2nd: 5, drury: { play: true, reverse: true } },
      notrump: { transfers: { jacoby: true } },
      two_level: { two_clubs: { meaning: 'strong' } },
    })
    expect(card.conventions).toEqual({
      'major12-5': 'y', drury: 'y', druryRev: 'y', '1N2DTrans': 'y', '1N2HTrans': 'y', '2CStrong': 'y',
    })
    expect(exportBboCard({ schema_version: '1.0', slam: { blackwood: { rkcb_0314: true } } }).conventions).toEqual({ rkc: 'y' })
    expect(exportBboCard({ schema_version: '2.0', slam: { rkcb: { play: true, style: '1430' } } }).conventions).toEqual({ 1430: 'y' })
    expect(card.style).toBe('ACBL')
  })

  it('spreads the 2♣ lines back over the DESCRIBE and RESPONSES slots', () => {
    const { card_data: c } = importBboJson(bboFixture({ '2COther1': 'a', '2COther2': 'b', '2COther3': 'c', '2COther4': 'd', '2COther5': 'e' }))
    c.two_level.two_clubs.notes = 'D'
    const fields = exportBboCard(c).fields
    expect(fields).toMatchObject({ '2COther1': 'a', '2COther2': 'b', '2COther3': 'c', '2COther4': 'D', '2COther5': 'e' })
  })

  it('exports a card made elsewhere, which reads back the same where BBO has room', () => {
    // A saved 1.0 card: it exports as its upgrade, and reads back as that.
    const card = upgradeCardData(dense())
    const back = importBboJson(exportBboCard(card, { name: 'Dense' })).card_data
    const flat = (o, p = '', out = {}) => {
      for (const [k, v] of Object.entries(o || {})) {
        if (k.startsWith('_') || k === 'metadata') continue
        const q = p ? `${p}.${k}` : k
        if (v && typeof v === 'object') flat(v, q, out)
        else if (v != null && v !== '') out[field(q)?.path ?? q] = v
      }
      return out
    }
    const before = flat(card)
    const after = flat(back)
    expect(Object.keys(after).length).toBeGreaterThan(100)
    // BBO has five lines for notrump notes and two for major notes; the rest
    // are joined onto the last line.
    // BBO's card is the Classic, which has AKJx where the New card has AKxx.
    const akxx = 'leads.vs_nt.honors.lead_choice_akxx', akjx = 'leads.vs_nt.honors.lead_choice_akjx'
    const roomy = Object.keys(after).filter(p => !['notes.notrump_notes', 'notes.major_notes', akjx].includes(p))
    expect(roomy.filter(p => after[p] !== before[p])).toEqual([])
    expect(after[akjx]).toEqual(before[akxx])
    expect(after['notes.major_notes'].split('\n')).toHaveLength(2)
  })
})

describe('exportBboCard and the extension’s saved date', () => {
  const card = {
    title: 'Dated',
    fields: { approach: '2/1', '1NTMin1': '15', '1NTMax1': '17', bbccSaved: '1793640000' },
    conventions: { '1NStayman': 'y' },
    leads: {},
  }
  const imported = () => importBboJson({ cards: [card] }).card_data

  it('keeps the date of a card that has not changed', () => {
    expect(exportBboCard(imported()).fields.bbccSaved).toBe('1793640000')
  })

  it('drops the date when a field changes', () => {
    const data = imported()
    data.general.system = 'Precision'
    const out = exportBboCard(data)
    expect(out.fields.approach).toBe('Precision')
    expect(out.fields.bbccSaved).toBeUndefined()
  })

  it('drops the date when a number changes', () => {
    const data = imported()
    data.notrump.one_nt.range_min = 14
    expect(exportBboCard(data).fields.bbccSaved).toBeUndefined()
  })

  it('drops the date when a box changes', () => {
    const data = imported()
    data.notrump.stayman.forcing = false
    const out = exportBboCard(data)
    expect(out.conventions['1NStayman']).toBeUndefined()
    expect(out.fields.bbccSaved).toBeUndefined()
  })

  // The boxes of real cards, whose fields can't say which were ticked
  const ticked = conventions => importBboJson({ cards: [{ ...card, conventions }] }).card_data

  it.each([
    ['Reverse Drury without the Drury box', { druryRev: 'y' }],
    ['Fit and 2-Way Drury without the Drury box', { druryFit: 'y', drury2Way: 'y' }],
    ['two preempt styles', { preS: 'y', preL: 'y' }],
  ])('gives back %s as they came, date and all', (_, conventions) => {
    const out = exportBboCard(ticked(conventions))
    expect(out.conventions).toEqual(conventions)
    expect(out.fields.bbccSaved).toBe('1793640000')
  })

  it('still says a shared field when another box on it changes', () => {
    const data = ticked({ druryRev: 'y' })
    data.major_openings.drury.reverse = false
    const out = exportBboCard(data)
    expect(out.conventions).toEqual({ drury: 'y' })
    expect(out.fields.bbccSaved).toBeUndefined()
  })

  it('moves a preempt style off both of its boxes', () => {
    const data = ticked({ preS: 'y', preL: 'y' })
    data.preempts.three_level_style = 'very_light'
    expect(exportBboCard(data).conventions).toEqual({ preVL: 'y' })
  })

  it('has no date to keep on a card without one', () => {
    const { bbccSaved, ...fields } = card.fields
    expect(exportBboCard(importBboJson({ cards: [{ ...card, fields }] }).card_data).fields.bbccSaved).toBeUndefined()
  })
})

describe('exportBboFile', () => {
  const card = { title: 'Ours', cc_key: 'k1', owner: 'pat', fields: { approach: '2/1', bbccSaved: '100' }, conventions: { '1NStayman': 'y' }, leads: {} }
  const WHEN = '2026-11-02T10:00:00.000Z'

  it('writes the file the extension writes: an envelope and a list of BBO cards', () => {
    const file = exportBboFile({ name: 'Ours', card_data: importBboJson({ cards: [card] }).card_data }, WHEN)
    expect(file).toMatchObject({ schema_version: '1.1', exported_at: WHEN })
    expect(isBboFile(file)).toBe(true)
    expect(file.cards).toHaveLength(1)
    expect(file.cards[0]).toMatchObject({ title: 'Ours', cc_key: 'k1', owner: 'pat', style: 'ACBL', fields: card.fields, conventions: card.conventions })
  })

  it('names the card by its name here, so a rename goes with it', () => {
    const file = exportBboFile({ name: 'Renamed', card_data: importBboJson({ cards: [card] }).card_data }, WHEN)
    expect(file.cards[0].title).toBe('Renamed')
  })

  it('writes a card made here, which BBO has no key for', () => {
    const file = exportBboFile({ name: 'New', card_data: { general: { system: '2/1' }, notrump: { stayman: { forcing: true } } } }, WHEN)
    const [out] = file.cards
    expect(out).toMatchObject({ title: 'New', style: 'ACBL', fields: { approach: '2/1' }, conventions: { '1NStayman': 'y' } })
    expect(out.cc_key).toBeUndefined()
  })

  it('reads back through importCard', async () => {
    const file = exportBboFile({ name: 'Ours', card_data: importBboJson({ cards: [card] }).card_data }, WHEN)
    const [read] = await importCards(JSON.stringify(file))
    expect(read).toMatchObject({ format: 'bbo', name: 'Ours' })
    expect(read.card_data.general.system).toBe('2/1')
  })
})

describe('the headings of the defense to 1NT', () => {
  const read = fields => importBboJson({ source: 'bbo-acbl', cards: [{ title: 'T', fields, conventions: {}, leads: {} }] }).card_data
  const NATURAL_WEAK = { vs1NT2C2: 'Clubs', vs1NT2D2: 'Diamonds', vs1NT2H2: 'Hearts', vs1NT2S2: 'Spades', vs1NTDbl2: 'Pen and OFF' }

  it('reads where strong starts, not as a defense', () => {
    const c = read({ vs1NTHead1: 'Strong 16+', vs1NTHead2: 'Weak No 16', vs1NT2C1: 'C + Major', ...NATURAL_WEAK })
    expect(c.competitive.vs_1nt_strong_includes).toBe(16)
    expect(c.competitive.vs_1nt_strong.system).toBeUndefined()
    expect(c.competitive.vs_1nt_weak.system).toBe('Natural')
    expect(checkCard({ card_data: c }).diagnostics.filter(d => d.severity === 'error')).toEqual([])
  })

  it('keeps a defense named beside it', () => {
    const c = read({ vs1NTHead1: 'Strong 16+ (Meckwell)' })
    expect(c.competitive.vs_1nt_strong_includes).toBe(16)
    expect(c.competitive.vs_1nt_strong.system).toBe('Meckwell')
    const whole = read({ vs1NTHead1: 'Strong 14+ (Meckwell)' })
    expect(whole.competitive.vs_1nt_strong.system).toBe('Strong 14+ (Meckwell)')
  })

  it.each(['strong', 'weak', '(STRONG)', '(WEAK)', 'strong/weak', 'Strong 1NT'])('%s is a label: kept, with no check error', head => {
    const c = read({ vs1NTHead1: head })
    expect(c.competitive.vs_1nt_strong.system).toBe(head)
    expect(c.competitive.vs_1nt_strong_includes).toBeUndefined()
    expect(checkCard({ card_data: c }).diagnostics.filter(d => d.severity === 'error')).toEqual([])
  })

  it('calls a column natural only when its bids are their own suits', () => {
    expect(read({ vs1NTHead2: 'weak', vs1NT2C2: 'natural' }).competitive.vs_1nt_weak.system).toBe('Natural')
    expect(read({ vs1NT2C1: '!Cs', vs1NT2H1: '!Hs' }).competitive.vs_1nt_strong.system).toBe('Natural')
    expect(read({ vs1NTHead2: 'Weak 1NT', vs1NT2C2: 'Same' }).competitive.vs_1nt_weak.system).toBe('Weak 1NT')
    expect(read({ vs1NTHead1: 'Meckwell', vs1NT2H1: 'Hearts' }).competitive.vs_1nt_strong.system).toBe('Meckwell')
    expect(read({ vs1NT2D1: 'Majors' }).competitive?.vs_1nt_strong?.system).toBeUndefined()
  })

  it('names Meckwell only when the column spells out all of it', () => {
    const meckwell = n => ({ [`vs1NTDbl${n}`]: '1m or H + S', [`vs1NT2C${n}`]: 'C + Major', [`vs1NT2D${n}`]: 'D + Major', [`vs1NT2H${n}`]: 'Hearts', [`vs1NT2S${n}`]: 'Spades' })
    expect(read({ vs1NTHead1: 'Strong 16+', ...meckwell(1) }).competitive.vs_1nt_strong.system).toBe('Meckwell')
    expect(read({ vs1NTHead1: 'Strong 1NT', ...meckwell(1), vs1NTDbl1: 'Minor or H+S', vs1NT2C1: 'C.+ major' }).competitive.vs_1nt_strong.system).toBe('Meckwell')
    expect(read({ vs1NTHead1: 'Strong 1NT', ...meckwell(1), vs1NTDbl1: 'Multiple' }).competitive.vs_1nt_strong.system).toBe('Strong 1NT')
    expect(read({ vs1NTHead1: 'Suction', ...meckwell(1) }).competitive.vs_1nt_strong.system).toBe('Suction')
  })

  it('goes back to BBO in its own words, and in new words when changed', () => {
    const c = read({ vs1NTHead1: 'Strong 16+', vs1NTHead2: 'Weak No 16', ...NATURAL_WEAK })
    expect(exportBboCard(c).fields).toMatchObject({ vs1NTHead1: 'Strong 16+', vs1NTHead2: 'Weak No 16' })
    c.competitive.vs_1nt_strong_includes = 15
    expect(exportBboCard(c).fields).toMatchObject({ vs1NTHead1: 'Strong 15+', vs1NTHead2: 'Weak No 15 (Natural)' })
  })
})

describe('exportBboCard: a card made in the editor', () => {
  // As the editor writes them (schema 3): a defense with no name, notes in
  // each section, the AK of AKxx led against notrump
  const card = upgradeCardData({
    schema_version: '3.1',
    conventions: { 'bidding_conventions/inverted_minors': {}, 'competitive_bidding/lebensohl': {} },
    settings: {
      notrump: { notes: '2♣-2♦-4♥: 4♥+6♠', one_nt: { sys_on_vs: 'Dbl, 2♣️' }, two_nt: { notes: '3NT: 4♥+5♠' }, lebensohl: { description: 'fast denies' } },
      two_level: { two_clubs: { meaning: 'very_strong' } },
      competitive: {
        vs_1nt_strong: { system: 'other', dbl: 'relay to 2C', other: '2N: mm' },
        vs_1nt_weak: { system: 'other', dbl: 'penalty', other: 'Dbl: C or D or MM' },
      },
      leads: { vs_nt: { honors: { lead_choice_akxx: [1, 2] } } },
    },
  })
  const out = exportBboCard(card, { name: 'Editor' })

  it('writes each section\'s notes on its own lines', () => {
    expect(out.fields).toMatchObject({ '1NOther1': '2!C-2!D-4!H: 4!H+6!S', '2NOther': '3NT: 4!H+5!S', '1NSysOn': 'Dbl, 2!C' })
  })

  it('heads a defense with no name by its side, and writes each column\'s Other', () => {
    expect(out.fields).toMatchObject({ vs1NTHead1: 'Strong', vs1NTHead2: 'Weak', vs1NTOther1: '2N: mm', vs1NTOther2: 'Dbl: C or D or MM' })
  })

  it('leaves off the "denies" BBO prints after Lebensohl\'s slot, and reads it back', () => {
    expect(out.fields['1NLebDenies']).toBe('fast')
    expect(importBboJson({ cards: [out] }).card_data.notrump.lebensohl.description).toBe('fast denies')
  })

  it('ticks the boxes as the Classic prints them', () => {
    expect(out.conventions).toMatchObject({ minorSingleRaise: 'y', '2CStrong': 'y' })
  })

  it('circles AKxx against notrump where the Classic prints it, on AKJx', () => {
    expect(out.leads).toMatchObject({ 'ln-akjx-a': 'y', 'ln-akjx-k': 'y' })
    expect(out.leads['ln-akxx-a']).toBeUndefined()
  })
})
