import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { upgradeCardData, upgradeCard, migrateCardData, needsUpgrade, CARD_SCHEMA_VERSION } from '../migrate.js'
import { field } from '../spec.js'
import PACK from '../../spec/pack.json' with { type: 'json' }

// The pack's schema 1 to 2 migration (its migrations/1-to-2.toml).
const MIGRATION = PACK.migrations['1-to-2']

// The same cases the crate checks (crates/bridge-card/tests/migrations.rs),
// so the two readers of spec/migrations/ agree.
const ROOT = path.resolve(__dirname, '../..')
const CASES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/migrations/1-to-2.cases.json'), 'utf8')).cases
const SEED = JSON.parse(fs.readFileSync(path.join(ROOT, 'crates/bridge-card/tests/fixtures/21_intermediate_card.json'), 'utf8'))

describe('upgrading a card from schema 1.x', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const before = JSON.stringify(c.before)
      expect(migrateCardData(c.before)).toEqual(c.after)
      // The card given is not changed.
      expect(JSON.stringify(c.before)).toBe(before)
    })
  }

  it('upgrades once: the result needs no upgrade, and comes back as it is', () => {
    const once = upgradeCardData(SEED)
    expect(once.schema_version).toBe(CARD_SCHEMA_VERSION)
    expect(needsUpgrade(once)).toBe(false)
    expect(upgradeCardData(once)).toBe(once)
    expect(Object.keys(once)[0]).toBe('schema_version')
  })

  it('upgrades a record, and leaves what is not a card alone', () => {
    const record = { name: 'Seed', card_data: SEED }
    expect(upgradeCard(record).card_data).toEqual(upgradeCardData(SEED))
    expect(upgradeCard(record).name).toBe('Seed')
    const current = { name: 'x', card_data: upgradeCardData(SEED) }
    expect(upgradeCard(current)).toBe(current)
    expect(upgradeCardData(null)).toBe(null)
    expect(upgradeCardData([1])).toEqual([1])
    expect(upgradeCard(null)).toBe(null)
  })

  it('leaves nothing at a path the spec no longer has', () => {
    const leaves = (o, p = '', out = []) => {
      for (const [k, v] of Object.entries(o)) {
        const q = p ? `${p}.${k}` : k
        if (v && typeof v === 'object' && !Array.isArray(v)) leaves(v, q, out)
        else out.push(q)
      }
      return out
    }
    const card = upgradeCardData(SEED)
    const stale = leaves(card).filter(p => !field(p) && !/^(schema_version|format|metadata\.|conventions_list|other_agreements)/.test(p) && !p.endsWith('.skill_path'))
    expect(stale).toEqual([])
  })

  it('writes only fields, and takes off only paths that are no longer fields', () => {
    const written = [
      ...Object.values(MIGRATION.rename),
      ...MIGRATION.split.flatMap(s => [s.play, s.style]),
      ...MIGRATION.select.flatMap(s => [s.play, s.style]),
      ...MIGRATION.any.map(a => a.set),
    ]
    const taken = [
      ...Object.keys(MIGRATION.rename),
      ...MIGRATION.split.map(s => s.from),
      ...MIGRATION.select.flatMap(s => s.options.map(o => o.box)),
    ]
    expect(written.filter(p => field(p)?.path !== p)).toEqual([])
    expect(taken.filter(p => field(p))).toEqual([])
  })
})

// Schema 3's minor steps rename settings (the pack's migrations/3.0-to-3.1.toml).
describe('a setting renamed in schema 3.1', () => {
  const OLD = 'major_openings.bergen_raises_notes'
  const NEW = 'major_openings.other_responses'
  const text = '1M–3m shows 6+ cards, invitational'

  it('is in the pack, from a name that is no longer a setting to one that is', () => {
    expect(PACK.migrations['3.0-to-3.1'].rename[OLD]).toBe(NEW)
    expect(field(OLD)).toBeFalsy()
    expect(field(NEW)?.path).toBe(NEW)
  })

  it('moves the value of a card saved in 3.0', () => {
    const card = { schema_version: '3.0', conventions: {}, settings: { major_openings: { bergen_raises_notes: text, notes: 'n' } } }
    const out = upgradeCardData(card)
    expect(out.major_openings).toEqual({ other_responses: text, notes: 'n' })
    expect(card.settings.major_openings.bergen_raises_notes).toBe(text)
  })

  it('moves the value of a card in the working form or an older schema', () => {
    for (const v of ['2.0', '1.0']) {
      const out = migrateCardData({ schema_version: v, major_openings: { bergen_raises_notes: text } })
      expect([v, out.major_openings]).toEqual([v, { other_responses: text }])
    }
  })

  it('keeps a value already under the new name', () => {
    const out = migrateCardData({ schema_version: '2.0', major_openings: { bergen_raises_notes: 'old', other_responses: 'new' } })
    expect(out.major_openings).toEqual({ other_responses: 'new' })
  })

  it('leaves a card without the old name as it was', () => {
    const card = { schema_version: '2.0', major_openings: { other_responses: text } }
    expect(migrateCardData(card)).toBe(card)
  })
})

// Schema 3.2 gives the minimum suit lengths the int kind (the pack's
// migrations/3.1-to-3.2.toml): a length saved as "5" is read as 5.
describe('a setting given another kind in schema 3.2', () => {
  const LEN = 'major_openings.min_length_1st_2nd'

  it('is in the pack, onto an int field', () => {
    expect(PACK.migrations['3.1-to-3.2'].retype[LEN]).toEqual({ kind: 'int', values: { 4: 4, 5: 5 } })
    expect(field(LEN)?.kind).toBe('int')
  })

  it('takes the new kind in a card saved in 3.1', () => {
    const card = { schema_version: '3.1', conventions: {},
      settings: { major_openings: { min_length_1st_2nd: '4', min_length_3rd_4th: '5' },
                  minor_openings: { one_diamond: { min_length: '4' } } } }
    const out = upgradeCardData(card)
    expect(out.major_openings).toEqual({ min_length_1st_2nd: 4, min_length_3rd_4th: 5 })
    expect(out.minor_openings.one_diamond.min_length).toBe(4)
    expect(card.settings.major_openings.min_length_1st_2nd).toBe('4')
  })

  it('takes the new kind in a card in the working form', () => {
    const out = migrateCardData({ schema_version: '2.0', minor_openings: { one_club: { min_length: '2' } } })
    expect(out.minor_openings.one_club.min_length).toBe(2)
  })

  it('leaves a card already holding numbers as it was', () => {
    const card = { schema_version: '2.0', major_openings: { min_length_1st_2nd: 5 } }
    expect(migrateCardData(card)).toBe(card)
  })
})
