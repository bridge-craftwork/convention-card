// BBO's ACBL convention card to and from card_data, for the Better BBO
// Convention Card extension. BBO has no card files: its cards live on BBO,
// as XML, and the extension reads and writes them there, keeping its own
// files in this library's card JSON (Rick Wilson, 2026-10-05). So the BBO side
// here is one card as the extension reads it out of BBO's XML (its
// docs/architecture.md):
//
//   { cc_key, title, partner, owner, stock, default, style,
//     fields:      { "1NTMin1": "15", "majorOther1": "…", … },   (E_ elements)
//     conventions: { "1NStayman": "y", … },                       (C_)
//     leads:       { "ls-akx-a": "y", … } }                       (L_)
//
// The import also reads the extension's "Export all" file of such cards
// (`{ source: "bbo-acbl", cards: [ … ] }`): `bboFileCards` picks the cards
// worth reading, and importCards reads them all.
//
// Both directions read one map, spec/formats/bbo-map.toml, which says what
// each entry does. The import keeps the BBO card in `card_data._bbo_raw`, and
// the export starts from it: slots and boxes the map does not cover go back
// unchanged, and a text slot keeps its words unless the fields it fills have
// changed. Ticks are worked out from the card each time.

import { field, BBO_MAP, BBO_SLOTS } from './spec.js'
import { readPath, writePath } from './paths.js'
import { normalizeSuitShorthand } from './suits.js'
import { ledCards, ledValue, sameLead } from './leads.js'
import { upgradeCardData, CARD_SCHEMA_VERSION } from './migrate.js'
import { readNtHeading, ntSystemName, NT_DEFENSE_BIDS, NT_STRONG_INCLUDES } from './ntDefenses.js'

const known = path => {
  if (!field(path)) throw new Error(`BBO map: unknown field ${path}`)
  return path
}
const canonical = path => field(path)?.path ?? path

// ─── Values in and out ─────────────────────────────────────────────

const blank = v => v == null || String(v).trim() === ''
const on = v => v === 'y' || v === true || v === 'on' || v === 1

/** Text typed on BBO, with its suit shorthand as ♠♥♦♣. */
const suitText = v => (blank(v) ? null : normalizeSuitShorthand(String(v).trim()))
/** Card text for BBO, which writes suits as !S !H !D !C. */
// The emoji and text selectors after a suit ("2♣️") have no place on BBO's card.
const bboText = v => (blank(v) ? undefined : String(v).replace(/[\uFE0E\uFE0F]/g, '')
  .replace(/♠/g, '!S').replace(/♥/g, '!H').replace(/♦/g, '!D').replace(/♣/g, '!C'))

/** "14+" → { n: 14, plus: true }; "17" → { n: 17 }; "" → { n: null }. */
function parseRange(v) {
  const m = blank(v) ? null : String(v).trim().match(/^([+-]?\d+)([+-]?)/)
  if (!m) return { n: null }
  return { n: parseInt(m[1], 10), plus: m[2] === '+', minus: m[2] === '-' }
}

// ─── The map, as entries ───────────────────────────────────────────
// Each entry covers some BBO slots and some card paths:
//   group   which BBO object its slots are in ('conventions' or 'fields')
//   keys    its slots
//   paths   the card fields it fills
//   read(slots)  → [[path, value], …] for the import
//   write(get)   → { key: text | undefined } for the export, `get` reading
//                  the card through aliases

// A value in a `set` may be a list: the box stands for any of them. Ticked,
// it imports the first; export ticks it for any. A number and its digits are
// the same value (the map's 4 and the editor's "4" for a length).
const same = (got, want) => got === want || (typeof want !== 'boolean' && got != null && String(got) === String(want))
const holds = (got, want) => (Array.isArray(want) ? want.some(w => same(got, w)) : same(got, want))

function convention(key, spec) {
  const set = typeof spec === 'string'
    ? [[known(spec), true]]
    : Object.entries(spec.set).map(([p, v]) => [known(p), v])
  return {
    group: 'conventions', keys: [key], paths: set.map(([p]) => p),
    read: slots => (on(slots[key]) ? set.map(([p, v]) => [p, Array.isArray(v) ? v[0] : v]) : []),
    write: get => ({ [key]: set.every(([p, v]) => holds(get(p), v)) ? 'y' : undefined }),
  }
}

