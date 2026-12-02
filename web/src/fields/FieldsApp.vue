<template>
  <div class="page">
    <header>
      <h1>Card fields</h1>
      <p class="lede">
        Where each of the card's {{ total }} fields goes on every card we write, and what has no place.
        Read from the exports themselves (<code>scripts/field-coverage.mjs</code>), pack
        <code>{{ (data.pack || '').slice(0, 7) }}</code>.
      </p>
      <nav class="tabs" role="tablist">
        <button v-for="t in TABS" :key="t.id" role="tab" :aria-selected="tab === t.id" :class="{ on: tab === t.id }" @click="tab = t.id">{{ t.label }}</button>
      </nav>
    </header>

    <!-- ── One card ─────────────────────────────────────────── -->
    <section v-if="tab === 'card'">
      <div class="bar">
        <label>Card
          <select v-model="format">
            <option v-for="(name, key) in data.formats" :key="key" :value="key">{{ name }}</option>
          </select>
        </label>
        <label v-if="geometry">Zoom
          <select v-model.number="zoom"><option :value="1">Fit</option><option :value="1.6">1.6×</option><option :value="2.4">2.4×</option></select>
        </label>
        <span class="legend" v-if="geometry">
          <span class="sw carried"></span>a field fills it
          <span class="sw unused"></span>no field fills it
        </span>
        <span class="count">{{ formatCounts(format).carried }} on the card · {{ formatCounts(format).other }} on a spare line, notes or one way · <b>{{ formatCounts(format).none }}</b> with no place · {{ partialCount(format) }} some options only</span>
      </div>

      <p v-if="format === 'bridgodex'" class="muted">Where Bridgodex draws each box on its card PDF (<code>bridgodex-pdf-layout.json</code>). Its blank card isn't kept here, so the boxes show without the printed words.</p>
      <div v-if="geometry" class="sheet" :style="{ '--zoom': zoom }">
        <div class="sheet-inner">
          <svg :viewBox="`0 0 ${geometry.width} ${geometry.height}`" role="img" :aria-label="`${data.formats[format]}, every box with the field that fills it`">
            <image v-if="pageImage" :href="pageImage" x="0" y="0" :width="geometry.width" :height="geometry.height" />
            <rect v-else x="0" y="0" :width="geometry.width" :height="geometry.height" fill="#fff" />
            <g v-for="b in geometry.boxes" :key="b.name" class="box" :class="[boxFields(b.name).length ? 'carried' : 'unused', { picked: picked === b.name }]"
              @mouseenter="hover = b.name" @mouseleave="hover = null" @click="picked = picked === b.name ? null : b.name">
              <template v-for="(r, i) in b.rects" :key="i">
                <rect :x="r[0]" :y="r[1]" :width="r[2]" :height="r[3]" />
                <text v-if="i === 0 && b.kind === 'text' && r[2] > 14" :x="r[0] + 0.8" :y="r[1] + Math.min(r[3], 7) - 1.6" :font-size="Math.min(r[3] * 0.62, 4.2)">{{ shortName(b.name) }}</text>
              </template>
            </g>
            <g v-for="(c, i) in geometry.circles || []" :key="'c' + i" class="circle" @mouseenter="hover = 'circle:' + c.path" @mouseleave="hover = null">
              <ellipse :cx="c.rect[0] + c.rect[2] / 2" :cy="c.rect[1] + c.rect[3] / 2" :rx="c.rect[2] / 2" :ry="c.rect[3] / 2" />
            </g>
          </svg>
          <div v-if="tip" class="tip">
            <div class="tip-box">{{ tip.box }}</div>
            <div v-for="f in tip.fields" :key="f">{{ fieldLabel(f) }} <code>{{ f }}</code></div>
            <div v-if="!tip.fields.length" class="muted">No field fills this box.</div>
          </div>
        </div>
      </div>

      <div v-else-if="format === 'bbo'" class="slots">
        <p class="muted">BBO's card has no page image here: its slots, by section, as BBO's own editor lists them.
          See also <a href="https://github.com/bridge-craftwork/convention-card/blob/main/docs/bbo-field-sheets/bbo-acbl-fields.pdf">the BBO field sheet</a>.</p>
        <table class="grid">
          <thead><tr><th>Section</th><th>On BBO's card</th><th>Slot</th><th>Field</th></tr></thead>
          <tbody>
            <tr v-for="s in data.cards.bbo.slots" :key="s.slot" :class="{ gap: !boxFields(s.slot).length }">
              <td>{{ s.section }}</td><td>{{ s.label }}</td><td><code>{{ s.slot }}</code></td>
              <td><template v-for="f in boxFields(s.slot)" :key="f"><code>{{ f }}</code> </template><span v-if="!boxFields(s.slot).length" class="muted">none</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else class="slots">
        <p class="muted">This format is a file, not a printed card: the keys the export writes, and the fields in each.</p>
        <table class="grid">
          <thead><tr><th>Key</th><th>Field</th></tr></thead>
          <tbody>
            <tr v-for="[slot, fields] in slotList" :key="slot"><td><code>{{ slot }}</code></td><td><template v-for="f in fields" :key="f"><code>{{ f }}</code> </template></td></tr>
          </tbody>
        </table>
      </div>

      <div class="lists">
        <div v-if="unusedBoxes.length">
          <h2>Places no field fills <span class="n">{{ unusedBoxes.length }}</span></h2>
          <p class="muted">On the card, but nothing on our card writes there: a field the spec lacks, or a map entry missing.</p>
          <ul class="chips"><li v-for="b in unusedBoxes" :key="b" @mouseenter="hover = b" @mouseleave="hover = null"><code>{{ b }}</code></li></ul>
        </div>
        <div>
          <h2>Fields with no place on this card <span class="n">{{ missing.length }}</span></h2>
          <p class="muted">A card holding one of these loses it on this card.<span v-if="isPdf"> (Text fields go to a spare line or the notes page; these are the rest.)</span></p>
          <div class="filters">
            <label>Level <select v-model="level"><option value="">Any</option><option v-for="b in data.levels" :key="b.name" :value="b.name">{{ b.label }} (up to {{ b.max }})</option></select></label>
            <label><input type="checkbox" v-model="hideHidden"> Leave out engine-only fields</label>
          </div>
          <div v-for="[section, list] in missingBySection" :key="section" class="group">
            <h3>{{ sectionName(section) }} <span class="n">{{ list.length }}</span></h3>
            <ul class="plain"><li v-for="p in list" :key="p">{{ fieldLabel(p) }} <code>{{ p }}</code><span v-if="data.fields[p].level" class="lvl">L{{ data.fields[p].level }}</span></li></ul>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Every field ──────────────────────────────────────── -->
    <section v-if="tab === 'all'">
      <div class="bar wrap">
        <input type="search" v-model="q" placeholder="Search fields" aria-label="Search fields">
        <label>Section <select v-model="section"><option value="">All</option><option v-for="s in sections" :key="s" :value="s">{{ sectionName(s) }}</option></select></label>
        <label>Level <select v-model="level"><option value="">Any</option><option v-for="b in data.levels" :key="b.name" :value="b.name">{{ b.label }}</option></select></label>
        <label>Show <select v-model="show">
          <option value="all">Every field</option>
          <option value="gap-any">A gap on any card</option>
          <option value="gap-pdf">A gap on an ACBL PDF</option>
          <option value="gap-all">On no card at all</option>
          <option value="one-way">Written but not read back</option>
          <option value="partial">Some options only</option>
        </select></label>
        <label>Type <select v-model="type"><option value="">Any</option><option v-for="t in TYPES" :key="t.id" :value="t.id">{{ t.label }}</option></select></label>
        <label>Bot <select v-model="botFilter"><option value="">Any</option><option value="reads">Reads it</option><option value="not">Doesn't read it</option></select></label>
        <label><input type="checkbox" v-model="hideHidden"> Leave out engine-only fields</label>
        <span class="count">{{ rows.length }} fields</span>
      </div>
      <div class="legend line">
        <span><b class="st carried">●</b> on the card</span>
        <span><b class="st line">↧</b> a spare line</span>
        <span><b class="st notes">¶</b> the notes page</span>
        <span><b class="st written">✎</b> written, not read back</span>
        <span><b class="st partial">◐</b> some options only</span>
        <span><b class="st none">✕</b> no place</span>
        <span>Bot: <b class="st carried">●</b> a rule reads it <b class="st line">○</b> read through another field</span>
      </div>
      <div class="table-wrap">
        <table class="grid matrix">
          <thead>
            <tr>
              <th>Field</th><th>Type</th><th>Lvl</th>
              <th v-for="(name, key) in data.formats" :key="key" class="fmt">{{ SHORT[key] }}<div class="sub">{{ gapCount(key) }} gaps</div></th>
              <th class="fmt">Bot<div class="sub">{{ botCount }} read</div></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in rows" :key="p">
              <td><div>{{ fieldLabel(p) }}</div><code class="path">{{ p }}</code></td>
              <td class="type">{{ typeLabel(p) }}</td>
              <td class="c">{{ data.fields[p].level ?? '' }}</td>
              <td v-for="(name, key) in data.formats" :key="key" class="c" :title="cellTitle(p, key)">
                <b class="st" :class="cellClass(p, key)">{{ cellMark(p, key) }}</b>
              </td>
              <td class="c" :title="botTitle(p)"><b v-if="botReads(p)" class="st" :class="botReads(p).length ? 'carried' : 'line'">{{ botReads(p).length ? '●' : '○' }}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ── Types and the bot ──────────────────────────────── -->
    <section v-if="tab === 'types'">
      <p class="muted prose">What kind of agreement each field records, and which of them rusty-bidding-bot's rules read.
        "Plays a convention" is one field per convention; the ranges, numbers and yes/no agreements around it are counted apart,
        so how many conventions the bot plays isn't how many fields it reads.
        Bot <code>{{ bot.bot.slice(0, 7) }}</code>, {{ bot.modules }} rule modules, pack <code>{{ bot.pack.slice(0, 7) }}</code>
        (<code>scripts/bot-reads.mjs</code>).</p>
      <div class="bar">
        <label>Level <select v-model="level"><option value="">Any</option><option v-for="b in data.levels" :key="b.name" :value="b.name">{{ b.label }}</option></select></label>
        <label><input type="checkbox" v-model="hideHidden"> Leave out engine-only fields</label>
      </div>
      <table class="grid small">
        <thead><tr><th>Type</th><th>Fields</th><th>Bot reads</th><th v-for="(name, key) in data.formats" :key="key" class="fmt">{{ SHORT[key] }}<div class="sub">no place</div></th></tr></thead>
        <tbody>
          <tr v-for="t in typeRows" :key="t.id">
            <td><b>{{ t.label }}</b><div class="muted">{{ t.about }}</div></td>
            <td class="c">{{ t.n }}</td>
            <td class="c">{{ t.bot }} <span class="n">{{ t.n ? Math.round(100 * t.bot / t.n) : 0 }}%</span></td>
            <td v-for="(name, key) in data.formats" :key="key" class="c">{{ t.none[key] }}</td>
          </tr>
        </tbody>
      </table>

      <h2>Conventions the bot plays <span class="n">{{ conventionList.filter(p => botReads(p)).length }} of {{ conventionList.length }}</span></h2>
      <p class="muted">Each convention field, by section: ticked when a rule reads it.</p>
      <div v-for="[sec, list] in conventionsBySection" :key="sec" class="group">
        <h3>{{ sectionName(sec) }} <span class="n">{{ list.filter(p => botReads(p)).length }} of {{ list.length }}</span></h3>
        <ul class="plain">
          <li v-for="p in list" :key="p" :class="{ off: !botReads(p) }" :title="botTitle(p)">
            <b class="st" :class="botReads(p) ? 'carried' : 'none'">{{ botReads(p) ? '✓' : '·' }}</b>
            {{ fieldLabel(p) }} <code>{{ p }}</code><span v-if="data.fields[p].level" class="lvl">L{{ data.fields[p].level }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- ── Gaps ─────────────────────────────────────────────── -->
    <section v-if="tab === 'gaps'" class="prose">
      <h2>How a gap is handled</h2>
      <p>A <b>gap</b> is a field a card can hold that one of the cards we write has no place for. Each one should end up in exactly one of these, per card:</p>
      <ol>
        <li><b>Mapped.</b> The card has a place for it after all, or for a value of it: add the map entry (a box, a slot, a key). The "places no field fills" lists are where to look first.</li>
        <li><b>On a spare line.</b> Text the card has no box for goes on a free line in its section, labelled (the ACBL PDFs do this now, for text fields).</li>
        <li><b>On the notes page.</b> Text that has no line goes to page 2 under its section's heading, as "label: value" (the ACBL PDFs do this now). Not yes/no or number fields: most are left as usual almost every time, and listing them would be clutter. Once systems are defined, the ones that differ from the system could go there.</li>
        <li><b>Into an Other line</b>, for a file format with write-in lines (BBO's section Other lines): the same words as the notes page.</li>
        <li><b>Left out on purpose</b>, with the reason recorded in that format's map: a field only an engine reads (engine-only fields are left out everywhere), or one the format already says in another way.</li>
      </ol>
      <p>Until then it is <b>unhandled</b>: the value is silently lost on that card. The aim is no unhandled gaps. A field on no card at all is a question for the pack: is it an agreement a card should show, or something only a program needs?</p>
      <h3>Now</h3>
      <table class="grid small">
        <thead><tr><th>Card</th><th>On the card</th><th>Spare line</th><th>Notes page</th><th>One way</th><th>Some options only</th><th>Unhandled</th></tr></thead>
        <tbody>
          <tr v-for="(name, key) in data.formats" :key="key">
            <td>{{ name }}</td>
            <td class="c">{{ statusCount(key, 'carried') }}</td><td class="c">{{ statusCount(key, 'line') }}</td>
            <td class="c">{{ statusCount(key, 'notes') }}</td><td class="c">{{ statusCount(key, 'written') }}</td>
            <td class="c">{{ partialCount(key) }}</td>
            <td class="c"><b>{{ statusCount(key, 'none') }}</b></td>
          </tr>
        </tbody>
      </table>
      <p class="muted">Counts leave out engine-only fields. "One way": the export writes the value, but reading the file back doesn't give it, so a round trip through that app loses it.</p>
    </section>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import data from './coverage.json'
import bot from './bot-reads.json'
import classicPage from '../../../assets/forms/acbl-classic-1.webp?url'
import newPage from '../../../assets/forms/acbl-new-1.webp?url'

const TABS = [
  { id: 'card', label: 'On each card' },
  { id: 'all', label: 'Every field' },
  { id: 'types', label: 'Types and the bot' },
  { id: 'gaps', label: 'Gaps' },
]
const SHORT = { classic: 'Classic', new: 'New', bbo: 'BBO', bridgodex: 'Bridgodex', swan: 'Swan', bba: 'BBA' }
const SECTION_NAMES = {
  general: 'General', notrump: 'Notrump', major_openings: 'Major openings', minor_openings: 'Minor openings',
  two_level: 'Two-level openings', preempts: 'Preempts', slam: 'Slam', overcalls: 'Overcalls', nt_overcalls: 'Notrump overcalls',
  doubles: 'Doubles', competitive: 'Competitive', direct_cuebids: 'Direct cuebids', carding: 'Carding',
  other_conventions: 'Other conventions', vs_to_double: 'Over their takeout double', vs_preempts: 'Over their preempts',
  leads: 'Leads', notes: 'Notes',
}
const PAGES = { classic: classicPage, new: newPage }
// js/pack.js, fieldTypes
const TYPES = [
  { id: 'convention', label: 'Plays a convention', about: 'Stayman, Smith echo; or which convention fills a part, as the defence to 1NT' },
  { id: 'detail', label: 'Convention detail', about: 'A treatment or option of a convention: Stayman forcing, super-accepts' },
  { id: 'range', label: 'Point range', about: 'A range or limit, and its + or −: 1NT 15–17, a weak two\'s maximum' },
  { id: 'number', label: 'Number', about: 'Another number: a suit\'s minimum length' },
  { id: 'agreement', label: 'Yes/no agreement', about: 'No convention covers it: 1NT may hold 5422, jump raises weak' },
  { id: 'choice', label: 'Choice', about: 'One of a few ways: a major\'s minimum length, the 1NT style' },
  { id: 'play', label: 'Leads and signals', about: 'Not a convention: standard count, the card led from KQx' },
  { id: 'text', label: 'Words', about: 'Typed by the player: notes, descriptions' },
]
const TYPE_LABEL = Object.fromEntries(TYPES.map(t => [t.id, t.label]))

const tab = ref('card')
const format = ref('classic')
const zoom = ref(1)
const hover = ref(null)
const picked = ref(null)
const level = ref('')
const hideHidden = ref(true)
const q = ref('')
const section = ref('')
const show = ref('gap-any')
const type = ref('')
const botFilter = ref('')

const paths = Object.keys(data.fields)
const total = paths.length
const sections = [...new Set(paths.map(p => data.fields[p].section))]
const sectionName = s => SECTION_NAMES[s] || s
const fieldLabel = p => data.fields[p]?.label || p

// Box → fields, per format
const byBox = computed(() => {
  const out = {}
  for (const key of Object.keys(data.formats)) {
    const m = new Map()
    for (const p of paths) for (const w of data.fields[p].formats[key]?.where || []) m.set(w, [...(m.get(w) || []), p])
    out[key] = m
  }
  return out
})
const boxFields = name => {
  const m = byBox.value[format.value]
  return m.get(name) || m.get(name.replace(/-\d+$/, '')) || []
}

const geometry = computed(() => (['classic', 'new', 'bridgodex'].includes(format.value) ? data.cards[format.value] : null))
const pageImage = computed(() => PAGES[format.value] || null)
const isPdf = computed(() => format.value === 'classic' || format.value === 'new')
const shortName = box => {
  const f = boxFields(box)
  if (!f.length) return ''
  const last = f[0].split('.').slice(-2).join('.')
  return f.length > 1 ? `${last} +${f.length - 1}` : last
}

const tip = computed(() => {
  const name = picked.value || hover.value
  if (!name) return null
  if (name.startsWith('circle:')) return { box: 'Lead circle', fields: [name.slice(7)] }
  return { box: name, fields: boxFields(name) }
})

const unusedBoxes = computed(() => data.cards[format.value]?.unused || [])
const slotList = computed(() => [...byBox.value[format.value].entries()].sort(([a], [b]) => (a < b ? -1 : 1)))

const bandOf = l => (l == null ? null : data.levels.find(b => l <= b.max)?.name)
const keep = p => {
  const f = data.fields[p]
  if (hideHidden.value && f.hidden) return false
  if (level.value && bandOf(f.level) !== level.value) return false
  return true
}

const missing = computed(() => paths.filter(p => keep(p) && data.fields[p].formats[format.value]?.status === 'none'))
const missingBySection = computed(() => {
  const m = new Map()
  for (const p of missing.value) m.set(data.fields[p].section, [...(m.get(data.fields[p].section) || []), p])
  return [...m.entries()]
})

const visible = computed(() => paths.filter(p => !(hideHidden.value && data.fields[p].hidden)))
function statusCount(key, status) { return visible.value.filter(p => data.fields[p].formats[key]?.status === status).length }
function formatCounts(key) {
  const carried = statusCount(key, 'carried'), none = statusCount(key, 'none')
  return { carried, none, other: visible.value.length - carried - none }
}
const gapCount = key => statusCount(key, 'none')
const partialCount = key => visible.value.filter(p => data.fields[p].formats[key]?.partial).length

const FMT_KEYS = Object.keys(data.formats)
const rows = computed(() => {
  const s = q.value.trim().toLowerCase()
  return paths.filter(p => {
    if (!keep(p)) return false
    const f = data.fields[p]
    if (section.value && f.section !== section.value) return false
    if (type.value && f.type !== type.value) return false
    if (botFilter.value === 'reads' && !botReads(p)) return false
    if (botFilter.value === 'not' && botReads(p)) return false
    if (s && !`${p} ${f.label}`.toLowerCase().includes(s)) return false
    const st = k => f.formats[k]?.status
    if (show.value === 'gap-any') return FMT_KEYS.some(k => st(k) === 'none')
    if (show.value === 'gap-pdf') return st('classic') === 'none' || st('new') === 'none'
    if (show.value === 'gap-all') return FMT_KEYS.every(k => st(k) === 'none')
    if (show.value === 'one-way') return FMT_KEYS.some(k => st(k) === 'written')
    if (show.value === 'partial') return FMT_KEYS.some(k => f.formats[k]?.partial)
    return true
  })
})

// The bot: the modules naming a field ([] when read only through another)
const botReads = p => bot.fields[p]
const botTitle = p => {
  const m = botReads(p)
  if (!m) return 'The bot\'s rules don\'t read this'
  return m.length ? `Read by ${m.join(', ')}` : 'Read through another field (a treatment, or a field it derives)'
}
const botCount = computed(() => visible.value.filter(botReads).length)
const typeLabel = p => TYPE_LABEL[data.fields[p].type] || ''

const typeRows = computed(() => TYPES.map(t => {
  const list = paths.filter(p => keep(p) && data.fields[p].type === t.id)
  const none = Object.fromEntries(FMT_KEYS.map(k => [k, list.filter(p => data.fields[p].formats[k]?.status === 'none').length]))
  return { ...t, n: list.length, bot: list.filter(botReads).length, none }
}))
const conventionList = computed(() => paths.filter(p => keep(p) && data.fields[p].type === 'convention'))
const conventionsBySection = computed(() => {
  const m = new Map()
  for (const p of conventionList.value) m.set(data.fields[p].section, [...(m.get(data.fields[p].section) || []), p])
  return [...m.entries()]
})

const MARK = { carried: '●', line: '↧', notes: '¶', written: '✎', none: '✕' }
const cellOf = (p, key) => data.fields[p].formats[key] || { status: 'none', where: [] }
const cellMark = (p, key) => { const c = cellOf(p, key); return c.partial ? '◐' : MARK[c.status] }
const cellClass = (p, key) => { const c = cellOf(p, key); return c.partial ? 'partial' : c.status }
function cellTitle(p, key) {
  const c = cellOf(p, key)
  const lines = [`${SHORT[key]}: ${c.status}`]
  if (c.where.length) lines.push(c.where.join(', '))
  if (c.options) lines.push(Object.entries(c.options).map(([o, s]) => `${o}: ${s}`).join('\n'))
  return lines.join('\n')
}
</script>

<style scoped>
.page { max-width: var(--max-width); margin: 0 auto; padding: 20px 16px 60px; }
h1 { font-family: var(--font-heading); margin: 0 0 6px; }
h2 { font-family: var(--font-heading); font-size: 20px; margin: 24px 0 4px; }
h3 { font-size: 15px; margin: 14px 0 4px; }
.lede { color: var(--text-secondary); margin: 0 0 14px; max-width: 70ch; }
.muted { color: var(--text-secondary); font-size: 14px; }
code { font-size: 12px; background: #fff; border: 1px solid var(--card-border); border-radius: 4px; padding: 0 3px; }
.n { color: var(--text-muted); font-weight: 400; font-size: 0.85em; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--card-border); }
.tabs button { border: 0; background: none; padding: 8px 14px; font: inherit; cursor: pointer; color: var(--text-secondary); border-bottom: 3px solid transparent; }
.tabs button.on { color: var(--green-dark); border-bottom-color: var(--green-dark); font-weight: 600; }
.bar { display: flex; align-items: center; gap: 14px; margin: 14px 0; flex-wrap: wrap; font-size: 14px; }
.bar select, .bar input[type=search], .filters select { font: inherit; padding: 4px 6px; border: 1px solid var(--card-border); border-radius: var(--radius-button); background: #fff; }
.bar input[type=search] { min-width: 200px; }
.count { color: var(--text-secondary); margin-left: auto; }
.legend { display: inline-flex; align-items: center; gap: 6px; color: var(--text-secondary); font-size: 13px; }
.legend.line { display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 8px; }
.sw { display: inline-block; width: 12px; height: 12px; border: 1.5px solid; margin-left: 8px; }
.sw.carried { border-color: #1b7f46; background: rgba(27, 127, 70, .12); }
.sw.unused { border-color: #c81e1e; background: rgba(200, 30, 30, .12); }
.sheet { overflow-x: auto; background: #fff; border: 1px solid var(--card-border); border-radius: var(--radius-card); }
.sheet-inner { position: relative; width: calc(100% * var(--zoom)); min-width: 100%; }
.sheet svg { display: block; width: 100%; height: auto; }
.box rect { fill: rgba(27, 127, 70, .08); stroke: #1b7f46; stroke-width: .5; cursor: pointer; }
.box.unused rect { fill: rgba(200, 30, 30, .14); stroke: #c81e1e; }
.box:hover rect, .box.picked rect { fill: rgba(255, 196, 0, .35); stroke: #8a5a00; stroke-width: .8; }
.box text { fill: #0b4d2a; font-family: var(--font-body); pointer-events: none; }
.circle ellipse { fill: none; stroke: #1b7f46; stroke-width: .5; stroke-dasharray: 1 .8; }
.tip { position: fixed; bottom: 16px; right: 16px; z-index: 5; max-width: 520px; background: #1a1a1a; color: #fff; padding: 8px 10px; border-radius: 6px; font-size: 13px; }
.tip code { background: #333; border-color: #444; color: #fff; }
.tip-box { font-weight: 600; margin-bottom: 2px; }
.tip .muted { color: #bbb; }
.lists { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.chips { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 4px; }
.chips code { border-color: #e7a3a3; background: #fff5f5; }
.plain { list-style: none; padding: 0; margin: 0; columns: 2 320px; }
.plain li { padding: 2px 0; break-inside: avoid; font-size: 14px; }
.lvl { margin-left: 6px; font-size: 11px; color: var(--text-muted); }
.filters { display: flex; gap: 14px; flex-wrap: wrap; font-size: 14px; margin: 8px 0; }
.table-wrap { overflow-x: auto; background: #fff; border: 1px solid var(--card-border); border-radius: var(--radius-card); }
.grid { border-collapse: collapse; width: 100%; font-size: 13px; background: #fff; }
.grid th, .grid td { border-bottom: 1px solid var(--card-border); padding: 4px 8px; text-align: left; vertical-align: top; }
.grid th { position: sticky; top: 0; background: #faf9f6; font-weight: 600; z-index: 1; }
.grid tr.gap td { background: #fff5f5; }
.grid .c { text-align: center; }
.grid.small { width: auto; }
.matrix .path { border: 0; background: none; padding: 0; color: var(--text-muted); font-size: 11px; }
.fmt { text-align: center !important; white-space: nowrap; }
.fmt .sub { font-weight: 400; font-size: 11px; color: var(--text-muted); }
.st { font-weight: 700; }
.st.carried { color: #1b7f46; }
.st.line { color: #2a6fb0; }
.st.notes { color: #6b4fbf; }
.st.written { color: #b7791f; }
.st.partial { color: #b7791f; }
.st.none { color: #c81e1e; }
.slots { margin-top: 8px; }
.grid td.type { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
.grid td .muted { font-size: 12px; }
.plain li.off { color: var(--text-muted); }
.prose { max-width: 75ch; }
.prose li { margin-bottom: 8px; }
@media (max-width: 640px) {
  .count { margin-left: 0; }
}
</style>
