<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Selection, Step } from '~/composables/useAtlas'
import { regionInfo, SIDE_LABELS, systemInfo } from '~/utils/anatomia/catalog'
import { NOTE_MAX } from '~/utils/anatomia/notebook'
import { byName } from '~/utils/anatomia/organs'
import type { FeatureKey, Lock } from '~/utils/anatomia/parts'
import { formatCite, type Unit } from '~/utils/anatomia/study'
import type { Look } from '~/utils/anatomia/view'
import LockBox from './LockBox.vue'
import LockIcon from './LockIcon.vue'
import UnitChips from './UnitChips.vue'
import WayBack from './WayBack.vue'

const props = defineProps<{
  selection: Selection
  trail: Step[]
  /** The other parts of what this one is part of. */
  beside: Array<{ key: string; name: string }>
  isolated: boolean
  look: Look
  /** All of it is past the cut. */
  cutAway: boolean
  insertions: 'off' | 'loading' | 'on'
  /** Other muscles of the same nerve. */
  siblings: Unit[]
  /** Muscles attached to this bone. */
  attached: Unit[]
  /** Its named spots. */
  points: Array<{ key: string; name: string }>
  note: string
  saved: boolean
  locks: Partial<Record<FeatureKey, Lock>>
}>()
defineEmits<{
  isolate: []
  ghost: []
  hide: []
  show: []
  close: []
  insertions: []
  part: [entry: string | null]
  choose: [unit: { key: string }]
  back: [level: number]
  beside: [item: { key: string; name: string }]
  note: [text: string]
  save: []
  locked: [key: FeatureKey]
}>()

const unit = computed(() => props.selection.unit)
const whole = computed(() => props.selection.whole)
const inOrder = computed(() => byName(whole.value?.units ?? []))
const point = computed(() => props.selection.point)
const name = computed(() => point.value?.name ?? unit.value.name)
/** One structure, and not several or a spot: what the book says and their notes are about it. */
const single = computed(() => !whole.value && !point.value)
const fields = computed(() => {
  if (!single.value) return []
  const card = unit.value.card
  if (!card) return unit.value.rows.map((r) => ({ label: r.title, text: r.text, dot: '' }))
  const on = props.insertions === 'on'
  return [
    { label: 'Origen', text: card.origin, dot: on ? 'origin' : '' },
    { label: 'Terminación', text: card.insertion, dot: on ? 'insertion' : '' },
    { label: 'Inervación', text: card.innervation, dot: '' },
    { label: 'Acción', text: card.action, dot: '' },
  ]
})

const canSpeak = ref(false)
onMounted(() => {
  canSpeak.value = 'speechSynthesis' in window
})
function speak() {
  const words = new SpeechSynthesisUtterance(name.value)
  const spanish = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('es'))
  const voice = ['es-UY', 'es-AR'].flatMap((l) => spanish.filter((v) => v.lang === l))[0]
  words.lang = voice?.lang ?? 'es-UY'
  if (voice) words.voice = voice
  speechSynthesis.cancel()
  speechSynthesis.speak(words)
}
onBeforeUnmount(() => {
  if (canSpeak.value) speechSynthesis.cancel()
})
</script>

