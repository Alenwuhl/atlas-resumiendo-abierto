<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { regionInfo, systemInfo } from '~/utils/anatomia/catalog'
import type { Lock } from '~/utils/anatomia/parts'
import type { Unit } from '~/utils/anatomia/study'
import LockIcon from './LockIcon.vue'

const props = defineProps<{
  find: (query: string) => Unit[]
  ready: boolean
  lock: (unit: Unit) => Lock | null
  /** The search itself isn't open. */
  shut?: boolean
}>()
const emit = defineEmits<{ choose: [unit: Unit]; open: []; hide: []; locked: [] }>()

const query = ref('')
const open = ref(false)
const active = ref(0)
const input = ref<HTMLInputElement>()

const results = computed(() => (props.ready ? props.find(query.value) : []))
const showing = computed(() => open.value && query.value.trim() !== '')
const activeId = computed(() =>
  showing.value && results.value[active.value] ? `atlas-result-${active.value}` : undefined,
)

function choose(unit: Unit | undefined) {
  if (!unit) return
  query.value = ''
  open.value = false
  input.value?.blur()
  emit('choose', unit)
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
      <ul v-show="results.length" id="atlas-results" role="listbox" aria-label="Resultados">
        <li
          v-for="(u, i) in results"
          :id="`atlas-result-${i}`"
          :key="u.key"
          role="option"
          :aria-selected="i === active"
          @pointerdown.prevent
          @click="choose(u)"
        >
          <i :style="{ background: systemInfo[u.system].color }" aria-hidden="true" />
          <span>
            {{ u.name }}
            <small>
              {{ systemInfo[u.system].one }}, {{ regionInfo[u.region].name.toLowerCase()
              }}{{ u.aka ? `. También: ${u.aka}` : '' }}
            </small>
            <small v-if="lock(u)">{{ lock(u)?.text }}</small>
          </span>
          <LockIcon v-if="lock(u)" class="search__lock" />
        </li>
      </ul>
      <p v-if="!results.length" class="search__none" role="status">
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
