<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import type { Motion } from '~/utils/anatomia/engine'

// Move around the body without turning it. Hold to keep going; a short press or
// the keyboard takes one step.
defineProps<{
  /** No room beside the body: one row under it. */
  row?: boolean
}>()
const emit = defineEmits<{
  hold: [motion: Motion]
  release: []
  nudge: [motion: Motion]
  hide: []
}>()

const BUTTONS: Array<{ id: string; label: string; motion: Motion; path: string }> = [
  { id: 'up', label: 'Subir', motion: { up: 1 }, path: 'M6 15l6-6 6 6' },
  { id: 'left', label: 'Mover a la izquierda', motion: { right: -1 }, path: 'M15 6l-6 6 6 6' },
  { id: 'right', label: 'Mover a la derecha', motion: { right: 1 }, path: 'M9 6l6 6-6 6' },
  { id: 'down', label: 'Bajar', motion: { up: -1 }, path: 'M6 9l6 6 6-6' },
  { id: 'in', label: 'Acercar', motion: { zoom: 1 }, path: 'M12 5v14M5 12h14' },
  { id: 'out', label: 'Alejar', motion: { zoom: -1 }, path: 'M5 12h14' },
]

const HOLD_AFTER_MS = 180
let timer: ReturnType<typeof setTimeout> | undefined
let holding = false

function press(event: PointerEvent, motion: Motion) {
  if (event.button !== 0) return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  clearTimeout(timer)
  holding = false
  timer = setTimeout(() => {
    holding = true
    emit('hold', motion)
  }, HOLD_AFTER_MS)
}

function lift() {
  clearTimeout(timer)
  if (holding) emit('release')
}

/** Fires after `lift`, and alone when it comes from the keyboard. */
function click(motion: Motion) {
  if (!holding) emit('nudge', motion)
  holding = false
}

onBeforeUnmount(lift)
</script>

<template>
  <div class="move" :class="{ 'move--row': row }" role="group" aria-label="Moverte por el cuerpo">
    <button
      v-for="b in BUTTONS"
      :key="b.id"
      type="button"
      :class="`move__${b.id}`"
      :aria-label="b.label"
      :title="b.label"
      @pointerdown="press($event, b.motion)"
      @pointerup="lift"
      @pointercancel="lift"
      @lostpointercapture="lift"
      @contextmenu.prevent
      @click="click(b.motion)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="b.path" /></svg>
    </button>
    <button type="button" class="move__hide" data-part="move" aria-label="Ocultar flechas y zoom" title="Ocultar flechas y zoom" @click="$emit('hide')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6 6-6M5 18h14" /></svg>
    </button>
  </div>
</template>

<style scoped>
.move {
  display: grid;
  grid-template:
    'out up in' 40px
    'left down right' 40px
    'hide hide hide' 28px / 40px 40px 40px;
  justify-items: center;
  gap: 2px;
}

.move__up {
  grid-area: up;
}
.move__left {
  grid-area: left;
}
.move__right {
  grid-area: right;
}
.move__down {
  grid-area: down;
}
.move__in {
  grid-area: in;
}
.move__out {
  grid-area: out;
}

.move button {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--linea);
  border-radius: 11px;
  background: #fff;
  box-shadow: var(--shadow);
  color: var(--tinta);
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.move button:hover {
  color: var(--rojo-osc);
  border-color: var(--rojo);
}

.move button:active {
  background: var(--marcador);
}

.move svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.move .move__hide {
  grid-area: hide;
  width: 100%;
  height: 28px;
  color: var(--gris-ink);
}

.move--row {
  grid-template: 'left up down right out in hide' 40px / 40px 40px 40px 40px 40px 40px 40px;
  justify-content: center;
  gap: 4px;
  pointer-events: none;
}

.move--row button {
  pointer-events: auto;
}

.move--row .move__hide {
  height: 40px;
}

@media (max-width: 900px) {
  /* Sideways is two fingers on a phone: these four are the ones always needed. */
  .move {
    grid-template: 'up' 'down' 'in' 'out' 'hide' / 44px;
    gap: 4px;
  }

  .move button,
  .move .move__hide {
    width: 44px;
    height: 44px;
  }

  .move .move__left,
  .move .move__right {
    display: none;
  }
}
</style>
