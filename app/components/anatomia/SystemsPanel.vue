<script setup lang="ts">
import { computed } from 'vue'
import { DEPTH_LABELS, SYSTEMS } from '~/utils/anatomia/catalog'
import type { Lock } from '~/utils/anatomia/parts'
import type { SystemKey } from '~/utils/anatomia/types'
import { type AtlasView, depthOf, isOnlySystem, isWrap, showsSystem } from '~/utils/anatomia/view'
import LockIcon from './LockIcon.vue'

const props = defineProps<{
  view: AtlasView
  thumbs: Partial<Record<SystemKey, string>>
  loading: Set<SystemKey>
  locks: Partial<Record<SystemKey, Lock>>
  /** How many structures of each were hidden or made transparent. */
  altered: Partial<Record<SystemKey, number>>
  /** How many of each go with what is isolated. Null while it isn't known. */
  nearby: Record<SystemKey, number> | null
  /** Why there are none, when there is something to say. */
  absent: Partial<Record<SystemKey, string>>
  /** It couldn't be downloaded. */
  nearbyFailed: boolean
  /** Because there is a new version of the atlas. */
  outdated: boolean
}>()
defineEmits<{
  toggle: [key: SystemKey, on: boolean]
  only: [key: SystemKey]
  depth: [value: number]
  locked: [key: SystemKey]
  every: [keys: SystemKey[], on: boolean]
  complete: [key: SystemKey]
  retry: []
  update: []
}>()

/** With something isolated, those that have something to add. */
const open = computed(() =>
  SYSTEMS.map((s) => s.key).filter(
    (key) => !props.locks[key] && (!aside.value || Boolean(props.nearby?.[key])),
  ),
)
const none = (key: SystemKey) => aside.value !== null && props.nearby?.[key] === 0
const waiting = computed(() => aside.value !== null && !props.nearby)
const nothing = (key: SystemKey, name: string) =>
  props.absent[key] ??
  `No hay ${name.toLowerCase().replace(' y ', ' ni ')} junto a ${aside.value} en este modelo`
const on = computed(() => open.value.filter((key) => showsSystem(props.view, key)).length)
/** With something isolated, the systems are what goes around it. */
const aside = computed(() => (props.view.isolated ? props.view.aside.name : null))
/** Something is missing inside a system that is on. */
const missing = (key: SystemKey) =>
  !aside.value &&
  props.view.systems[key] &&
  !props.locks[key] &&
  (Boolean(props.altered[key]) ||
    (isWrap(key) && props.view.sheerWraps) ||
    (key === 'm' && props.view.depth > 1))
const state = computed(() => {
  if (!on.value) return 'none'
  if (aside.value) return on.value === open.value.length ? 'all' : 'some'
  return on.value === open.value.length &&
    !open.value.some((key) => missing(key) && !(isWrap(key) && !props.altered[key]))
    ? 'all'
    : 'some'
})
</script>

