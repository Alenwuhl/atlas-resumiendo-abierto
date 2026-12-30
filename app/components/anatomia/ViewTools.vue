<script setup lang="ts">
import type { Facing, Tool } from '~/composables/useAtlas'
import type { FeatureKey, Lock } from '~/utils/anatomia/parts'
import LockIcon from './LockIcon.vue'

const props = defineProps<{
  facing: Facing | null
  canUndo: boolean
  tool: Tool | null
  seeThrough: boolean
  /** One under the other, for the sides of the screen. */
  upright?: boolean
  /** What isn't open. Pressing it says how to open it. */
  locks: Partial<Record<FeatureKey, Lock>>
  /** Tools with nothing to do now, and why. Pressing one says it. */
  idle: Partial<Record<Tool, string>>
}>()
const emit = defineEmits<{
  look: [from: Facing]
  undo: []
  reset: []
  tool: [tool: Tool | null]
  seeThrough: []
  locked: [key: FeatureKey]
  why: [reason: string]
}>()

const TOOLS: Array<{ key: Tool; label: string }> = [
  { key: 'cut', label: 'Corte' },
  { key: 'spread', label: 'Separar' },
  { key: 'colors', label: 'Colores' },
]

function press(key: Tool) {
  const why = props.idle[key]
  if (props.locks[key]) emit('locked', key)
  else if (why) emit('why', why)
  else emit('tool', props.tool === key ? null : key)
}

const VIEWS: Array<{ key: Facing; label: string }> = [
  { key: 'double', label: 'Doble' },
  { key: 'anterior', label: 'Anterior' },
  { key: 'posterior', label: 'Posterior' },
  { key: 'lateral', label: 'Lateral' },
]
</script>

<template>
  <div class="tools" :class="{ 'tools--upright': upright }">
    <slot />
    <div class="group" role="group" aria-label="Vista">
      <button
        v-for="v in VIEWS"
        :key="v.key"
        type="button"
        :aria-pressed="v.key === 'double' && locks.double ? undefined : facing === v.key"
        @click="v.key === 'double' && locks.double ? $emit('locked', 'double') : $emit('look', v.key)"
      >
        {{ v.label }}<LockIcon v-if="v.key === 'double' && locks.double" /><span v-if="v.key === 'double' && locks.double" class="sr">, con candado</span>
      </button>
    </div>
    <div class="group" role="group" aria-label="Herramientas">
      <button type="button" :aria-pressed="locks.sheer ? undefined : seeThrough" @click="locks.sheer ? $emit('locked', 'sheer') : $emit('seeThrough')">
        Transparencia<LockIcon v-if="locks.sheer" /><span v-if="locks.sheer" class="sr">, con candado</span>
      </button>
      <button
        v-for="t in TOOLS"
        :key="t.key"
        type="button"
        :aria-pressed="locks[t.key] ? undefined : tool === t.key"
        :aria-disabled="!locks[t.key] && idle[t.key] ? true : undefined"
        :title="locks[t.key] ? undefined : idle[t.key]"
        @click="press(t.key)"
      >
        {{ t.label }}<LockIcon v-if="locks[t.key]" /><span v-if="locks[t.key]" class="sr">, con candado</span>
      </button>
    </div>
    <div class="group">
      <button type="button" :disabled="!canUndo" @click="$emit('undo')">Deshacer</button>
      <button type="button" @click="$emit('reset')">Reiniciar</button>
    </div>
  </div>
</template>

<style scoped>
.tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.group {
  display: flex;
  padding: 3px;
  border: 1px solid var(--linea);
  border-radius: 12px;
  background: #fff;
  box-shadow: var(--shadow);
}

.group button {
  min-height: 40px;
  padding: 0 10px;
  border-radius: 9px;
  color: var(--tinta);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.group .lock {
  width: 15px;
  height: 15px;
  margin-left: 4px;
  vertical-align: -2px;
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.group button[aria-disabled='true'] {
  color: var(--gris-ink);
  font-weight: 500;
  text-decoration: line-through;
}

.group button:hover:not(:disabled, [aria-disabled='true']) {
  background: var(--rosa-t);
  color: var(--rojo-osc);
}

.group button:disabled {
  color: var(--gris-ink);
  font-weight: 500;
  opacity: 0.7;
  cursor: default;
}

.group button[aria-pressed='true'] {
  background: var(--marcador);
  color: var(--rojo-osc);
}

.tools--upright {
  flex-flow: column;
  justify-content: flex-start;
}

.tools--upright .group {
  flex-direction: column;
}

.tools--upright .group button {
  text-align: left;
}

@media (max-width: 900px), (pointer: coarse) {
  .group button {
    min-height: 44px;
  }
}

@media (max-width: 900px) {
  .group {
    flex: 1 1 100%;
    box-shadow: none;
  }

  .group button {
    flex: 1;
    padding: 0 6px;
  }
}
</style>
