import { describe, it, expect } from 'vitest'
import { FIELDS, fieldType } from '../spec.js'

describe('fieldType: what kind of agreement a field records', () => {
  it('tells a convention from its details', () => {
    expect(fieldType('notrump.stayman.play')).toBe('convention')
    expect(fieldType('carding.smith_echo')).toBe('convention')
    expect(fieldType('competitive.vs_1nt_strong.system')).toBe('convention')
    expect(fieldType('notrump.stayman.forcing')).toBe('detail')
  })

  it('counts a point range, and its + or −, as a range, not a number or a yes/no', () => {
    expect(fieldType('notrump.one_nt.range_min')).toBe('range')
    expect(fieldType('notrump.one_nt.range_min_plus')).toBe('range')
    expect(fieldType('general.min_hcp_open')).toBe('range')
    expect(fieldType('two_level.two_hearts.min_length')).toBe('number')
  })

  it('sorts the rest into agreements, choices, leads and signals, and words', () => {
    expect(fieldType('notrump.one_nt.allow_5422')).toBe('agreement')
    expect(fieldType('major_openings.min_length_1st_2nd')).toBe('number')
    expect(fieldType('notrump.one_nt.five_card_major')).toBe('choice')
    expect(fieldType('carding.suits.standard_count')).toBe('play')
    expect(fieldType('leads.vs_suits.honors.lead_choice_kqx')).toBe('play')
    expect(fieldType('notes.general')).toBe('text')
  })

  it('gives every field a type', () => {
    for (const p of Object.keys(FIELDS)) expect(fieldType(p), p).toBeTruthy()
  })
})