<template>
  <section class="card" aria-labelledby="structure-name">
    <WayBack :selection="selection" :trail="trail" :beside="beside" @back="$emit('back', $event)" @beside="$emit('beside', $event)" />
    <div class="card__top">
      <span class="card__system">
        <i :style="{ background: systemInfo[unit.system].color }" aria-hidden="true" />
        <template v-if="whole">{{ whole.organ ? 'Órgano entero' : 'Conjunto de estructuras' }}</template>
        <template v-else>{{ systemInfo[unit.system].one }}, {{ regionInfo[unit.region].name.toLowerCase() }}</template>
      </span>
      <button type="button" class="card__close" @click="$emit('close')">Cerrar</button>
    </div>
    <h2 id="structure-name" class="card__name">{{ name }}</h2>
    <p v-if="point ? point.latin : unit.latin" class="card__latin" lang="la">{{ point ? point.latin : unit.latin }}</p>
    <p v-if="point && !trail.at(-1)?.part" class="card__of">Parte de <button type="button" @click="$emit('choose', unit)">{{ unit.name }}</button></p>
    <p v-if="!whole" class="card__side">{{ SIDE_LABELS[selection.side] }}</p>
    <p v-if="single && unit.aka" class="card__aka">También llamado: {{ unit.aka }}</p>

    <div class="card__actions">
      <button type="button" :aria-pressed="isolated" @click="$emit('isolate')">Aislar</button>
      <button type="button" :aria-pressed="look === 'veiled'" @click="locks.sheer ? $emit('locked', 'sheer') : $emit('ghost')">Transparentar<LockIcon v-if="locks.sheer" class="small-lock" /></button>
      <button type="button" :aria-pressed="look === 'hidden'" @click="$emit('hide')">Ocultar</button>
    </div>
    <p v-if="look !== 'solid'" class="state" role="status">
      <span>
        <b>{{ look === 'hidden' ? 'Oculta' : 'Transparente' }}</b>
        {{ look === 'hidden' ? 'No está en el modelo.' : 'Podés tocar lo que tiene detrás.' }}
      </span>
      <button type="button" @click="$emit('show')">Volver a mostrar</button>
    </p>
    <p v-else-if="cutAway" class="state" role="status">
      <span><b>Queda fuera del corte</b> Mové el corte o invertilo para verla.</span>
    </p>

    <div v-if="unit.parts.length > 1" class="parts" role="group" aria-label="Porciones">
      <button type="button" :aria-pressed="selection.part === null" @click="$emit('part', null)">
        Completo
      </button>
      <button
        v-for="p in unit.parts"
        :key="p.entry"
        type="button"
        :aria-pressed="selection.part === p.entry"
        @click="$emit('part', p.entry)"
      >
        {{ p.name }}
      </button>
    </div>

    <details v-if="whole" class="inner" :open="whole.units.length <= 24">
      <summary>Sus partes ({{ whole.units.length }})</summary>
      <UnitChips :units="inOrder" @choose="$emit('choose', $event)" />
    </details>
    <LockBox v-if="single && locks.cards" name="Ficha del libro" :lock="locks.cards" />
    <dl v-else-if="fields.length">
      <template v-for="f in fields" :key="f.label">
        <dt><i v-if="f.dot" :class="`dot dot--${f.dot}`" aria-hidden="true" />{{ f.label }}</dt>
        <dd v-if="f.text">{{ f.text }}</dd>
        <dd v-else class="missing">Sin dato confirmado en el libro</dd>
      </template>
    </dl>

    <button
      v-if="single && unit.insertions.length"
      type="button"
      class="wide"
      :aria-pressed="insertions === 'on'"
      :disabled="insertions === 'loading'"
      @click="locks.insertions ? $emit('locked', 'insertions') : $emit('insertions')"
    >
      <LockIcon v-if="locks.insertions" class="small-lock" />
      {{ insertions === 'on' ? 'Volver al músculo' : insertions === 'loading' ? 'Cargando…' : 'Ver las inserciones en el hueso' }}
    </button>
    <p v-if="insertions === 'on'" class="legend">
      <span><i class="dot dot--origin" aria-hidden="true" />Origen</span>
      <span><i class="dot dot--insertion" aria-hidden="true" />Terminación</span>
      <small>Superficies según el modelo Z-Anatomy.</small>
    </p>

    <details v-if="single && points.length" class="inner">
      <summary>Partes y relieves ({{ points.length }})</summary>
      <UnitChips :units="points" @choose="$emit('choose', $event)" />
    </details>

    <template v-if="single && attached.length">
      <h3>Músculos que se insertan acá</h3>
      <UnitChips :units="attached" @choose="$emit('choose', $event)" />
    </template>
    <template v-if="siblings.length">
      <h3>Con el mismo nervio: {{ unit.card?.nerve.toLowerCase() }}</h3>
      <UnitChips :units="siblings" @choose="$emit('choose', $event)" />
    </template>

    <p v-if="single && !locks.cards" class="cite">
      <template v-if="unit.cite">
        <b>{{ formatCite(unit.cite) }}</b>
        {{ fields.length ? 'Resumido con nuestras palabras a partir del libro.' : 'Página donde el libro trata esta estructura.' }}
        <span v-if="unit.card?.actionCite">La acción: {{ formatCite(unit.card.actionCite) }}.</span>
      </template>
      <template v-else>
        <b>Sin ficha</b>
        El nombre viene del modelo. Los textos de las fichas no están en esta copia.
      </template>
    </p>

    <label v-if="single && !locks.saved" class="note-label" for="structure-note">Mi nota</label>
    <textarea
      v-if="single && !locks.saved"
      id="structure-note"
      class="note"
      rows="2"
      :maxlength="NOTE_MAX"
      :value="note"
      placeholder="Escribí una regla para acordarte"
      @input="$emit('note', ($event.target as HTMLTextAreaElement).value)"
    />
    <div class="foot">
      <button v-if="single" type="button" class="wide" :aria-pressed="saved" @click="locks.saved ? $emit('locked', 'saved') : $emit('save')">
        <LockIcon v-if="locks.saved" class="small-lock" />
        {{ saved ? 'Guardada' : 'Guardar para repasar' }}
      </button>
      <button v-if="canSpeak" type="button" class="wide" @click="speak">Escuchar</button>
    </div>
  </section>
