<script setup lang="ts" generic="T extends string | number">
import LockIcon from './LockIcon.vue'

defineProps<{
  label: string
  hideLabel?: boolean
  options: Array<{ key: T; name: string; locked?: boolean }>
  value: T
}>()
defineEmits<{ choose: [key: T] }>()
const id = useId()
</script>

<template>
  <div>
    <p :id="id" class="label" :class="{ sr: hideLabel }">{{ label }}</p>
    <div class="segments" role="group" :aria-labelledby="id">
      <button
        v-for="o in options"
        :key="o.key"
        type="button"
        :aria-pressed="value === o.key"
        @click="$emit('choose', o.key)"
      >
        {{ o.name }}<LockIcon v-if="o.locked" class="segments__lock" /><span v-if="o.locked" class="sr">, con candado</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.label {
  margin: 0 0 5px;
  font-size: 13px;
  font-weight: 600;
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.segments {
  display: flex;
  padding: 3px;
  border: 1px solid var(--linea);
  border-radius: 12px;
  background: #fff;
}

.segments button {
  flex: 1 1 auto;
  min-height: 38px;
  padding: 0 6px;
  border-radius: 9px;
  color: var(--tinta);
  font-size: 13.5px;
  font-weight: 600;
}

.segments__lock {
  width: 14px;
  height: 14px;
  margin-left: 4px;
  vertical-align: -2px;
}

.segments button:hover {
  background: var(--rosa-t);
}

.segments button[aria-pressed='true'] {
  background: var(--marcador);
  color: var(--rojo-osc);
}

@media (max-width: 900px), (pointer: coarse) {
  .segments button {
    min-height: 44px;
  }
}
</style>
