<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { regionInfo, SEXES, systemInfo } from '~/utils/anatomia/catalog'
import type { Lock } from '~/utils/anatomia/parts'
import type { Found, Hit } from '~/utils/anatomia/search'
import type { Sex } from '~/utils/anatomia/types'
import LockIcon from './LockIcon.vue'

const props = defineProps<{
  find: (query: string) => Found
  ready: boolean
  lock: (hit: Hit) => Lock | null
  /** The search itself isn't open. */
  shut?: boolean
}>()
const emit = defineEmits<{ choose: [hit: Hit]; open: []; hide: []; locked: [] }>()

const query = ref('')
const open = ref(false)
const active = ref(0)
const input = ref<HTMLInputElement>()

const FIRST = 9
const every = ref(false)
const found = computed<Found>(() =>
  props.ready && showing.value ? props.find(query.value) : { hits: [], missing: null },
)
const results = computed(() => (every.value ? found.value.hits : found.value.hits.slice(0, FIRST)))
const showing = computed(() => open.value && query.value.trim() !== '')
const activeId = computed(() =>
  showing.value && results.value[active.value] ? `atlas-result-${active.value}` : undefined,
)

const bodyName = (sex: Sex) => SEXES.find((s) => s.key === sex)?.name
const systemOf = ({ unit, whole, point }: Hit) =>
  (unit ?? point?.unit ?? whole?.units[0])?.system ?? 'o'
/** What each result is: a structure, an organ made of several, or a spot of one. */
function about({ unit, whole, point }: Hit): string {
  if (whole) return whole.organ ? 'Órgano entero' : 'Conjunto de estructuras'
  if (point) return `Parte de: ${point.unit.name}`
  if (!unit) return ''
  const where = `${systemInfo[unit.system].one}, ${regionInfo[unit.region].name.toLowerCase()}`
  return unit.aka ? `${where}. También: ${unit.aka}` : where
}

function choose(hit: Hit | undefined) {
  if (!hit) return
  query.value = ''
  open.value = false
  input.value?.blur()
  emit('choose', hit)
}

function key(event: KeyboardEvent) {
  const count = results.value.length
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    open.value = true
    if (count) active.value = (active.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
  } else if (event.key === 'Enter') {
    event.preventDefault()
    choose(results.value[active.value])
  } else if (event.key === 'Escape') {
    event.stopPropagation()
    if (query.value) query.value = ''
    else input.value?.blur()
  }
}

function typed() {
  active.value = 0
  every.value = false
  open.value = true
}

/** "/" jumps here, unless they are writing somewhere. */
function shortcut(event: KeyboardEvent) {
  const at = event.target as HTMLElement | null
  if (event.key !== '/' || at?.closest('input, textarea, [contenteditable]')) return
  event.preventDefault()
  input.value?.focus()
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))
</script>