function textField(key, spec) {
  if (typeof spec === 'string') spec = { text: spec }
  if (spec.range) {
    const path = known(spec.range)
    const signs = ['plus', 'minus'].filter(s => field(`${path}_${s}`)).map(s => [s, `${path}_${s}`])
    return {
      group: 'fields', keys: [key], paths: [path, ...signs.map(([, p]) => p)],
      read: slots => {
        const r = parseRange(slots[key])
        if (r.n == null) return []
        return [[path, r.n], ...signs.filter(([s]) => r[s]).map(([, p]) => [p, true])]
      },
      write: get => {
        const n = get(path)
        if (n == null || n === '') return { [key]: undefined }
        const sign = signs.find(([, p]) => get(p) === true)?.[0]
        return { [key]: `${n}${sign === 'plus' ? '+' : sign === 'minus' ? '-' : ''}` }
      },
    }
  }
  if (spec.plain) {
    const path = known(spec.plain)
    return {
      group: 'fields', keys: [key], paths: [path],
      read: slots => (blank(slots[key]) ? [] : [[path, String(slots[key]).trim()]]),
      write: get => ({ [key]: blank(get(path)) ? undefined : String(get(path)) }),
    }
  }
  const path = known(spec.text)
  const also = Object.entries(spec.also || {}).map(([p, v]) => [known(p), v])
  // A slot BBO prints a word after (Lebensohl's "denies"): the card's text
  // ends with it, and the slot holds the words before it
  const after = spec.printed_after
  const trailing = after && new RegExp(`\\s*\\b${after}\\s*$`, 'i')
  return {
    group: 'fields', keys: [key], paths: [path, ...also.map(([p]) => p)],
    read: slots => {
      const t = suitText(slots[key])
      if (!t) return []
      return [[path, after && !trailing.test(t) ? `${t} ${after}` : t], ...also]
    },
    write: get => {
      const t = bboText(get(path))
      return { [key]: after && t ? (t.replace(trailing, '') || undefined) : t }
    },
  }
}

// A bid's cell that says only "that suit": "Clubs", "!Cs", "natural".
const OWN_SUIT = { 2: /^(♣s?|c|clubs?)$/i, 3: /^(♦s?|d|diamonds?)$/i, 4: /^(♥s?|h|hearts?)$/i, 5: /^(♠s?|s|spades?)$/i }
const NATURAL_CELLS = [['2C', 2], ['2D', 3], ['2H', 4], ['2S', 5]]

// A column that spells out Meckwell, in full: double a minor or the majors,
// 2♣/2♦ that minor and a major, 2♥/2♠ natural. Only all of it counts: a bot
// bids by this, so a near match stays unnamed.
const MECKWELL = {
  Dbl: /^(1m|m|minor|♣ or ♦)\b.*\bor\b.*(♥\s*\+\s*♠|majors)/i,
  '2C': /^(♣|c|clubs?)\.?\s*(\+|and|&)\s*(a\s+)?(major|m)$/i,
  '2D': /^(♦|d|diamonds?)\.?\s*(\+|and|&)\s*(a\s+)?(major|m)$/i,
  '2H': OWN_SUIT[4],
  '2S': OWN_SUIT[5],
}

