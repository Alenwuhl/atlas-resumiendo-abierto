<script setup lang="ts">
import { computed } from 'vue'
import type { Cut, Tool } from '~/composables/useAtlas'
import { CUTS, type CutAxis, FUNCTION_COLORS, NO_DATA, type Palette } from '~/utils/anatomia/tools'

// The settings of the tool that is open. Closing it puts the body back together.
const props = defineProps<{
  tool: Tool
  cut: Cut
  spread: number
  palette: Palette
  nerves: Map<string, string>
  /** The parts of what is isolated, each with its colour. Null with the whole body. */
  parts: Array<{ name: string; color: string }> | null
  /** There are muscles among them. */
  muscles: boolean
}>()
defineEmits<{
  cut: [next: Partial<Cut>]
  spread: [amount: number]
  palette: [palette: Palette]
  close: []
}>()

const TITLES = computed<Record<Tool, string>>(() => ({
  cut: 'Corte',
  spread: props.parts ? 'Separar sus partes' : 'Separar las piezas',
  colors: props.parts ? 'Color de sus partes' : 'Color de los músculos',
}))
const AXES = Object.entries(CUTS).map(([key, c]) => ({ key: key as CutAxis, name: c.name }))
const PALETTES: Array<{ key: Palette; name: string; hint: string }> = [
  { key: 'parts', name: 'Por parte', hint: 'Un color para cada parte, solo para distinguirlas.' },
  { key: 'natural', name: 'Natural', hint: 'Tonos de tejido, con los tendones aparte.' },
  {
    key: 'function',
    name: 'Función',
    hint: 'Función principal de cada músculo, según el modelo Z-Anatomy.',
  },
  { key: 'nerve', name: 'Nervio', hint: 'Nervio de cada músculo, según su ficha. Acá las fichas no vienen.' },
]
const palettes = computed(() =>
  PALETTES.filter(({ key }) =>
    key === 'parts'
      ? (props.parts?.length ?? 0) > 1
      : key === 'natural' || !props.parts || props.muscles,
  ),
)
const hint = computed(() => PALETTES.find((p) => p.key === props.palette)?.hint)
const legend = computed(() => {
  if (props.palette === 'natural') return []
  if (props.palette === 'parts') return props.parts ?? []
  const known =
    props.palette === 'function'
      ? Object.values(FUNCTION_COLORS)
      : [...props.nerves]
          .map(([name, color]) => ({ name, color }))
          .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return [...known, { name: 'Sin dato', color: NO_DATA }]
})
const value = (event: Event) => Number((event.target as HTMLInputElement).value)
</script>

<template>
  <section class="tool" :class="{ 'tool--wide': legend.length && tool === 'colors' }" :aria-label="TITLES[tool]">
    <div class="tool__top">
      <h3>{{ TITLES[tool] }}</h3>
      <button type="button" class="tool__close" @click="$emit('close')">
        {{ tool === 'cut' ? 'Quitar corte' : tool === 'spread' ? 'Volver a juntar' : 'Cerrar' }}
      </button>
    </div>
    <template v-if="tool === 'cut'">
      <div class="seg" role="group" aria-label="Plano del corte">
        <button
          v-for="a in AXES"
          :key="a.key"
          type="button"
          :aria-pressed="cut.axis === a.key"
          @click="$emit('cut', { axis: a.key })"
        >
          {{ a.name }}
        </button>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        aria-label="Avance del corte"
        :value="cut.advance"
        :style="{ '--fill': `${cut.advance}%` }"
        @input="$emit('cut', { advance: value($event) })"
      >
      <div class="under">
        <p>{{ CUTS[cut.axis].hint }}</p>
        <button type="button" class="flip" :aria-pressed="cut.flipped" @click="$emit('cut', { flipped: !cut.flipped })">
          Invertir
        </button>
      </div>
    </template>
    <template v-else-if="tool === 'spread'">
      <input
        type="range"
        min="0"
        max="100"
        aria-label="Separación"
        :value="spread"
        :style="{ '--fill': `${spread}%` }"
        @input="$emit('spread', value($event))"
      >
      <p>{{ parts ? 'Cada parte se aleja del centro, para verlas una por una.' : 'Cada estructura se aleja para ver qué hay detrás.' }}</p>
    </template>
    <template v-else>
      <div class="seg" role="group" aria-label="Color según">
        <button
          v-for="p in palettes"
          :key="p.key"
          type="button"
          :aria-pressed="palette === p.key"
          @click="$emit('palette', p.key)"
        >
          {{ p.name }}
        </button>
      </div>
      <ul v-if="legend.length" class="legend">
        <li v-for="l in legend" :key="l.name"><i :style="{ background: l.color }" aria-hidden="true" />{{ l.name }}</li>
      </ul>
      <p>{{ hint }}</p>
    </template>
  </section>
</template>

<style scoped>
.tool {
  width: min(440px, 100%);
  margin: 0 auto;
  padding: 6px 16px 12px;
  border: 1px solid var(--linea);
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--shadow);
  pointer-events: auto;
}

.tool--wide {
  width: min(680px, 100%);
}

.tool__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tool h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.tool__close {
  min-height: 40px;
  color: var(--rojo-osc);
  font-size: 13px;
  font-weight: 600;
}

.tool p {
  margin: 4px 0 0;
  color: var(--gris-ink);
  font-size: 13px;
}

.seg {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 11px;
  background: var(--crema);
}

.seg button {
  flex: 1;
  min-height: 38px;
  padding: 0 8px;
  border-radius: 9px;
  color: var(--tinta);
  font-size: 13px;
  font-weight: 600;
}

.seg button[aria-pressed='true'] {
  background: #fff;
  color: var(--rojo-osc);
  box-shadow: 0 1px 3px rgba(23, 21, 18, 0.18);
}

.under {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.flip {
  flex: none;
  min-height: 36px;
  padding: 0 14px;
  border: 1.5px solid var(--linea);
  border-radius: 9px;
  color: var(--tinta);
  font-size: 13px;
  font-weight: 600;
}

.flip[aria-pressed='true'] {
  border-color: var(--rojo);
  background: var(--marcador);
  color: var(--rojo-osc);
}

.legend {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: 4px 12px;
  max-height: 148px;
  margin: 10px 0 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  font-size: 13px;
  line-height: 1.25;
}

.legend li {
  display: flex;
  align-items: center;
  gap: 6px;
}

.legend i {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 3px;
}

input[type='range'] {
  display: block;
  appearance: none;
  width: 100%;
  height: 36px;
  margin: 0;
  background: none;
  cursor: pointer;
}

input[type='range']::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--rojo) var(--fill), var(--linea) var(--fill));
}

input[type='range']::-moz-range-track {
  height: 6px;
  border-radius: 6px;
  background: var(--linea);
}

input[type='range']::-moz-range-progress {
  height: 6px;
  border-radius: 6px;
  background: var(--rojo);
}

input[type='range']::-webkit-slider-thumb {
  appearance: none;
  width: 24px;
  height: 24px;
  margin-top: -9px;
  border: 2px solid var(--rojo);
  border-radius: 50%;
  background: #fff;
}

input[type='range']::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border: 2px solid var(--rojo);
  border-radius: 50%;
  background: #fff;
}

@media (max-width: 900px), (pointer: coarse) {
  .seg button,
  .flip,
  .tool__close,
  input[type='range'] {
    min-height: 44px;
  }

  .tool {
    width: 100%;
    box-shadow: none;
  }

  .legend {
    max-height: 92px;
  }
}
</style>