<template>
  <div class="search" role="search">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
    <button v-if="shut" type="button" class="search__shut" @click="$emit('locked')">
      Buscar una estructura <LockIcon />
    </button>
    <input
      v-else
      ref="input"
      v-model="query"
      type="text"
      role="combobox"
      inputmode="search"
      enterkeyhint="search"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      placeholder="Buscar una estructura"
      aria-label="Buscar una estructura"
      aria-autocomplete="list"
      aria-controls="atlas-results"
      :aria-expanded="showing"
      :aria-activedescendant="activeId"
      @input="typed"
      @focus="open = true; $emit('open')"
      @blur="open = false"
      @keydown="key"
    >
    <button type="button" class="search__hide" data-part="search" aria-label="Ocultar buscador" title="Ocultar buscador" @click="$emit('hide')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
    </button>
    <div v-show="showing" class="search__box">
      <p v-if="found.missing" class="search__none" role="status">«{{ found.missing }}» todavía no está en el modelo 3D.</p>
      <ul v-show="results.length" id="atlas-results" role="listbox" aria-label="Resultados">
        <li
          v-for="(h, i) in results"
          :id="`atlas-result-${i}`"
          :key="h.key"
          role="option"
          :aria-selected="i === active"
          @pointerdown.prevent
          @click="choose(h)"
        >
          <i :class="{ spot: h.point }" :style="{ '--of': systemInfo[systemOf(h)].color }" aria-hidden="true" />
          <span>
            {{ h.name }}
            <small>{{ about(h) }}</small>
            <small v-if="h.elsewhere" class="search__body">Está en el cuerpo de {{ bodyName(h.elsewhere) }}</small>
            <small v-if="lock(h)">{{ lock(h)?.text }}</small>
          </span>
          <LockIcon v-if="lock(h)" class="search__lock" />
        </li>
      </ul>
      <button v-if="found.hits.length > results.length" type="button" class="search__more" @pointerdown.prevent @click="every = true">
        Ver más resultados ({{ found.hits.length }})
      </button>
      <p v-if="!results.length && !found.missing" class="search__none" role="status">
        {{ ready ? 'No encontramos esa estructura. Probá con otra palabra.' : 'Esperá a que cargue el modelo.' }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.search {
  position: relative;
}

.search > svg {
  position: absolute;
  top: 14px;
  left: 15px;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--gris-ink);
  stroke-width: 2;
  stroke-linecap: round;
  pointer-events: none;
}

.search input {
  width: 100%;
  min-height: 48px;
  padding: 10px 50px 10px 44px;
  border: 1.5px solid var(--linea);
  border-radius: 26px;
  background: #fff;
  box-shadow: var(--shadow);
  color: var(--tinta);
  /* 16px or iOS zooms the page in when it gets the focus. */
  font-size: 16px;
}

.search__shut {
  display: flex;
  gap: 8px;
  align-items: center;
  width: 100%;
  min-height: 48px;
  padding: 10px 50px 10px 44px;
  border: 1.5px solid var(--linea);
  border-radius: 26px;
  background: #fff;
  box-shadow: var(--shadow);
  color: var(--gris-ink);
  font-size: 16px;
}

.search__hide {
  position: absolute;
  top: 2px;
  right: 4px;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: var(--gris-ink);
}

.search__hide:hover {
  color: var(--rojo-osc);
}

.search__hide svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.search input::placeholder {
  color: var(--gris-ink);
}

.search input:focus {
  border-color: var(--rojo);
  outline: 3px solid var(--marcador);
}

.search__box {
  position: absolute;
  inset: 54px 0 auto;
  max-height: min(440px, 56vh);
  overflow-y: auto;
  border: 1px solid var(--linea);
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 14px 34px -12px rgba(23, 21, 18, 0.3);
}

.search ul {
  margin: 0;
  padding: 4px 0;
  list-style: none;
}

.search li {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 48px;
  padding: 7px 14px;
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.25;
  cursor: pointer;
}

.search li:hover {
  background: var(--rosa-t);
}

.search li[aria-selected='true'] {
  background: var(--marcador);
}

.search li i {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--of);
}

/* A spot of something, not the thing. */
.search li i.spot {
  border: 3px solid var(--of);
  background: none;
}

.search small {
  display: block;
  color: var(--gris-ink);
  font-size: 12.5px;
  font-weight: 400;
}

.search li[aria-selected='true'] small {
  color: var(--tinta);
}

.search small.search__body {
  color: var(--rojo-osc);
  font-weight: 600;
}

.search__more {
  width: 100%;
  min-height: 48px;
  padding: 8px 14px;
  border-top: 1px solid var(--linea);
  color: var(--rojo-osc);
  font-size: 14px;
  font-weight: 700;
}

.search__more:hover {
  background: var(--rosa-t);
}

.search__lock {
  margin-left: auto;
  color: var(--gris-ink);
}

.search__none {
  margin: 0;
  padding: 14px 16px;
  font-size: 14px;
}
</style>