// A column's heading of the defense to 1NT: see the map's `nt_heading`. A
// heading that is only a label is kept as written, for the card to print.
function ntHeading(key, column) {
  const path = known(`${column}.system`)
  const includes = known(NT_STRONG_INCLUDES)
  const bids = [...NT_DEFENSE_BIDS.map(b => known(`${column}.${b.key}`)), known(`${column}.other`)]
  const side = key.at(-1)
  const strong = column.endsWith('strong')
  return {
    group: 'fields', keys: [key], paths: [path, includes, ...bids],
    read: slots => {
      const head = suitText(slots[key])
      // A spelling the spec reads as one defense ("Strong 14+ (Meckwell)") stays whole
      const parsed = readNtHeading(head)
      const { includes: n, system, label } = !parsed.label && Object.hasOwn(field(path).value_aliases || {}, head)
        ? { includes: null, system: head, label: false } : parsed
      const cells = NATURAL_CELLS.map(([bid, suit]) => [suitText(slots[`vs1NT${bid}${side}`]), suit]).filter(([t]) => t)
      const natural = cells.length && cells.every(([t, suit]) => /^natural$/i.test(t) || OWN_SUIT[suit].test(t))
      const meckwell = Object.entries(MECKWELL).every(([bid, re]) => re.test(suitText(slots[`vs1NT${bid}${side}`]) || ''))
      const value = system || (meckwell ? 'Meckwell' : natural ? 'Natural' : label ? head : null)
      return [...(n == null ? [] : [[includes, n]]), ...(value ? [[path, value]] : [])]
    },
    write: get => {
      const n = get(includes)
      // As the ACBL cards print it: `other` names no defense, and a column
      // with bids in it and no name says which 1NTs it is for
      // (an option, `multi_landy`, by its name); a heading kept from
      // another card ("Strong 14+ (Meckwell)") as written
      const own = String(get(path) ?? '').trim()
      const system = bboText(/^[a-z_]+$/.test(own) ? (own === 'natural' ? 'Natural' : ntSystemName(own)) : own)
      if (n == null || n === '') {
        const filled = NT_DEFENSE_BIDS.some(({ key: bid }) => !blank(get(`${column}.${bid}`))) || !blank(get(`${column}.other`))
        return { [key]: system ?? (filled ? (strong ? 'Strong' : 'Weak') : undefined) }
      }
      const start = strong ? `Strong ${n}+` : `Weak No ${n}`
      return { [key]: system ? `${start} (${system})` : start }
    },
  }
}

function joined({ path, keys, from, export: exported = true }) {
  known(path)
  // `from`: the fields whose lines export fills the slots with, in order
  // (the card's own Other lines before the general notes); import keeps
  // the slots in `path`
  const sources = (from || [path]).map(known)
  const linesOf = get => sources.flatMap(p => (blank(get(p)) ? [] : String(get(p)).split('\n').map(l => l.trim()).filter(Boolean)))
  return {
    group: 'fields', keys, paths: [...new Set([path, ...sources])], importOnly: !exported,
    read: slots => {
      const lines = keys.map(k => suitText(slots[k])).filter(Boolean)
      return lines.length ? [[path, lines.join('\n')]] : []
    },
    write: get => {
      const lines = linesOf(get)
      const last = keys.length - 1
      return Object.fromEntries(keys.map((k, i) =>
        [k, bboText(i < last ? lines[i] : lines.slice(last).join('; '))]))
    },
  }
}

// The 2♣ box: BBO has DESCRIBE (2COther1–3) and RESPONSES/REBIDS (2COther4–6);
// the card has two lines for each. Each column fills from the top, and what
// does not fit (a 2nd or 3rd describe, a 3rd response) goes on the free 2nd
// DESCRIBE line.
const TC = 'two_level.two_clubs'
const TWO_CLUBS = {
  group: 'fields',
  keys: ['2COther1', '2COther2', '2COther3', '2COther4', '2COther5', '2COther6'],
  paths: ['description', 'notes', 'continuation_response', 'continuation_describe'].map(k => known(`${TC}.${k}`)),
  read: slots => {
    const describe = ['2COther1', '2COther2', '2COther3'].map(k => suitText(slots[k])).filter(Boolean)
    const respond = ['2COther4', '2COther5', '2COther6'].map(k => suitText(slots[k])).filter(Boolean)
    const spill = [describe[1], describe[2], respond[2]].filter(Boolean)
    return [
      [`${TC}.description`, describe[0]], [`${TC}.notes`, respond[0]],
      [`${TC}.continuation_response`, respond[1]],
      [`${TC}.continuation_describe`, spill.length ? spill.join('; ') : null],
    ].filter(([, v]) => v)
  },
  write: get => {
    const more = blank(get(`${TC}.continuation_describe`)) ? [] : String(get(`${TC}.continuation_describe`)).split('; ')
    return {
      '2COther1': bboText(get(`${TC}.description`)),
      '2COther2': bboText(more[0]),
      '2COther3': bboText(more.slice(1).join('; ')),
      '2COther4': bboText(get(`${TC}.notes`)),
      '2COther5': bboText(get(`${TC}.continuation_response`)),
      '2COther6': undefined,
    }
  },
}

