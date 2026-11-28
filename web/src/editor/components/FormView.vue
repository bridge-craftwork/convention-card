<template>
  <section class="form-view">
    <p class="form-intro">
      The card as the ACBL {{ TEMPLATE_LABEL[template] }} card prints it, unsaved changes included.
      Click a box to change it in the guided view.
      <span v-if="busy" class="form-busy">Updating…</span>
    </p>
    <p v-if="error" class="form-error">{{ error }}</p>
    <div class="form-page" :style="{ aspectRatio: `${page.width} / ${page.height}` }">
      <img class="form-image" :src="PAGE_IMAGES[template]" :alt="`The ACBL ${TEMPLATE_LABEL[template]} card`" draggable="false" />
      <template v-for="box in boxes" :key="box.name">
        <button
          v-for="(r, i) in box.rects"
          :key="i"
          type="button"
          class="box"
          :class="[box.kind, { empty: !box.text && !box.checked, unset: !box.paths.length }]"
          :style="place(r)"
          :title="titleOf(box)"
          :disabled="!box.paths.length"
          @click="open(box)"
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
      <svg class="form-circles" :viewBox="`0 0 ${page.width} ${page.height}`" preserveAspectRatio="none" aria-hidden="true">
        <ellipse v-for="(c, i) in circles" :key="i" :cx="c.x" :cy="c.y" :rx="c.rx" :ry="c.ry" />
      </svg>
    </div>
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { field as specField } from '../../../../js/spec.js'
import classicPage from '../../../../assets/forms/acbl-classic-1.webp?url'
import fontUrl from '../../../../assets/fonts/BarlowCondensed-Regular.ttf?url'
import boldFontUrl from '../../../../assets/fonts/BarlowCondensed-SemiBold.ttf?url'

// A form view (docs/DESIGN.md, "Three views"): the card drawn over the
// template's page image, box by box as the PDF export fills it
// (js/formView.js). Read-only for now: a box opens its field in the guided
// view. It follows the card as it is edited, unsaved changes included.
const props = defineProps({
  card: { type: Object, default: null },
  template: { type: String, default: 'classic' },
})
const emit = defineEmits(['open'])

const TEMPLATE_LABEL = { classic: 'Classic', new: 'New' }
const PAGE_IMAGES = { classic: classicPage }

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
const busy = ref(false)
const error = ref('')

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
  return box.paths.map(labelOf).join(', ')
}
const open = box => { if (box.paths.length) emit('open', box.paths[0]) }

// Built again a moment after the card stops changing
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
.form-page {
  position: relative;
  width: 100%;
  max-width: 1100px;
  container-type: inline-size;
  background: #fff;
  border: 1px solid var(--card-border, #e0ddd7);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  user-select: none;
}
.form-image { position: absolute; inset: 0; width: 100%; height: 100%; }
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
.box:hover:not(:disabled), .box:focus-visible {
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
.form-circles { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.form-circles ellipse { fill: none; stroke: #c71a1f; stroke-width: 0.6; }
@media print { .form-view { display: none; } }
</style>
