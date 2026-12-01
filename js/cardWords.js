// How a text value reads on a printed card. Most text is a person's own
// words and prints as typed. Some saved cards hold a program's code in a
// text field instead (Bridge Classroom's seed card: "ogust" as the 2♥ 2NT
// response, "1nt_2nt_only" for Gerber, "two_lower_unbid" for the Unusual
// 2NT): those print as words.

import { FIELDS } from './spec.js'
import { findConventions } from './recogniseConventions.js'

// A code: lower-case letters and digits, words joined by underscores
const CODE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/

// The editor's words for an option, wherever the spec gives them
const OPTION_WORDS = new Map()
for (const def of Object.values(FIELDS)) {
  for (const [option, label] of Object.entries(def.option_labels || {})) {
    if (!OPTION_WORDS.has(option)) OPTION_WORDS.set(option, label)
  }
}

const word = w => (/^\d*nt$/.test(w) ? w.toUpperCase() : w)

/**
 * `value` as a card prints it: `{ text, convention }`. `convention` is the
 * convention's ID when the whole value names one ("Ogust", "ogust"), and
 * a code's `text` is its name as the spec spells it; otherwise a code's
 * words ("1NT 2NT only"), or the value as typed.
 */
export function cardWords(value) {
  const typed = String(value ?? '').trim()
  const code = CODE.test(typed)
  const spaced = code ? typed.replace(/_/g, ' ') : typed
  const named = findConventions(spaced)
  if (named.length === 1 && named[0].written.length === spaced.length && !named[0].confirm) {
    return { text: code ? named[0].name : typed, convention: named[0].id }
  }
  if (!code) return { text: typed, convention: null }
  if (OPTION_WORDS.has(typed)) return { text: OPTION_WORDS.get(typed), convention: null }
  if (!typed.includes('_')) return { text: typed, convention: null }
  return { text: typed.split('_').map(word).join(' '), convention: null }
}
