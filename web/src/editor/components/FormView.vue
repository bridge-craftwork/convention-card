<template>
  <section class="form-view">
    <p class="form-intro">
      The card as the ACBL {{ TEMPLATE_LABEL[template] }} card prints it, unsaved changes included.
      Click a box to change it, or a lead to circle it.
      <span v-if="busy" class="form-busy">Updating…</span>
    </p>
    <p v-if="error" class="form-error">{{ error }}</p>
    <div ref="stage" class="form-stage">
      <div class="form-page" :style="{ aspectRatio: `${page.width} / ${page.height}` }">
        <img class="form-image" :src="PAGE_IMAGES[template]" :alt="`The ACBL ${TEMPLATE_LABEL[template]} card`" draggable="false" />
        <!-- Printed rules the card whites out where its text crosses them -->
        <span v-for="(e, i) in erased" :key="'e' + i" class="erased" :style="place(e)"></span>
        <template v-for="box in boxes" :key="box.name">
          <button
            v-for="(r, i) in box.rects"
            :key="i"
            type="button"
            class="box"
            :class="[box.kind, { empty: !box.text && !box.checked, unset: !box.paths.length, active: active?.key === box.name }]"
            :style="place(r)"
            :title="titleOf(box)"
            :disabled="!box.paths.length"
            @click="openBox(box, $event)"
          >
            <span
              v-if="box.kind === 'text' && box.text"
              class="text"
              :class="['align-' + box.align, { bold: box.bold, multi: box.lines.length > 1 }]"
              :style="{ fontSize: pt(box.size) }"
            >{{ box.lines.join('\n') }}</span>
            <span v-else-if="box.checked" class="tick" aria-label="ticked">✔</span>
          </button>
        </template>
        <!-- The leads: a click circles a card, or uncircles it -->
        <template v-if="editable">
          <button
            v-for="c in leadCards"
            :key="c.path + c.n"
            type="button"
            class="lead-card"
            :style="place(c)"
            :title="`${labelOf(c.path)}: ${c.led ? 'uncircle' : 'circle'} this card`"
            :aria-pressed="c.led"
            @click="toggleLead(c)"
          ></button>
        </template>
        <svg class="form-circles" :viewBox="`0 0 ${page.width} ${page.height}`" preserveAspectRatio="none" aria-hidden="true">
          <ellipse v-for="(c, i) in circles" :key="i" :cx="c.x" :cy="c.y" :rx="c.rx" :ry="c.ry" />
        </svg>
      </div>

      <!-- The notes page: what the card says in words and has no room for -->
      <template v-if="notes?.blocks?.length">
        <p class="form-intro notes-intro">
          <strong>Notes page.</strong>
          <template v-if="notes.needed">Printed with the card: some of it has no room on the card page.</template>
          <template v-else>Printed when you choose the notes page as the PDF's second page.</template>
        </p>
        <div class="notes-page" :style="{ aspectRatio: `${page.width} / ${page.height}` }">
          <h4 class="notes-title"><SuitText :text="notes.title" /></h4>
          <div class="notes-columns">
            <section v-for="b in notes.blocks" :key="b.heading" class="notes-block">
              <h5 class="notes-heading"><SuitText :text="b.heading" /></h5>
              <template v-for="(item, i) in b.items" :key="i">
                <h6 v-if="item.subheading" class="notes-sub"><SuitText :text="item.subheading" /></h6>
                <!-- Not a <button>: a button can't break across the columns -->
                <div
                  v-else
                  class="notes-item"
                  :class="{ active: active?.key === `${b.heading}:${i}`, fixed: !item.path }"
                  :role="item.path ? 'button' : null"
                  :tabindex="item.path ? 0 : null"
                  :title="item.path ? labelOf(item.path) : ''"
                  @click="openNote(item, `${b.heading}:${i}`, $event)"
                  @keydown.enter.prevent="openNote(item, `${b.heading}:${i}`, $event)"
                ><strong v-if="item.label"><SuitText :text="`${item.label}: `" /></strong><SuitText :text="item.text" /></div>
              </template>
            </section>
          </div>
        </div>
      </template>

      <!-- A box's own field, changed where it sits. Only that field: the
           rest of what a setting can say is in the guided view. -->
      <div
        v-if="active"
        ref="popover"
        class="box-popover"
        role="dialog"
        :aria-label="active.title"
        :style="{ top: `${active.top}px`, left: `${active.left}px` }"
      >
        <header class="pop-head">
          <span class="pop-title">{{ active.title }}</span>
          <button type="button" class="pop-close" aria-label="Close" @click="close">×</button>
        </header>
        <div class="pop-fields">
          <FieldRow
            v-for="p in active.paths"
            :key="p"
            :path="p"
            :card="card"
            :editable="editable"
            :write-field="writeField"
          />
        </div>
        <footer class="pop-foot">
          <span v-if="!editable" class="pop-hint">Edit the card to change this.</span>
          <button type="button" class="pop-guided" @click="toGuided">More in the guided view →</button>
        </footer>
      </div>
    </div>
  </section>