<template>
  <p v-if="aside" class="around">Prendé un sistema para sumar lo que va con <b>{{ aside }}</b>. El resto está en Ver todo el cuerpo.</p>
  <p v-if="aside && nearbyFailed && outdated" class="around around--failed" role="alert">
    Hay una versión nueva del atlas.
    <button type="button" @click="$emit('update')">Actualizar</button>
  </p>
  <p v-else-if="aside && nearbyFailed" class="around around--failed" role="alert">
    No pudimos cargar qué va con {{ aside }}.
    <button type="button" @click="$emit('retry')">Reintentar</button>
  </p>
  <p v-else-if="waiting" class="around" role="status">Buscando qué va con {{ aside }}…</p>
  <div v-if="open.length" class="every" role="group" aria-label="Todos los sistemas">
    <span class="every__state" role="status">
      <i :class="`mark mark--${state}`" aria-hidden="true" />
      {{ state === 'none' ? (aside ? 'Ninguno sumado' : 'No se ve ninguno') : state === 'all' ? 'Se ve todo' : aside ? `Sumaste ${on} de ${open.length}` : `Se ven ${on} de ${open.length}` }}
    </span>
    <button type="button" :disabled="state === 'all' || loading.size > 0" @click="$emit('every', open, true)">
      {{ aside ? 'Sumar todo' : 'Ver todo' }}
    </button>
    <button type="button" :disabled="state === 'none'" @click="$emit('every', open, false)">
      {{ aside ? 'Quitar todo' : 'Ocultar todo' }}
    </button>
  </div>
  <ul class="systems">
    <li v-for="s in SYSTEMS" :key="s.key">
      <button v-if="locks[s.key]" type="button" class="system system--locked" @click="$emit('locked', s.key)">
        <span class="system__thumb"><LockIcon /></span>
        <span class="system__closed">
          {{ s.name }}
          <small>{{ locks[s.key]?.text }}</small>
        </span>
      </button>
      <div v-else class="system" :class="{ 'system--off': !showsSystem(view, s.key) || none(s.key) }">
        <img v-if="thumbs[s.key]" class="system__thumb" :src="thumbs[s.key]" alt="">
        <span v-else class="system__thumb" aria-hidden="true"><i :style="{ background: s.color }" /></span>
        <Switch
          class="system__switch"
          :model-value="showsSystem(view, s.key) && !none(s.key)"
          :aria-describedby="aside && nearby ? `goes-with-${s.key}` : undefined"
          :label="s.name"
          :disabled="waiting || none(s.key) || (loading.has(s.key) && !showsSystem(view, s.key))"
          @update:model-value="$emit('toggle', s.key, $event)"
        />
        <button
          type="button"
          class="system__only"
          :disabled="waiting || none(s.key)"
          :aria-pressed="isOnlySystem(view, s.key)"
          :aria-label="aside ? `Sumar solo: ${s.name}` : `Ver solo: ${s.name}`"
          @click="$emit('only', s.key)"
        >
          Solo
        </button>
      </div>
      <p v-if="aside && nearby && !locks[s.key]" :id="`goes-with-${s.key}`" class="system__note" :class="{ 'system__note--none': none(s.key) }">
        {{ none(s.key) ? nothing(s.key, s.name) : `${nearby[s.key]} de ${aside}` }}
      </p>
      <p v-if="loading.has(s.key) && !locks[s.key]" class="system__note" role="status">Cargando…</p>
      <p v-if="missing(s.key)" class="system__part">
        <template v-if="!altered[s.key] && isWrap(s.key)">Transparente, para ver debajo</template>
        <template v-else>{{ altered[s.key] ? `${altered[s.key]} sin ver del todo` : 'Se ve una parte' }}</template>
        <button type="button" :aria-label="`${!altered[s.key] && isWrap(s.key) ? 'Ver opaca' : 'Ver todo'}: ${s.name}`" @click="$emit('complete', s.key)">
          {{ !altered[s.key] && isWrap(s.key) ? 'Opaca' : 'Ver todo' }}
        </button>
      </p>
      <div v-if="s.key === 'm' && showsSystem(view, 'm') && !locks.m" class="depth">
        <label for="atlas-depth">Profundidad</label>
        <output for="atlas-depth">{{ DEPTH_LABELS[depthOf(view) - 1] }}</output>
        <input
          id="atlas-depth"
          type="range"
          min="1"
          max="3"
          step="1"
          :value="depthOf(view)"
          :aria-valuetext="DEPTH_LABELS[depthOf(view) - 1]"
          :style="{ '--fill': `${(depthOf(view) - 1) * 50}%` }"
          @input="$emit('depth', Number(($event.target as HTMLInputElement).value))"
        >
      </div>
    </li>
  </ul>
</template>

<style scoped>
.around {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.35;
}

.around--failed button {
  min-height: 44px;
  padding: 0 4px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}

.every {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}

.every__state {
  display: flex;
  flex: 1 0 118px;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 600;
}

.every button {
  flex: 1 0 auto;
  min-height: 36px;
  padding: 0 10px;
  border: 1.5px solid var(--linea);
  border-radius: 9px;
  background: #fff;
  color: var(--rojo-osc);
  font-size: 13px;
  font-weight: 700;
}

.every button:hover:not(:disabled) {
  border-color: var(--rojo);
}

.every button:disabled {
  color: var(--gris-ink);
  cursor: default;
}

/* All, some or none, like a box to tick. */
.mark {
  position: relative;
  flex: none;
  width: 16px;
  height: 16px;
  border: 2px solid var(--rojo);
  border-radius: 5px;
}

