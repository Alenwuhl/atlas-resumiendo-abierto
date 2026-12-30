<script setup lang="ts">
import { computed } from 'vue'
import { chosenTitle, type Selection, type Step } from '~/composables/useAtlas'

// From a part to what it is a part of, and to the ones next to it.
const props = defineProps<{
  selection: Selection
  trail: Step[]
  beside: Array<{ key: string; name: string }>
}>()
defineEmits<{ back: [level: number]; beside: [item: { key: string; name: string }] }>()

const last = computed(() => props.trail.at(-1))
/** Only what holds the chosen one, step by step: what is just related to it isn't a path. */
const path = computed(() => {
  const from = props.trail.findLastIndex((s) => !s.part) + 1
  return props.trail
    .slice(from)
    .map((s, i) => ({ name: chosenTitle(s.selection), level: from + i }))
})
const at = computed(() => {
  const { point, part, unit } = props.selection
  return props.beside.findIndex((b) => b.key === (point?.key ?? part ?? unit.key))
})
const next = computed(() => {
  const { beside } = props
  if (at.value < 0 || beside.length < 2) return null
  const pick = (by: number) => beside[(at.value + by + beside.length) % beside.length]
  return { before: pick(-1), after: pick(1) }
})
</script>

<template>
  <nav v-if="last" class="way" aria-label="Camino de vuelta">
    <button type="button" class="way__back" @click="$emit('back', trail.length - 1)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      <span>Volver a {{ chosenTitle(last.selection) }}</span>
    </button>
    <div v-if="path.length && next?.before && next.after" class="way__beside" role="group" aria-label="Otras partes">
      <button type="button" :aria-label="`Parte previa: ${next.before.name}`" :title="next.before.name" @click="$emit('beside', next.before)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <span>{{ at + 1 }} de {{ beside.length }}</span>
      <button type="button" :aria-label="`Parte siguiente: ${next.after.name}`" :title="next.after.name" @click="$emit('beside', next.after)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    </div>
    <ol v-if="path.length">
      <li v-for="p in path" :key="p.level">
        <button type="button" @click="$emit('back', p.level)">{{ p.name }}</button>
      </li>
      <li aria-current="location">{{ chosenTitle(selection) }}</li>
    </ol>
  </nav>
</template>

<style scoped>
.way {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--linea);
}

.way svg {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.way__back {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 140px;
  min-height: 44px;
  padding: 6px 12px 6px 8px;
  border: 1.5px solid var(--rojo);
  border-radius: 10px;
  background: var(--rosa-t);
  color: var(--rojo-osc);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.2;
  text-align: left;
}

.way__back:hover {
  background: var(--marcador);
}

ol {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--gris-ink);
  font-size: 13px;
  line-height: 1.25;
}

li + li::before {
  margin: 0 6px;
  content: '›';
}

li button {
  min-height: 32px;
  color: var(--rojo-osc);
  font-weight: 600;
  text-align: left;
  text-decoration: underline;
}

.way__beside {
  display: flex;
  flex: none;
  align-items: center;
  color: var(--gris-ink);
  font-size: 13px;
  white-space: nowrap;
}

.way__beside button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 44px;
  border-radius: 9px;
  color: var(--rojo-osc);
}

.way__beside button:hover {
  background: var(--rosa-t);
}

@media (max-width: 900px), (pointer: coarse) {
  li button {
    min-height: 44px;
  }

  .way__beside button {
    width: 44px;
  }
}
</style>