</template>

<script setup>
import { h, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { field as specField } from '../../../../js/spec.js'
import { ACBL_FIT } from '../acblFit.js'
import { ledValue } from '../../../../js/leads.js'
import FieldRow from './FieldRow.vue'
import classicPage from '../../../../assets/forms/acbl-classic-1.webp?url'
import newPage from '../../../../assets/forms/acbl-new-1.webp?url'
import fontUrl from '../../../../assets/fonts/BarlowCondensed-Regular.ttf?url'
import boldFontUrl from '../../../../assets/fonts/BarlowCondensed-SemiBold.ttf?url'

// A form view (docs/DESIGN.md, "Three views"): the card drawn over the
// template's page image, box by box as the PDF export fills it
// (js/formView.js), and its notes page after it. A box opens its own
// field in a pop-up; "More in the guided view" opens the rest. It follows
// the card as it is edited, unsaved changes included.
const props = defineProps({
  card: { type: Object, default: null },
  template: { type: String, default: 'classic' },
  editable: { type: Boolean, default: false },
  writeField: { type: Function, default: () => {} },
})
const emit = defineEmits(['open'])

const TEMPLATE_LABEL = { classic: 'Classic', new: 'New' }

// Text with its suit symbols in the card's colours, as the PDF's notes page
// draws them: hearts and diamonds red, spades and clubs black
const SuitText = (props) => String(props.text ?? '').split(/([♠♥♦♣])/u).filter(Boolean)
  .map(p => (/[♥♦]/u.test(p) ? h('span', { class: 'suit-red' }, p) : /[♠♣]/u.test(p) ? h('span', { class: 'suit-black' }, p) : p))
SuitText.props = ['text']
const PAGE_IMAGES = { classic: classicPage, new: newPage }

// The PDF's own type, so a box looks as it prints
const FONT_FACES = `
@font-face { font-family: 'Barlow Condensed Card'; src: url(${fontUrl}) format('truetype'); font-weight: 400; }
@font-face { font-family: 'Barlow Condensed Card'; src: url(${boldFontUrl}) format('truetype'); font-weight: 600; }`
if (typeof document !== 'undefined' && !document.getElementById('form-view-fonts')) {
  const style = document.createElement('style')
  style.id = 'form-view-fonts'
  style.textContent = FONT_FACES
  document.head.appendChild(style)
}

const page = ref({ width: 576, height: 612 })
const boxes = shallowRef([])
const circles = shallowRef([])
const leadCards = shallowRef([])
const erased = shallowRef([])
const notes = shallowRef(null)
const busy = ref(false)
const error = ref('')
// How each value prints, for the pop-up's fields to say (acblFit.js)
const fitState = shallowRef({ fit: {}, template: props.template })
provide(ACBL_FIT, fitState)

// Positions and sizes as fractions of the page, so the view scales with it
const pct = (v, of) => `${(v / of) * 100}%`
const place = r => ({
  left: pct(r.x, page.value.width), top: pct(r.y, page.value.height),
  width: pct(r.w, page.value.width), height: pct(r.h, page.value.height),
})
const pt = size => `${(size / page.value.width) * 100}cqw`

const labelOf = path => specField(path)?.label || specField(path)?.heading || path
function titleOf(box) {
  if (!box.paths.length) return 'No setting for this yet'
  if (box.toggle && props.editable) return `${labelOf(box.toggle.path)}: ${box.checked ? 'untick' : `tick for "${box.toggle.text}"`}`
  return box.paths.map(labelOf).join(', ')
}

// ─── The pop-up ───────────────────────────────────────────────
const stage = ref(null)
const popover = ref(null)
const active = ref(null) // { key, paths, title, top, left }
const POP_WIDTH = 340

function openAt(key, paths, target) {
  if (!paths.length) return
  if (active.value?.key === key) { close(); return }
  const s = stage.value.getBoundingClientRect()
  const r = target.getBoundingClientRect()
  const left = Math.max(0, Math.min(r.left - s.left, s.width - POP_WIDTH))
  active.value = { key, paths, title: paths.map(labelOf).join(', '), top: r.bottom - s.top + 6, left }
  nextTick(() => {
    // Into view, and the first box ready to type in
    popover.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    popover.value?.querySelector('input, select, textarea, .rich-suit-display:not(.readonly)')?.focus?.()
  })
}
// A box that stands for one way of filling in a text field (the Classic's
// preempt style) ticks and unticks where it is; the rest open their field.
function openBox(box, event) {
  if (box.toggle && props.editable) {
    close()
    props.writeField(box.toggle.path, box.checked ? null : box.toggle.text)
    return
  }
  openAt(box.name, box.paths, event.currentTarget)
}
const openNote = (item, key, event) => openAt(key, item.path ? [item.path] : [], event.currentTarget)
const close = () => { active.value = null }
function toGuided() {
  const path = active.value?.paths[0]
  close()
  if (path) emit('open', path)
}

function onDocDown(event) {
  if (!active.value) return
  const t = event.target
  if (popover.value?.contains(t) || t.closest?.('.box, .notes-item')) return
  close()
}
const onKey = event => { if (event.key === 'Escape' && active.value) close() }
onMounted(() => {
  document.addEventListener('mousedown', onDocDown)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown)
  document.removeEventListener('keydown', onKey)
})