</template>

<style scoped>
.card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: -6px 0 2px;
}

.card__system {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--gris-ink);
  font-size: 13px;
  line-height: 1.25;
}

.card__system i {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
}

.card__close {
  min-height: 44px;
  padding: 0 6px;
  color: var(--rojo-osc);
  font-size: 14px;
  font-weight: 600;
}

.card__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 700;
  line-height: 1.15;
  text-wrap: balance;
  overflow-wrap: break-word;
}

.card__latin,
.card__side,
.card__aka {
  margin: 2px 0 0;
  color: var(--gris-ink);
  font-size: 13.5px;
}

.card__latin {
  font-style: italic;
}

.card__of button {
  min-height: 32px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
}

.inner {
  margin: 14px 0;
}

.inner summary {
  display: flex;
  align-items: center;
  min-height: 44px;
  font-size: 14.5px;
  font-weight: 700;
  cursor: pointer;
}

.inner summary::before {
  width: 8px;
  height: 8px;
  margin: 0 10px 0 4px;
  border: solid var(--gris-ink);
  border-width: 0 2px 2px 0;
  transform: rotate(-45deg);
  content: '';
}

.inner[open] summary::before {
  transform: rotate(45deg);
}

.card__actions {
  display: grid;
  grid-template-columns: 0.8fr 1.25fr 0.85fr;
  gap: 6px;
  margin-top: 12px;
}

.card__actions button,
.wide {
  min-height: 44px;
  padding: 0 4px;
  border: 1.5px solid var(--linea);
  border-radius: 9px;
  background: #fff;
  color: var(--tinta);
  font-size: 13px;
  font-weight: 600;
}

.small-lock {
  width: 15px;
  height: 15px;
  margin: 0 4px;
  vertical-align: -2px;
}

.wide {
  width: 100%;
  padding: 0 12px;
}

.card__actions button:hover,
.wide:hover:not(:disabled) {
  border-color: var(--rojo);
  color: var(--rojo-osc);
}

.card__actions button[aria-pressed='true'],
.wide[aria-pressed='true'] {
  border-color: var(--rojo);
  background: var(--marcador);
  color: var(--rojo-osc);
}

.state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 12px;
  margin: 8px 0 0;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--rosa-t);
  font-size: 13px;
  line-height: 1.4;
}

.state b {
  display: block;
}

.state button {
  min-height: 44px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}

.parts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.parts button {
  min-height: 36px;
  padding: 4px 12px;
  border: 1px solid var(--linea);
  border-radius: 18px;
  background: #fff;
  color: var(--tinta);
  font-size: 13px;
  line-height: 1.2;
  text-align: left;
}

.parts button[aria-pressed='true'] {
  border-color: var(--rojo);
  background: var(--marcador);
  color: var(--rojo-osc);
  font-weight: 600;
}

dl {
  margin: 4px 0 14px;
}

dt {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 11px;
  font-size: 13px;
  font-weight: 700;
}

dd {
  margin: 1px 0 0;
  font-size: 14.5px;
  line-height: 1.45;
}

.missing {
  color: var(--gris-ink);
  font-style: italic;
}

.dot {
  display: inline-block;
  flex: none;
  width: 11px;
  height: 11px;
  border-radius: 3px;
}

/* The same colours the patches have on the model. */
.dot--origin {
  background: #e0261f;
}

.dot--insertion {
  background: #1f5fc0;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 8px 0 0;
  font-size: 13px;
}

.legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.legend small {
  flex-basis: 100%;
  color: var(--gris-ink);
  font-size: 12.5px;
}

h3 {
  margin: 16px 0 6px;
  font-size: 13px;
  font-weight: 700;
}

.cite {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--rosa-t);
  font-size: 13px;
  line-height: 1.4;
}

.cite b {
  display: block;
}

.note-label {
  display: block;
  margin: 14px 0 6px;
  font-size: 13px;
  font-weight: 700;
}

.note {
  display: block;
  width: 100%;
  padding: 9px 11px;
  resize: vertical;
  border: 1px solid var(--rosa);
  border-radius: 4px;
  background: var(--rosa-s);
  color: var(--tinta);
  font-family: var(--font-hand);
  font-size: 19px;
  line-height: 1.2;
}

.note::placeholder {
  color: var(--tinta);
  opacity: 0.75;
}

.foot {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}

@media (max-width: 900px), (pointer: coarse) {
  .parts button {
    min-height: 44px;
  }
}
</style>
