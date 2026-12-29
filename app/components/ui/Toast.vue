<script setup lang="ts">
// Dark pill toast (.tst in the mockup). Driven by the useToast() queue via
// ToastHost. An optional leading accent word (the #accent slot) is tinted in the
// display face; `tone` adds a status dot (success/error) so a failure reads as a
// failure at a glance. An optional #action slot carries an inline button (undo).
withDefaults(
  defineProps<{
    dismissible?: boolean
    tone?: 'default' | 'success' | 'error'
  }>(),
  { dismissible: true, tone: 'default' },
)

const emit = defineEmits<{ dismiss: [] }>()
</script>

<template>
  <div class="toast" :class="`toast--${tone}`" role="status">
    <span v-if="tone !== 'default'" class="toast__dot" aria-hidden="true" />
    <span v-if="$slots.accent" class="toast__accent"><slot name="accent" /></span>
    <span class="toast__msg"><slot /></span>
    <span v-if="$slots.action" class="toast__action"><slot name="action" /></span>
    <button
      v-if="dismissible"
      type="button"
      class="toast__close"
      aria-label="Descartar"
      @click="emit('dismiss')"
    >
      <span aria-hidden="true">✕</span>
    </button>
  </div>
</template>

<style scoped>
.toast {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 12px 20px;
  border-radius: 11px;
  background: var(--tinta);
  color: #fff;
  font-size: var(--fs-2);
  font-weight: 500;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
  max-width: 90vw;
}

/* --rosa is surface-only; the accent uses --rojo-cl (5.14:1 on --tinta). */
.toast__accent {
  color: var(--rojo-cl);
  font-family: var(--font-display);
  font-size: var(--fs-d4);
  font-weight: 600;
}

.toast__msg {
  flex: 1;
}

/* Status dot — a failure must read as a failure, not just more text. Colours are
 * lightened variants that clear contrast on the dark --tinta pill. */
.toast__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.toast--success .toast__dot {
  background: #6bd39a;
}
.toast--error .toast__dot {
  background: var(--rojo-cl);
}

.toast__action :deep(button) {
  color: var(--rojo-cl);
  font-weight: 700;
  font-size: var(--fs-2);
  padding: 2px 4px;
  white-space: nowrap;
}
.toast__action :deep(button:hover) {
  color: #fff;
}

.toast__close {
  color: rgba(255, 255, 255, 0.7);
  font-size: var(--fs-3);
  padding: 2px;
  flex: none;
}

.toast__close:hover {
  color: #fff;
}
</style>