const ENTRIES = [
  ...Object.entries(BBO_MAP.conventions).map(([k, s]) => convention(k, s)),
  ...Object.entries(BBO_MAP.fields).map(([k, s]) => (s.nt_heading ? ntHeading(k, s.nt_heading) : textField(k, s))),
  ...(BBO_MAP.joined || []).map(joined),
  TWO_CLUBS,
]

// ─── Lead circles ──────────────────────────────────────────────────
// `ls-akx-a`: vs suits (ls; vs NT is ln), the holding AKx, the A led. The
// card keeps the led card's position in the holding, under
// leads.<side>.<length | honors>.lead_choice_<holding>. BBO writes the ten
// as 10 (`ls-kj10x-10`) where the spec writes T (`lead_choice_kjtx`), and
// positions count cards, not letters: the 10 of KJ10x is the 3rd card.
// The led card is named: a rank, x for the one small card of an honour
// holding (`ls-akx-x`), or x1, x2… in a holding of several (`ls-xxx-x2`).
// A bare number that is no card of the holding is a position.

const SIDES = { ls: 'vs_suits', ln: 'vs_nt' }
// leadPath and leadKey are exported for the BBO field sheets (scripts/bbo-field-sheets.mjs)
// and the tests; js/index.js does not re-export them.

/** BBO's cards of a holding, in order: "kq109" → ["k", "q", "10", "9"]. */
const bboCards = holding => holding.match(/10|./g) || []

export function leadPath(key) {
  const m = key.match(/^(ls|ln)-([a-z0-9]+)-([a-z0-9]+)$/i)
  if (!m) return null
  const cards = bboCards(m[2].toLowerCase())
  const pattern = cards.map(c => (c === '10' ? 't' : c)).join('')
  const led = m[3].toLowerCase()
  let pos
  if (/^x\d+$/.test(led)) {
    const nth = Number(led.slice(1))
    let seen = 0
    pos = cards.findIndex(c => c === 'x' && ++seen === nth) + 1
  } else if (cards.includes(led)) pos = cards.indexOf(led) + 1
  else if (/^\d+$/.test(led)) pos = Number(led)
  if (!pos || pos < 1) return null
  // The spec says which group a holding is in (Hxx is with the lengths);
  // a holding it lacks goes by its cards.
  const side = SIDES[m[1].toLowerCase()]
  const group = ['length', 'honors'].find(g => field(`leads.${side}.${g}.lead_choice_${pattern}`))
    ?? (/^x+$/.test(pattern) ? 'length' : 'honors')
  return [`leads.${side}.${group}.lead_choice_${pattern}`, pos]
}

export function leadKey(path, pos) {
  const m = path.match(/^leads\.(vs_suits|vs_nt)\.(?:length|honors)\.lead_choice_(.+)$/)
  if (!m || !Number.isInteger(pos) || pos < 1) return null
  const cards = [...m[2].toLowerCase()].map(c => (c === 't' ? '10' : c))
  const c = cards[pos - 1]
  const smalls = cards.filter(ch => ch === 'x').length
  const led = !c ? String(pos)
    : c !== 'x' ? c
    : smalls === 1 && smalls < cards.length ? 'x'
    : `x${cards.slice(0, pos).filter(ch => ch === 'x').length}`
  return `${m[1] === 'vs_suits' ? 'ls' : 'ln'}-${cards.join('')}-${led}`
}

// The holdings BBO's card (the ACBL Classic) has no place for, by the one
// it prints where the New card has them: AKJx for AKxx, AJ109 for AJ10x,
// Q1098 for Q109x. The led card is at the same place in both.
const CLASSIC_PLACE = {
  'leads.vs_nt.honors.lead_choice_akxx': 'leads.vs_nt.honors.lead_choice_akjx',
  'leads.vs_nt.honors.lead_choice_ajtx': 'leads.vs_nt.honors.lead_choice_ajt9',
  'leads.vs_nt.honors.lead_choice_qt9x': 'leads.vs_nt.honors.lead_choice_qt98',
}

