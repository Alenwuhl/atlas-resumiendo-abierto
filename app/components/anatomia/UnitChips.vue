<script setup lang="ts">
import type { Unit } from '~/utils/anatomia/study'

defineProps<{ units: Unit[] }>()
defineEmits<{ choose: [unit: Unit] }>()
</script>

<template>
  <div class="chips">
    <button v-for="u in units" :key="u.key" type="button" @click="$emit('choose', u)">
      {{ u.name }}
    </button>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chips button {
  min-height: 34px;
  padding: 4px 12px;
  border: 1px solid var(--linea);
  border-radius: 20px;
  background: #fff;
  color: var(--tinta);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
}

.chips button:hover {
  border-color: var(--rojo);
  color: var(--rojo-osc);
}

@media (max-width: 900px), (pointer: coarse) {
  .chips button {
    min-height: 44px;
  }
}
</style>
