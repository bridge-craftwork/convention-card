import { inject, onBeforeUnmount, shallowRef, watch } from 'vue'

// How each text value prints on an ACBL card (js/formView.js, `fit`), for
// the guided view to say so beside the box: the card takes more than a box
// shows, set smaller, carried to another line or to the notes page.

export const ACBL_FIT = Symbol('acblFit')
const LABEL = { classic: 'ACBL Classic', new: 'ACBL New' }

/**
 * A ref of `{ fit, template }` that follows the card, built a moment after
 * it stops changing, while `enabled()`.
 */
export function useAcblFit(card, template, enabled = () => true) {
  const state = shallowRef({ fit: {}, template: template() })
  let timer = null
  let run = 0
  async function refresh() {
    const c = card()
    if (!c || !enabled()) return
    const mine = ++run
    const t = template()
    try {
      const { formView } = await import('../../../js/formView.js')
      const view = await formView({ ...c, card_data: c.card_data || {} }, t)
      if (mine === run) state.value = { fit: view.fit, template: t }
    } catch (err) {
      console.warn('Could not measure the card:', err)
    }
  }
  watch(() => [card()?.card_data, enabled()], () => {
    clearTimeout(timer)
    timer = setTimeout(refresh, 600)
  }, { deep: true, immediate: true })
  onBeforeUnmount(() => clearTimeout(timer))
  return state
}

const pts = size => (size ? ` (${Math.round(size * 10) / 10}pt)` : '')

/** A sentence on how `path` prints, or '' when it prints as it is. */
export function fitMessage(state, path) {
  const f = state?.fit?.[path]
  if (!f || f.status === 'fits') return ''
  const card = `the ${LABEL[state.template] || 'ACBL'} card`
  switch (f.status) {
    case 'wraps': return `Carries on to a second line on ${card}.`
    case 'smaller': return `Set smaller to fit its box on ${card}${pts(f.size)}.`
    case 'line': return `${card[0].toUpperCase()}${card.slice(1)} has no box for this: it prints on a spare line.`
    case 'tiny': return `Too long to read in its box on ${card}${pts(f.size)}: printed in full on the notes page too.`
    case 'notes': return `No room for this on ${card}: it prints on the notes page.`
    default: return ''
  }
}

/** The nearest view's fit state (a ref), or null. */
export const useFitState = () => inject(ACBL_FIT, null)