/** The lead choices a card holds: lower-case path → position, or a list of them. */
function leadChoices(cardData) {
  const out = new Map()
  for (const side of Object.values(SIDES)) {
    for (const group of ['length', 'honors']) {
      for (const [k, v] of Object.entries(readPath(cardData, `leads.${side}.${group}`) || {})) {
        if (k.startsWith('lead_choice_') && v != null) out.set(`leads.${side}.${group}.${k}`.toLowerCase(), v)
      }
    }
  }
  return out
}

// ─── Import ────────────────────────────────────────────────────────

/** Detect a BBO export (vs a Bridgodex one). */
export function isBboCard(input) {
  if (!input || typeof input !== 'object') return false
  const src = String(input.source || '').toLowerCase()
  return src.includes('bbo') || Array.isArray(input.cards)
}

/** Whether `input` is the extension's file of cards, rather than one card. */
export function isBboFile(input) {
  return isBboCard(input) && Array.isArray(input.cards)
}

const sortedEntries = slots => Object.entries(slots || {}).sort(([a], [b]) => (a < b ? -1 : 1))

// The extension's date of a card's last save on BBO. It says when, not what:
// two cards differing only in it are the same card.
const SAVED_DATE = BBO_MAP.extension_fields.saved

/** A BBO card's `fields` without the extension's saved date. */
export function withoutSavedDate(fields) {
  const { [SAVED_DATE]: _, ...rest } = fields || {}
  return rest
}

/**
 * The cards of the extension's file worth reading, and those left out, by
 * name: `{ cards, empty, copies }`. `empty`: nothing in its fields, boxes or
 * leads (the extension reads only ACBL cards, so it writes a blank for
 * BBO's other styles). `copies`: the same title and contents as a card kept.
 * BBO's stock cards go last: they aren't the person's own, and the first
 * card added can become their primary.
 */
export function bboFileCards(file) {
  const listed = file.cards.filter(c => c && typeof c === 'object')
  const inOrder = [...listed.filter(c => !c.stock), ...listed.filter(c => c.stock)]
  const titled = c => (c.title || 'Imported BBO card').trim()
  const seen = new Set()
  const out = { cards: [], empty: [], copies: [] }
  for (const c of inOrder) {
    const slots = [withoutSavedDate(c.fields), c.conventions, c.leads].map(sortedEntries)
    if (slots.every(s => !s.length)) { out.empty.push(titled(c)); continue }
    const same = JSON.stringify([titled(c), slots])
    if (seen.has(same)) { out.copies.push(titled(c)); continue }
    seen.add(same)
    out.cards.push(c)
  }
  return out
}

// The note by the Classic card's "Attitude vs NT" box, which BBO's card has
// no line for: written on its Other Leads line under this label
const NT_LEAD_NOTE = 'leads.vs_nt.length.attitude_text'
const NT_LEAD_LABEL = 'Leads vs NT: '
const OTHER_LEADS = 'notes.leads_notes'

