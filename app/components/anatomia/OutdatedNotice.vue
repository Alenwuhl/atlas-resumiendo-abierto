<script setup lang="ts">
import Button from '~/components/ui/Button.vue'

// The page is older than the model: only loading it again brings the files of the new one.
defineEmits<{ update: []; close: [] }>()
</script>

<template>
  <section class="notice" role="alert">
    <h2>Hay una versión nueva del atlas</h2>
    <p>Actualizalo para seguir. Volvés a lo que estabas mirando.</p>
    <Button @click="$emit('update')">Actualizar</Button>
    <button type="button" class="notice__close" aria-label="Cerrar el aviso" @click="$emit('close')">×</button>
  </section>
</template>

<style scoped>
.notice {
  display: grid;
  gap: 8px;
  justify-items: start;
  padding: 14px 48px 14px 16px;
  border-left: 4px solid var(--rojo);
  border-radius: var(--radius);
  background: var(--papel);
  box-shadow: var(--shadow), 0 0 0 1px var(--linea);
}

.notice h2 {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.25;
}

.notice p {
  font-size: 14.5px;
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
