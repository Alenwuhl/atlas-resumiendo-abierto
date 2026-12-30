<script setup lang="ts">
import Button from '~/components/ui/Button.vue'
import type { Pending } from '~/composables/useAtlas'

// What they chose isn't here yet: its card, already with its name. The atlas says it out loud.
defineProps<{
  pending: Pending
  progress: number
  /** It failed because there is a new version of the atlas. */
  outdated: boolean
}>()
defineEmits<{ close: []; update: [] }>()
</script>

<template>
  <section class="wait" :aria-label="pending.name" :aria-busy="!pending.failed">
    <button type="button" class="wait__close" @click="$emit('close')">{{ pending.failed ? 'Cerrar' : 'Cancelar' }}</button>
    <h2>{{ pending.name }}</h2>
    <template v-if="pending.failed && outdated">
      <p><b>Hay una versión nueva del atlas.</b> Actualizalo y se abre {{ pending.name }}.</p>
      <Button @click="$emit('update')">Actualizar</Button>
    </template>
    <template v-else-if="pending.failed">
      <p><b>No pudimos cargar {{ pending.name }}.</b> Revisá tu conexión y probá otra vez.</p>
      <Button @click="pending.retry">Reintentar</Button>
    </template>
    <template v-else>
      <p>Cargando {{ pending.name }}…</p>
      <progress :value="progress" max="1" :aria-label="`Carga de ${pending.name}`" />
      <p class="wait__hint">Se abre sola cuando termina.</p>
    </template>
  </section>
</template>

<style scoped>
.wait {
  display: grid;
  gap: 8px;
  justify-items: start;
}

.wait h2 {
  font-size: 26px;
  font-weight: 600;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

.wait__close {
  justify-self: end;
  min-height: 44px;
  margin: -8px -4px -8px 0;
  padding: 0 8px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}

.wait progress {
  width: 100%;
  accent-color: var(--rojo);
}

.wait__hint {
  color: var(--gris-ink);
  font-size: 14px;
}
</style>