.mark--all {
  background: var(--rojo);
}

.mark--some::after {
  position: absolute;
  inset: 4px 2px;
  border-radius: 2px;
  background: var(--rojo);
  content: '';
}

.mark--none {
  border-color: var(--gris);
}

@media (min-width: 901px) {
  .every__state {
    flex-basis: 100%;
  }
}

.system__part {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 4px 0 48px;
  color: var(--gris-ink);
  font-size: 12.5px;
}

.system__part button {
  min-height: 36px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}

.systems {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.system {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 11px;
}

.system:hover {
  background: var(--rosa-t);
}

.system__thumb {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--linea-f);
  object-fit: cover;
}

.system__thumb i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}

.system--off .system__thumb {
  filter: grayscale(1);
  opacity: 0.5;
}

.system--locked {
  width: 100%;
  padding: 0;
  min-height: 48px;
  color: var(--gris-ink);
  text-align: left;
}

.system__closed {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.25;
}

.system__closed small {
  display: block;
  font-size: 12.5px;
  font-weight: 400;
}

.system__switch {
  flex: 1;
  flex-direction: row-reverse;
  justify-content: space-between;
  min-width: 0;
  min-height: 40px;
  text-align: left;
}

.system__switch :deep(.switch__label) {
  font-weight: 600;
  font-size: 13.5px;
  line-height: 1.2;
}

.system--off .system__switch :deep(.switch__label) {
  color: var(--gris-ink);
}

/* On is the brand's red here: green means "paid" and "done" in this app. */
.system__switch :deep(.switch__track) {
  background: var(--gris);
}

.system__switch :deep(.switch__track--on) {
  background: var(--rojo);
}

.system__only {
  flex: none;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--rosa);
  border-radius: 20px;
  background: #fff;
  color: var(--rojo-osc);
  font-size: 12px;
  font-weight: 700;
}

.system__only:disabled {
  border-color: var(--linea);
  color: var(--gris-ink);
  cursor: default;
}

.system__only:hover:not(:disabled) {
  border-color: var(--rojo);
}

.system__only[aria-pressed='true'] {
  background: var(--marcador);
  border-color: var(--rojo);
}

.system__note {
  margin: 0 0 4px 48px;
  color: var(--gris-ink);
  font-size: 12px;
}

.depth {
  display: grid;
  grid-template-columns: auto 1fr;
  padding: 2px 4px 6px 48px;
  font-size: 12.5px;
}

.depth label {
  color: var(--gris-ink);
}

.depth output {
  text-align: right;
  font-weight: 600;
}

.depth input {
  grid-column: 1 / -1;
  appearance: none;
  width: 100%;
  height: 28px;
  margin: 0;
  background: none;
  cursor: pointer;
}

.depth input::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--rojo) var(--fill), var(--linea) var(--fill));
}

.depth input::-moz-range-track {
  height: 6px;
  border-radius: 6px;
  background: var(--linea);
}

.depth input::-moz-range-progress {
  height: 6px;
  border-radius: 6px;
  background: var(--rojo);
}

.depth input::-webkit-slider-thumb {
  appearance: none;
  width: 22px;
  height: 22px;
  margin-top: -8px;
  border: 2px solid var(--rojo);
  border-radius: 50%;
  background: #fff;
}

.depth input::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border: 2px solid var(--rojo);
  border-radius: 50%;
  background: #fff;
}

@media (max-width: 1240px) and (min-width: 901px) {
  .system__thumb {
    width: 32px;
    height: 32px;
  }

  .system,
  .system__switch {
    gap: 6px;
  }

  .system__only {
    padding: 0 7px;
  }

  .system__note,
  .depth {
    margin-left: 0;
    padding-left: 38px;
  }
}

@media (max-width: 900px), (pointer: coarse) {
  .system__switch,
  .system__part button,
  .every button,
  .system__only {
    min-height: 44px;
  }

  .system__only {
    padding: 0 14px;
  }

  .depth input {
    height: 44px;
  }

  .depth input::-webkit-slider-thumb {
    width: 26px;
    height: 26px;
    margin-top: -10px;
  }
}
</style>