/** Convert one BBO card (or a file of one) into `{ name, description, card_data }`. */
export function importBboJson(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('BBO file is empty or not JSON')
  }
  const card = Array.isArray(input.cards) ? input.cards[0] : input
  if (!card || typeof card !== 'object') {
    throw new Error('BBO file has no cards')
  }
  const slots = { fields: card.fields || {}, conventions: card.conventions || {}, leads: card.leads || {} }

  const name = (card.title || 'Imported BBO card').trim()
  const partnerNames = (slots.fields.names && String(slots.fields.names).trim()) || name

  const card_data = {
    schema_version: CARD_SCHEMA_VERSION,
    format: 'bridge_classroom',
    metadata: { name, source: 'bbo', partner_names: partnerNames },
  }
  // Ticks, then lead circles, then text, as BBO lists them.
  for (const e of ENTRIES.filter(e => e.group === 'conventions')) {
    for (const [path, v] of e.read(slots.conventions)) writePath(card_data, path, v)
  }
  // Circles in one holding (the A and the K of AKx) are a list of cards.
  const led = new Map()
  for (const [key, v] of Object.entries(slots.leads)) {
    const lead = on(v) && leadPath(key)
    if (lead) led.set(lead[0], [...(led.get(lead[0]) || []), lead[1]])
  }
  for (const [path, cards] of led) writePath(card_data, path, ledValue(cards))
  for (const e of ENTRIES.filter(e => e.group === 'fields')) {
    for (const [path, v] of e.read(slots.fields)) writePath(card_data, path, v)
  }
  // Leads the export wrote on the Other Leads line, BBO having no row for
  // them ("vs NT K109x: 9"), are lead choices again
  const otherLeads = readPath(card_data, 'notes.leads_notes')
  if (typeof otherLeads === 'string') {
    const rest = []
    // "Leads vs NT: ..." is the vs NT note, up to the first such lead: the
    // note may have semicolons of its own
    let note = null
    for (const part of otherLeads.split(/\s*;\s*/)) {
      const m = part.match(/^vs (suits|NT) ((?:[AKQJHx2-9]|10)+): ((?:(?:[AKQJHx2-9]|10|[1-5](?:st|nd|rd|th))(?:, |$))+)$/i)
      const side = m && (m[1].toLowerCase() === 'nt' ? 'ln' : 'ls')
      const leads = m ? m[3].split(', ').map(c => leadPath(`${side}-${m[2].toLowerCase()}-${c.toLowerCase().replace(/(st|nd|rd|th)$/, '')}`)) : []
      if (!leads.length || !leads.every(l => l && field(l[0]) && l[0] === leads[0][0])) {
        if (note) note.push(part)
        else if (part.startsWith(NT_LEAD_LABEL)) note = [part.slice(NT_LEAD_LABEL.length)]
        else rest.push(part)
        continue
      }
      writePath(card_data, leads[0][0], ledValue(leads.map(l => l[1])))
    }
    if (note) writePath(card_data, NT_LEAD_NOTE, note.join('; '))
    if (rest.length) writePath(card_data, 'notes.leads_notes', rest.join('; '))
    else delete card_data.notes.leads_notes
  }
  card_data._bbo_raw = card

  return { name, description: 'Imported from BBO', card_data }
}

// ─── Export ────────────────────────────────────────────────────────

/** The card's settings by canonical path, read through aliases. */
function settings(cardData) {
  const values = new Map()
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj || {})) {
      const path = prefix ? `${prefix}.${k}` : k
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, path)
      else if (field(path) && !blank(v)) values.set(canonical(path), v)
    }
  }
  const { metadata, _bbo_raw, _bridgeodex_raw, bba_passthrough, schema_version, format, ...rest } = upgradeCardData(cardData || {})
  walk(rest, '')
  return path => values.get(canonical(path))
}

/**
 * BBO's circles for a lead: where the Classic prints it, for a holding BBO's
 * card lacks, unless the card (`leads`) says that holding too.
 */
function leadKeys(held, choice, leads) {
  const stand = CLASSIC_PLACE[held]
  const path = stand && !leads.has(stand) ? stand : held
  return ledCards(choice).map(pos => leadKey(path, pos)).filter(Boolean)
}

/**
 * What goes on BBO's Other Leads line after the card's own words: the vs NT
 * lead note, then each lead BBO has no row for ("vs NT K109x: 9").
 */
function otherLeads(get, leads) {
  const out = []
  const note = String(get(NT_LEAD_NOTE) ?? '').trim()
  if (note) out.push(`${NT_LEAD_LABEL}${note}`)
  for (const [held, choice] of leads) {
    const keys = leadKeys(held, choice, leads)
    if (!keys.length || keys.every(k => k in BBO_SLOTS.leads)) continue
    const m = keys[0].match(/^(ls|ln)-([a-z0-9]+)-/)
    // A small card by its place where there are several ("Hxxx: 4th")
    const cards = bboCards(m[2])
    const holding = cards.map(c => (c === 'x' ? c : c.toUpperCase())).join('')
    const ord = n => `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'}`
    const led = ledCards(choice).map(pos => cards[pos - 1] !== 'x' ? cards[pos - 1].toUpperCase()
      : cards.filter(c => c === 'x').length > 1 ? ord(pos) : 'x')
    out.push(`${m[1] === 'ls' ? 'vs suits' : 'vs NT'} ${holding}: ${led.join(', ')}`)
  }
  return out
}

/**
 * Convert card_data to one BBO card, `{ …, title, style, fields,
 * conventions, leads }`, for the extension to write to BBO. `name` is the
 * card's title on BBO (default: the imported title, else the card's name).
 */
