<script setup lang="ts">
import { SEXES } from '~/utils/anatomia/catalog'
import type { Sex } from '~/utils/anatomia/types'
import LockIcon from './LockIcon.vue'

defineProps<{ sex: Sex; loading: boolean; locked?: boolean }>()
defineEmits<{ choose: [sex: Sex] }>()
</script>

<template>
  <div class="sex" role="group" aria-label="Cuerpo" :aria-busy="loading">
    <button
      v-for="s in SEXES"
      :key="s.key"
      type="button"
      :aria-pressed="sex === s.key"
      :disabled="loading"
      @click="$emit('choose', s.key)"
    >
      {{ s.key === 'f' && loading ? 'Cargando…' : s.name }}<LockIcon v-if="s.key === 'f' && locked" class="sex__lock" />
    </button>
  </div>
</template>

<style scoped>
.sex {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  border: 1px solid var(--linea);
  border-radius: 12px;
  background: #fff;
}

.sex button {
  min-height: 38px;
  padding: 0 12px;
  border-radius: 9px;
  color: var(--tinta);
  font-size: 14px;
  font-weight: 600;
}

.sex__lock {
  width: 15px;
  height: 15px;
  margin-left: 6px;
  vertical-align: -2px;
}

.sex button:hover:not(:disabled) {
  background: var(--rosa-t);
}

.sex button[aria-pressed='true'] {
  background: var(--marcador);
  color: var(--rojo-osc);
}

@media (max-width: 900px), (pointer: coarse) {
  .sex button {
    min-height: 44px;
  }
}
</style>
