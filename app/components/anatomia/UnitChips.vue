<script setup lang="ts" generic="Named extends { key: string; name: string }">
/** Anything that opens by its key. */
defineProps<{ units: Named[] }>()
defineEmits<{ choose: [unit: Named] }>()
</script>

<template>
  <div class="chips">
    <button v-for="u in units" :key="u.key" type="button" :data-key="u.key" @click="$emit('choose', u)">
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