export function exportBboCard(cardData, { name } = {}) {
  // A card saved in another schema is read in the working form.
  cardData = upgradeCardData(cardData)
  const raw = cardData?._bbo_raw || {}
  const before = raw.fields || raw.conventions || raw.leads ? importBboJson({ cards: [raw] }).card_data : {}
  const get = settings(cardData)
  const was = settings(before)
  const unchanged = paths => paths.every(p => get(p) === was(p))
  // Boxes share fields (Reverse Drury is also "plays Drury"), so a change to
  // one box's fields rewrites every box on those fields.
  const touched = new Set(ENTRIES
    .filter(e => !e.importOnly && !unchanged(e.paths))
    .flatMap(e => e.paths.map(canonical)))
  const untouched = paths => paths.every(p => !touched.has(canonical(p)))

  const out = {
    fields: { ...(raw.fields || {}) },
    conventions: { ...(raw.conventions || {}) },
    leads: { ...(raw.leads || {}) },
  }
  const put = (group, slots) => {
    for (const [k, v] of Object.entries(slots)) {
      if (v === undefined) delete out[group][k]
      else out[group][k] = v
    }
  }
  for (const e of ENTRIES) {
    if (e.importOnly) continue
    // A text slot keeps its words, and a box its tick, while their fields are
    // as imported: an import can't always say which boxes were ticked.
    if (e.group === 'fields' ? unchanged(e.paths) : untouched(e.paths)) continue
    put(e.group, e.write(get))
  }

  // Lead circles: a choice as imported keeps its key; a changed one is
  // written afresh.
  const now = leadChoices(cardData)
  const then = leadChoices(before)
  for (const [key, v] of Object.entries(out.leads)) {
    const lead = on(v) && leadPath(key)
    const path = lead && lead[0].toLowerCase()
    if (path && !sameLead(now.get(path), then.get(path))) delete out.leads[key]
  }
  for (const [held, choice] of now) {
    if (sameLead(choice, then.get(held))) continue
    const keys = leadKeys(held, choice, now)
    if (keys.every(k => k in BBO_SLOTS.leads)) for (const key of keys) out.leads[key] = 'y'
  }
  // The Other Leads line: the card's own words, then what BBO has no place
  // for. It is written afresh when any of that has changed, so a note or a
  // lead changed or removed here doesn't stay on the line.
  const extra = otherLeads(get, now)
  const line = ENTRIES.find(e => e.group === 'fields' && e.paths.includes(OTHER_LEADS) && !e.importOnly)
  if (extra.join('; ') !== otherLeads(was, then).join('; ') || !unchanged([OTHER_LEADS])) {
    const own = String(line.write(get).leadsOther ?? '').trim()
    put('fields', { leadsOther: [own, ...extra.filter(t => !own.includes(t))].filter(Boolean).join('; ') || undefined })
  }

  const partnerNames = cardData?.metadata?.partner_names
  if (partnerNames !== before.metadata?.partner_names) put('fields', { names: blank(partnerNames) ? undefined : String(partnerNames) })

  // The extension's date of the card's last save on BBO (its import-plan.js) is
  // no longer true of a card changed here. A card with no date is of unknown age.
  const same = (a, b = {}) => {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
  }
  const asImported = same(withoutSavedDate(out.fields), withoutSavedDate(raw.fields)) && same(out.conventions, raw.conventions) && same(out.leads, raw.leads)
  if (raw.fields?.[SAVED_DATE] !== undefined && !asImported) {
    delete out.fields[SAVED_DATE]
  }

  const { fields, conventions, leads, ...meta } = raw
  return {
    ...meta,
    title: name ?? raw.title ?? cardData?.metadata?.name ?? 'Convention card',
    style: meta.style || 'ACBL',
    ...out,
  }
}

// The file format the extension writes (its cc-json.js) and reads.
const BBO_FILE_VERSION = '1.1'

/**
 * A card ({ name, card_data }) as a BBO file, `{ schema_version, exported_at,
 * source, cards: [<BBO card>] }`: what the extension's export writes and its
 * import reads.
 */
export function exportBboFile(card, exportedAt = new Date().toISOString()) {
  return {
    schema_version: BBO_FILE_VERSION,
    exported_at: exportedAt,
    source: 'bridge-craftwork-card',
    cards: [exportBboCard(card.card_data || {}, { name: card.name || undefined })],
  }
}
