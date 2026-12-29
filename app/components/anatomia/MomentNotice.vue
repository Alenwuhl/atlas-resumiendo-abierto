<script setup lang="ts">
import MomentoPegado from '~/components/MomentoPegado.vue'
import type { MomentKey } from '~~/shared/stickers'

defineProps<{ name: MomentKey; values: Record<string, string>; action?: string }>()
defineEmits<{ act: []; close: [] }>()
</script>

<template>
  <section class="notice" role="status">
    <MomentoPegado :key="name" :name="name" :values="values" style="--sticker: 120px" />
    <Button v-if="action" @click="$emit('act')">{{ action }}</Button>
    <button type="button" class="notice__close" aria-label="Cerrar el aviso" @click="$emit('close')">×</button>
  </section>
</template>

<style scoped>
.notice {
  display: grid;
  gap: 8px;
  justify-items: start;
  padding: 14px 48px 14px 18px;
  border-radius: var(--radius);
  background: var(--papel);
  box-shadow: var(--shadow), 0 0 0 1px var(--linea);
}

.notice :deep(.momento) {
  width: 100%;
}

.notice__close {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 44px;
  height: 44px;
  color: var(--gris-ink);
  font-size: 22px;
}
</style>
