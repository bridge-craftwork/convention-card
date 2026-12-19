<template>
  <section class="leads-panel">
    <p class="leads-legend">The card in <b>bold</b> is the ACBL card's standard lead: circle a card only where you lead another.</p>
    <div class="leads-grid">
      <div v-for="col in COLUMNS" :key="col.key" class="leads-block">
        <div class="leads-col-head">{{ col.label }}</div>

        <div class="leads-row">
          <span class="leads-row-label">Length leads</span>
          <span class="leads-row-options">
            <label class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.length.fourth_best`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.length.fourth_best`, $event.target.checked)" />
              4th best
            </label>
            <label class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.length.third_fifth`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.length.third_fifth`, $event.target.checked)" />
              3rd/5th
            </label>
            <label class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.length.third_low`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.length.third_low`, $event.target.checked)" />
              3rd/low
            </label>
            <label v-if="col.key === 'vs_nt'" class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.length.second_from_4plus`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.length.second_from_4plus`, $event.target.checked)" />
              2nd from xxxx+
            </label>
            <label v-if="col.key === 'vs_suits'" class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.length.small_from_xx`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.length.small_from_xx`, $event.target.checked)" />
              Small from xx
            </label>
            <!-- The ACBL Classic's "____ Attitude vs NT □": the box, and its line. -->
            <span v-if="col.key === 'vs_nt'" class="attitude" data-field="leads.vs_nt.length.attitude_text">
              <label class="inline-box">
                <input type="checkbox"
                  :checked="r(`leads.${col.key}.length.attitude`)"
                  :disabled="!editable"
                  @change="t(`leads.${col.key}.length.attitude`, $event.target.checked)" />
                Attitude
              </label>
              <RichSuitField
                :model-value="r(`leads.${col.key}.length.attitude_text`) || ''"
                :editable="editable"
                block
                placeholder="Note, e.g. A for attitude, K for count"
                @update:modelValue="writeField(`leads.${col.key}.length.attitude_text`, $event)"
              />
            </span>
          </span>
        </div>

        <div class="leads-row">
          <span class="leads-row-label">Length patterns</span>
          <span class="leads-row-options length-grid">
            <PatternSelector
              v-for="pat in lengthPatterns(col)"
              :key="pat.key"
              :pattern="pat.label"
              :selected="leadChoice(col.key, 'length', pat.key)"
              :bold="boldLead(leadPath(col.key, 'length', pat.key))"
              :editable="editable"
              @pick="(idx) => pickLead(col.key, 'length', pat.key, idx)"
            />
          </span>
        </div>

        <div class="leads-row">
          <span class="leads-row-label">Honor leads</span>
          <span class="leads-row-options length-grid">
            <PatternSelector
              v-for="pat in honorPatterns(col)"
              :key="pat.key"
              :pattern="pat.label"
              :selected="leadChoice(col.key, 'honors', pat.key)"
              :bold="boldLead(leadPath(col.key, 'honors', pat.key))"
              :editable="editable"
              @pick="(idx) => pickLead(col.key, 'honors', pat.key, idx)"
            />
          </span>
        </div>

        <!-- The ACBL card's "AKx (+) Varies □ ____": the box, and how it varies. -->
        <div class="leads-row">
          <span class="leads-row-label">{{ col.key === 'vs_nt' ? 'AKxx(+)' : 'AKx(+)' }} varies</span>
          <span class="leads-row-options">
            <label class="inline-box">
              <input type="checkbox"
                :checked="r(`leads.${col.key}.honors.varies`)"
                :disabled="!editable"
                @change="t(`leads.${col.key}.honors.varies`, $event.target.checked)" />
              Varies
            </label>
          </span>
          <RichSuitField
            :model-value="r(`leads.${col.key}.honors.varies_desc`) || ''"
            :editable="editable"
            block
            placeholder="e.g. A at trick one, K later"
            @update:modelValue="writeField(`leads.${col.key}.honors.varies_desc`, $event)"
          />
        </div>

        <div class="leads-row">
          <span class="leads-row-label">After 1st trick</span>
          <RichSuitField
            :model-value="r(`leads.${col.key}.after_first_trick`) || ''"
            :editable="editable"
            block
            placeholder="e.g. attitude / count switch"
            @update:modelValue="writeField(`leads.${col.key}.after_first_trick`, $event)"
          />
        </div>

        <div class="leads-row">
          <span class="leads-row-label">Exceptions</span>
          <RichSuitField
            :model-value="r(`leads.${col.key}.exceptions`) || ''"
            :editable="editable"
            block
            placeholder="Exceptions to the patterns above"
            @update:modelValue="writeField(`leads.${col.key}.exceptions`, $event)"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import RichSuitField from './RichSuitField.vue'
import PatternSelector from './PatternSelector.vue'
import { ledCards, ledValue } from '../../../../js/leads.js'
import { boldLead } from '../../../../js/leadDefaults.js'

const COLUMNS = [
  { key: 'vs_suits', label: 'vs Suit contracts' },
  { key: 'vs_nt',    label: 'vs NT contracts' }
]

