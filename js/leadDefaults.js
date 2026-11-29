// The leads each ACBL card prints in bold. Its instruction is "circle card
// led, if not in bold": a bold card is what a pair leads unless the card
// circles another, so a lead that is the bold card needs no circle.
//
// By the card field each holding answers, the bold card's place in the
// holding (1 the top card). Read from the templates' fonts
// (assets/templates/, 2026-11-28): HelveticaLTStd-BoldCond on the Classic,
// Roboto-Bold on the New. The New card bolds only the honor holdings; its
// length holdings are read from its Length Leads boxes. A holding with no
// bold card (AKx, AKxx) is always circled.

const CLASSIC = {
  'leads.vs_suits.length.lead_choice_xx': 1,
  'leads.vs_suits.length.lead_choice_xxx': 3,
  'leads.vs_suits.length.lead_choice_xxxx': 4,
  'leads.vs_suits.length.lead_choice_xxxxx': 4,
  'leads.vs_suits.honors.lead_choice_kqx': 1,
  'leads.vs_suits.honors.lead_choice_qjx': 1,
  'leads.vs_suits.honors.lead_choice_jtx': 1,
  'leads.vs_suits.honors.lead_choice_t9x': 1,
  'leads.vs_suits.honors.lead_choice_kjtx': 2,
  'leads.vs_suits.honors.lead_choice_kt9x': 2,
  'leads.vs_suits.honors.lead_choice_qt9x': 2,
  'leads.vs_suits.honors.lead_choice_kqt9': 1,
  'leads.vs_nt.length.lead_choice_xx': 1,
  'leads.vs_nt.length.lead_choice_xxx': 1,
  'leads.vs_nt.length.lead_choice_xxxx': 1,
  'leads.vs_nt.length.lead_choice_xxxxx': 4,
  // Not AKxx: the Classic prints AKJx at that field's place, its K bold
  'leads.vs_nt.honors.lead_choice_akjx': 2,
  'leads.vs_nt.honors.lead_choice_aqjx': 2,
  // ...and AJT9 for this one (J bold)
  'leads.vs_nt.honors.lead_choice_ajtx': 2,
  'leads.vs_nt.honors.lead_choice_ajt9': 2,
  'leads.vs_nt.honors.lead_choice_at98': 2,
  'leads.vs_nt.honors.lead_choice_kqjx': 1,
  'leads.vs_nt.honors.lead_choice_kqt9': 2,
  'leads.vs_nt.honors.lead_choice_qjtx': 1,
  'leads.vs_nt.honors.lead_choice_qt9x': 2,
  'leads.vs_nt.honors.lead_choice_qt98': 2,
  'leads.vs_nt.honors.lead_choice_jt9x': 1,
  'leads.vs_nt.honors.lead_choice_t98x': 1,
}

const NEW = {
  'leads.vs_suits.honors.lead_choice_kqx': 1,
  'leads.vs_suits.honors.lead_choice_qjx': 1,
  'leads.vs_suits.honors.lead_choice_jtx': 1,
  'leads.vs_suits.honors.lead_choice_t9x': 1,
  'leads.vs_suits.honors.lead_choice_kjtx': 2,
  'leads.vs_suits.honors.lead_choice_kt9x': 2,
  'leads.vs_suits.honors.lead_choice_qt9x': 2,
  'leads.vs_nt.honors.lead_choice_kqjx': 1,
  'leads.vs_nt.honors.lead_choice_kqt9': 2,
  'leads.vs_nt.honors.lead_choice_qjtx': 1,
  'leads.vs_nt.honors.lead_choice_jt9x': 1,
  'leads.vs_nt.honors.lead_choice_aqjx': 2,
  'leads.vs_nt.honors.lead_choice_ajtx': 2,
  'leads.vs_nt.honors.lead_choice_kt9x': 2,
  'leads.vs_nt.honors.lead_choice_qt9x': 2,
}

const BOLD = { classic: CLASSIC, new: NEW }

/**
 * The card `templateName` prints in bold for the holding at `path` (a
 * lead_choice field's canonical path), by its place in the holding; null
 * where nothing is bold. The guided view shows the Classic's.
 */
export function boldLead(path, templateName = 'classic') {
  return BOLD[templateName]?.[path] ?? null
}

/**
 * The cards to circle for a lead choice on `templateName`: all of them,
 * except a lone lead of the bold card, which the card already shows.
 */
export function circledLeads(path, cards, templateName) {
  const bold = boldLead(path, templateName)
  return cards.length === 1 && cards[0] === bold ? [] : cards
}
