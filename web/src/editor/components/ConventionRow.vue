<template>
  <div class="row" :class="{ checked: status.checked }">
    <input
      type="checkbox"
      class="row-check"
      :checked="status.checked"
      :disabled="!editable"
      @change="$emit('toggle', entry.id, $event.target.checked)"
    />
    <div class="row-body">
      <div class="row-headline">
        <span class="row-name" :class="formClass">
          {{ entry.name }}
          <span v-if="showCoverage && status.covered" class="bar bar-coverage" title="Has practice deals"></span>
          <span v-if="showProf" class="bar" :class="profClass" :title="profLabel"></span>
        </span>
        <span
          v-if="status.alert && status.alert.main !== 'none'"
          class="form-badge"
          :class="'form-' + status.alert.main"
          :title="alertTitle"
        >{{ ALERT_LABEL[status.alert.main] }}</span>
        <span
          v-if="status.alert?.more"
          class="form-badge form-more"
          :class="'form-' + status.alert.more"
          :title="alertTitle"
        >+ {{ ALERT_LABEL[status.alert.more] }}</span>
        <span
          class="level-badge"
          :class="'lvl-' + status.level"
          :title="status.levelNumber ? `Level ${status.levelNumber} of 10` : ''"
        >{{ status.level }}<template v-if="status.levelNumber"> · {{ status.levelNumber }}</template></span>
      </div>
      <div class="row-desc" v-html="colorizeSuits(entry.desc)"></div>
      <div v-if="entry.choices && status.checked" class="row-choices" role="radiogroup" :aria-label="entry.name">
        <label v-for="c in entry.choices" :key="c.value" class="row-choice" :title="choiceTitle(c)">
          <input
            type="radio"
            :name="`choice-${entry.id}`"
            :value="c.value"
            :checked="choice === c.value"
            :disabled="!editable"
            @change="$emit('choose', entry.choicePath, c.value)"
          />
          <span v-html="colorizeSuits(c.label)"></span>
        </label>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { colorizeSuits } from '../suits.js'
import { field as specField } from '../../../../js/spec.js'

const props = defineProps({
  entry: { type: Object, required: true },
  status: { type: Object, required: true },
  showCoverage: { type: Boolean, default: false },
  showProf: { type: Boolean, default: false },
  editable: { type: Boolean, default: false },
  // The value of entry.choicePath, for a row that offers entry.choices
  choice: { type: String, default: null }
})

defineEmits(['toggle', 'choose'])

// The option's own words from the pack's description, where it has them
const choiceTitle = c => {
  const desc = specField(props.entry.choicePath)?.desc || ''
  const m = desc.match(new RegExp(`\\b${c.value} \\(([^)]*)\\): ([^.]*)`))
  return m ? `${m[1]}: ${m[2]}` : ''
}

const profClass = computed(() => `bar-prof-${props.status.profStatus}`)
const profLabel = computed(() => {
  switch (props.status.profStatus) {
    case 'good': return 'Proficient'
    case 'practice': return 'Practicing'
    case 'learn': return 'Learning'
    default: return 'Not started'
  }
})

// Alerting comes from the spec (spec/alerts.toml), for the regulator the
// editor is set to: the row's strongest rule, and each call in the tooltip.
const ALERT_LABEL = { alert: 'Alert', delayed: 'Delayed alert', announce: 'Announce', none: '' }

// The name is coloured by the convention's own call, as the ACBL card prints
// alertable conventions in red and announced ones in blue.
const formClass = computed(() => {
  const main = props.status.alert?.main
  if (main === 'alert' || main === 'delayed') return 'form-name-alert'
  if (main === 'announce') return 'form-name-announce'
  return ''
})

const alertTitle = computed(() => (props.status.alertCalls || [])
  .map(c => `${c.after ? `${c.after}: ` : ''}${c.call} (${ALERT_LABEL[c.rule] || 'no alert'}${c.when ? `, if ${c.when}` : ''})${c.note ? ` — ${c.note}` : ''}`)
  .join('\n'))
</script>

<style scoped>
.row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid transparent;
}

.row:hover { background: #f9fafb; }
.row.checked { background: #f9fafb; }

.row-check {
  margin-top: 3px;
  accent-color: var(--green-mid, #40916c);
  cursor: pointer;
}

.row-check:disabled {
  cursor: not-allowed;
}

.row-body { flex: 1; min-width: 0; }

.row-headline {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}

.row-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary, #1a1a1a);
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.row-name.form-name-alert { color: #c62828; }
.row-name.form-name-announce { color: #1565c0; }

.form-badge {
  display: inline-block;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.form-badge.form-alert {
  background: #fdecea;
  color: #c62828;
}

.form-badge.form-delayed {
  background: #fff3e0;
  color: #b45309;
}

.form-badge.form-more {
  background: transparent;
  border: 1px solid currentColor;
}

.form-badge.form-announce {
  background: #e3f2fd;
  color: #1565c0;
}

.bar {
  display: inline-block;
  width: 40px;
  height: 3px;
  border-radius: 2px;
}

.bar-coverage { background: #7F77DD; }
.bar-prof-none { background: #B4B2A9; }
.bar-prof-learn { background: #F0997B; }
.bar-prof-practice { background: #EF9F27; }
.bar-prof-good { background: #639922; }

.row-desc {
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
  margin-top: 2px;
}

.row-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 6px;
  font-size: 13px;
}
.row-choice {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}
.row-choice input { margin: 0; }

.row-desc :deep(.suit-red) { color: #d32f2f; }
.row-desc :deep(.suit-black) { color: #1a1a1a; }

.level-badge {
  display: inline-block;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 500;
  text-transform: capitalize;
}

.lvl-basic        { background: #E6F1FB; color: #0C447C; }
.lvl-intermediate { background: #E1F5EE; color: #085041; }
.lvl-advanced     { background: #FAEEDA; color: #633806; }
.lvl-expert       { background: #FBEAF0; color: #72243E; }
</style>