// A lead's card circled or uncircled, as the guided view's leads do: a
// partnership that leads either card of a holding circles both
function toggleLead(c) {
  if (!props.editable) return
  const current = leadCards.value.filter(o => o.path === c.path && o.led).map(o => o.n)
  const next = c.led ? current.filter(n => n !== c.n) : [...current, c.n]
  props.writeField(c.path, ledValue(next))
}

// ─── Built again a moment after the card stops changing ──────
let timer = null
let run = 0
async function refresh() {
  const card = props.card
  if (!card) return
  const mine = ++run
  busy.value = true
  try {
    const { formView } = await import('../../../../js/formView.js')
    const view = await formView({ ...card, card_data: card.card_data || {} }, props.template)
    if (mine !== run) return
    page.value = { width: view.width, height: view.height }
    boxes.value = view.boxes
    circles.value = view.circles
    leadCards.value = view.leadCards
    erased.value = view.erased
    notes.value = view.notes
    fitState.value = { fit: view.fit, template: props.template }
    error.value = ''
  } catch (err) {
    console.error('Form view failed:', err)
    if (mine === run) error.value = `The card couldn't be drawn: ${err?.message || err}`
  } finally {
    if (mine === run) busy.value = false
  }
}
watch(() => [props.card?.card_data, props.card?.name, props.template], () => {
  clearTimeout(timer)
  timer = setTimeout(refresh, boxes.value.length ? 250 : 0)
}, { deep: true, immediate: true })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.form-view { margin-top: 8px; }
.form-intro { margin: 0 0 8px; font-size: 13px; color: var(--text-secondary, #4b5563); }
.form-busy { margin-left: 6px; color: var(--text-secondary, #6b7280); font-style: italic; }
.form-error { color: #b42318; font-size: 13px; }
.form-stage { position: relative; max-width: 1100px; }
.form-page, .notes-page {
  position: relative;
  width: 100%;
  container-type: inline-size;
  background: #fff;
  border: 1px solid var(--card-border, #e0ddd7);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
}
.form-page { user-select: none; }
.form-image { position: absolute; inset: 0; width: 100%; height: 100%; }
.erased { position: absolute; background: #fff; pointer-events: none; }
.box {
  position: absolute;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  font: inherit;
  color: #2e7d32; /* the PDF's green ink */
  overflow: visible;
}
.box:hover:not(:disabled), .box:focus-visible, .box.active {
  background: rgba(45, 106, 79, 0.12);
  outline: 1px solid rgba(45, 106, 79, 0.55);
}
.box.unset { cursor: default; }
.box.unset:hover { background: rgba(0, 0, 0, 0.05); }
.text {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  padding: 0 0.25cqw;
  font-family: 'Barlow Condensed Card', 'Barlow Condensed', 'Arial Narrow', sans-serif;
  line-height: 1;
  white-space: pre;
}
.text.multi { align-items: flex-start; padding-top: 0.15cqw; line-height: 1.08; }
.text.bold { font-weight: 600; }
.align-left { justify-content: flex-start; text-align: left; }
.align-center { justify-content: center; text-align: center; }
.align-right { justify-content: flex-end; text-align: right; }
.tick {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5cqw;
  line-height: 1;
}
.lead-card {
  position: absolute; padding: 0; border: none; background: transparent;
  border-radius: 50%; cursor: pointer;
}
.lead-card:hover, .lead-card:focus-visible { background: rgba(199, 26, 31, 0.15); outline: none; }
.form-circles { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.form-circles ellipse { fill: none; stroke: #c71a1f; stroke-width: 0.6; }

/* The notes page, set as notesPage.js sets it: two columns, green headings */
.notes-intro { margin-top: 18px; }
.notes-page {
  padding: 5.2cqw;
  box-sizing: border-box;
  font-family: 'Barlow Condensed Card', 'Barlow Condensed', 'Arial Narrow', sans-serif;
  font-size: 1.56cqw;
  color: #1a1a1a;
}
.notes-title { margin: 0 0 1.6cqw; font-size: 2.26cqw; font-weight: 400; color: #2d6a4f; }
.notes-columns { column-count: 2; column-gap: 3.1cqw; }
.notes-block { margin-bottom: 1.4cqw; }
.notes-heading {
  margin: 0 0 0.8cqw;
  padding-bottom: 0.3cqw;
  font-size: 1.82cqw;
  font-weight: 400;
  text-transform: uppercase;
  color: #2d6a4f;
  border-bottom: 1px solid #2d6a4f;
  break-after: avoid-column;
}
.notes-sub { margin: 0.8cqw 0 0.3cqw; font-size: 1.65cqw; font-weight: 400; color: #2d6a4f; }
.notes-item {
  margin: 0 0 0.6cqw;
  padding: 0.1cqw 0.3cqw;
  white-space: pre-wrap;
  line-height: 1.25;
  cursor: pointer;
}
.notes-item strong { font-weight: 600; }
.notes-page :deep(.suit-red) { color: #cc1a1a; }
.notes-page :deep(.suit-black) { color: #1a1a1a; }
.notes-item.fixed { cursor: default; }
.notes-item:hover:not(.fixed), .notes-item.active { background: rgba(45, 106, 79, 0.1); }

.box-popover {
  position: absolute;
  z-index: 20;
  width: 340px;
  max-width: calc(100vw - 32px);
  background: #fff;
  border: 1px solid var(--card-border, #e0ddd7);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
  font-size: 13px;
  max-height: 70vh;
  overflow: auto;
}
.pop-head { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px 4px 12px; }
.pop-title { flex: 1; font-weight: 600; color: var(--text-primary, #1a1a1a); }
.pop-close { border: 0; background: none; font-size: 18px; line-height: 1; cursor: pointer; color: var(--text-secondary, #6b7280); }
.pop-fields { padding: 0 12px; }
.pop-fields :deep(.field-value) { white-space: pre-wrap; }
.pop-fields :deep(.field-row.generic) { grid-template-columns: 1fr; gap: 4px; }
.pop-fields :deep(.field-row.generic:only-child .field-label) { display: none; }
.pop-foot { display: flex; align-items: center; gap: 8px; padding: 6px 12px 10px; }
.pop-hint { flex: 1; font-size: 12px; color: var(--text-secondary, #6b7280); }
.pop-guided { margin-left: auto; }
.pop-guided { border: 0; background: none; padding: 0; font: inherit; font-size: 12px; color: var(--green-dark, #2d6a4f); cursor: pointer; }
.pop-guided:hover { text-decoration: underline; }
@media (max-width: 600px) {
  .box-popover { position: fixed; top: auto !important; left: 8px !important; right: 8px; bottom: 8px; width: auto; max-width: none; }
}
@media print { .form-view { display: none; } }
</style>