const LENGTH_PATTERNS_SUITS = [
  { key: 'xx',     label: 'xx' },
  { key: 'xxx',    label: 'xxx' },
  { key: 'xxxx',   label: 'xxxx' },
  { key: 'xxxxx',  label: 'xxxxx' },
  { key: 'Hxx',    label: 'Hxx' },
  { key: 'Hxxx',   label: 'Hxxx' },
  { key: 'Hxxxx',  label: 'Hxxxx' }
]

const HONOR_PATTERNS_SUITS = [
  { key: 'AKx',    label: 'AKx(+)' },
  { key: 'KQx',    label: 'KQx' },
  { key: 'QJx',    label: 'QJx' },
  { key: 'JTx',    label: 'JTx' },
  { key: 'T9x',    label: 'T9x' },
  { key: 'KJTx',   label: 'KJTx' },
  { key: 'KT9x',   label: 'KT9x' },
  { key: 'QT9x',   label: 'QT9x' },
  // On BBO's card only
  { key: 'KQT9',   label: 'KQT9' }
]

const LENGTH_PATTERNS_NT = LENGTH_PATTERNS_SUITS

const HONOR_PATTERNS_NT = [
  { key: 'AKxx',   label: 'AKxx(+)' },
  { key: 'KQJx',   label: 'KQJx' },
  { key: 'KQT9',   label: 'KQT9' },
  { key: 'QJTx',   label: 'QJTx' },
  { key: 'JT9x',   label: 'JT9x' },
  { key: 'AQJx',   label: 'AQJx' },
  { key: 'AJTx',   label: 'AJTx' },
  { key: 'KT9x',   label: 'KT9x' },
  { key: 'QT9x',   label: 'QT9x' },
  // On BBO's card only
  { key: 'AKJx',   label: 'AKJx' },
  { key: 'AJT9',   label: 'AJT9' },
  { key: 'AT98',   label: 'AT98' },
  { key: 'T98x',   label: 'T98x' },
  { key: 'QT98',   label: 'QT98' }
]

const props = defineProps({
  card: { type: Object, default: null },
  editable: { type: Boolean, default: false },
  writeField: { type: Function, required: true }
})

function r(path) {
  const parts = path.split('.')
  let cur = props.card?.card_data
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = cur[p]
  }
  return cur
}

function t(path, checked) {
  if (!props.editable) return
  props.writeField(path, checked ? true : null)
}

function writeField(path, value) {
  if (!props.editable) return
  props.writeField(path, value || null)
}

// A lead choice lives at the spec's path, `lead_choice_kt9x`; cards saved
// before 0.23 hold `lead_choice_KT9x` (an alias), which is read and, on the
// next pick, moved to the spec's path.
const leadPath = (side, group, key) => `leads.${side}.${group}.lead_choice_${key.toLowerCase()}`
const oldLeadPath = (side, group, key) => `leads.${side}.${group}.lead_choice_${key}`
function leadChoice(side, group, key) {
  return r(leadPath(side, group, key)) ?? r(oldLeadPath(side, group, key))
}
// A click circles a card or, if circled, uncircles it: a partnership that
// leads either the A or the K from AKx circles both ([1, 2]).
function pickLead(side, group, key, idx) {
  if (!props.editable) return
  const current = ledCards(leadChoice(side, group, key))
  const old = oldLeadPath(side, group, key)
  if (old !== leadPath(side, group, key) && r(old) !== undefined) props.writeField(old, undefined)
  const next = current.includes(idx) ? current.filter(n => n !== idx) : [...current, idx]
  props.writeField(leadPath(side, group, key), ledValue(next))
}

function lengthPatterns(col) {
  return col.key === 'vs_suits' ? LENGTH_PATTERNS_SUITS : LENGTH_PATTERNS_NT
}

function honorPatterns(col) {
  return col.key === 'vs_suits' ? HONOR_PATTERNS_SUITS : HONOR_PATTERNS_NT
}
</script>

<style scoped>
.leads-legend {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
}

.leads-panel {
  margin-bottom: 20px;
  padding: 14px 16px;
  background: white;
  border: 1px solid var(--card-border, #e0ddd7);
  border-radius: var(--radius-card, 10px);
}

.leads-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}

.leads-col-head {
  font-family: var(--font-heading, 'Source Serif 4', serif);
  font-size: 15px;
  color: var(--green-dark, #2d6a4f);
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--card-border, #e0ddd7);
}

.leads-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 0;
}

.leads-row-label {
  flex: 0 0 130px;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
  padding-top: 4px;
}

.leads-row-options {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.inline-box {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  cursor: pointer;
  color: var(--text-primary, #1a1a1a);
}

.attitude {
  flex: 1 1 100%;
  display: flex;
  align-items: center;
  gap: 10px;
}

.inline-box input { accent-color: var(--green-mid, #40916c); cursor: pointer; }
.inline-box input:disabled { cursor: not-allowed; }

.length-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 6px;
  flex: 1;
}

@media (max-width: 900px) {
  .leads-grid { grid-template-columns: 1fr; }
}
</style>
