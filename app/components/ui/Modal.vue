<script lang="ts">
let openModalCount = 0
</script>

<script setup lang="ts">
// Dialog. Teleports to <body>, closes on Escape or backdrop click, and moves
// focus into the dialog on open. Motion respects prefers-reduced-motion via
// the global CSS rule.
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    /** 'wide' expands to 680px for content that needs more room (e.g. bulk-review tables). */
    size?: 'default' | 'wide'
    layer?: 'default' | 'confirm'
    /** Saving: nothing changes nor closes until it answers, so a failure loses nothing. */
    busy?: boolean
    /** Why it could not be saved: said next to the buttons, in sight on a phone. */
    error?: string
  }>(),
  { size: 'default', layer: 'default', busy: false, error: '' },
)

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const dialog = ref<HTMLElement | null>(null)
let returnFocus: HTMLElement | null = null
let holdsBodyLock = false
const uid = useId()
const titleId = `modal-${uid}`

function setBodyLock(open: boolean) {
  if (open && !holdsBodyLock) {
    holdsBodyLock = true
    openModalCount++
  } else if (!open && holdsBodyLock) {
    holdsBodyLock = false
    openModalCount--
  }
  document.body.classList.toggle('modal-open', openModalCount > 0)
}

function close() {
  if (props.busy) return
  emit('update:modelValue', false)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

watch(
  () => props.modelValue,
  async (open) => {
    if (open) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setBodyLock(true)
      document.addEventListener('keydown', onKeydown)
      await nextTick()
      dialog.value?.focus()
    } else {
      setBodyLock(false)
      document.removeEventListener('keydown', onKeydown)
      returnFocus?.focus()
      returnFocus = null
    }
  },
)

onBeforeUnmount(() => {
  setBodyLock(false)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="modelValue" class="modal" :class="{ 'modal--confirm': layer === 'confirm' }">
      <div class="modal__backdrop" @click="close" />
      <div
        ref="dialog"
        class="modal__dialog"
        :class="{ 'modal__dialog--wide': size === 'wide' }"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
      >
        <header class="modal__head">
          <h2 :id="titleId" class="modal__title">{{ title }}</h2>
          <button
            type="button"
            class="modal__close"
            aria-label="Cerrar"
            :disabled="busy"
            @click="close"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>
        <div class="modal__body" :inert="busy">
          <slot />
        </div>
        <footer v-if="$slots.actions" class="modal__actions">
          <p v-if="error" class="modal__error" role="alert">{{ error }}</p>
          <slot name="actions" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: var(--sp-5);
  animation: modal-fade 0.18s ease;
}
.modal--confirm {
  z-index: 100;
}

.modal__backdrop {
  position: absolute;
  inset: 0;
  background: rgba(23, 21, 18, 0.42);
  backdrop-filter: blur(3px);
}

.modal__dialog {
  position: relative;
  width: 100%;
  max-width: 480px;
  max-height: 88vh;
  overflow: auto;
  background: var(--papel);
  border-radius: 16px;
  padding: var(--sp-card); /* a floating card — same inner padding as one */
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.3);
  animation: modal-up 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
}

.modal__dialog--wide {
  max-width: 680px;
}

.modal__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--sp-3);
  margin-bottom: var(--sp-title); /* header → body */
}

.modal__title {
  font-family: var(--font-display);
  font-size: var(--fs-d2);
  font-weight: 600;
}

.modal__close {
  color: var(--gris-ink);
  font-size: var(--fs-d4);
  line-height: 1;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: var(--radius-sm);
}

.modal__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--sp-inline);
  margin-top: var(--sp-card); /* body → actions */
}

.modal__error {
  flex: 1 0 100%;
  color: var(--rojo-osc);
  font-size: var(--fs-2);
  font-weight: 600;
}

@keyframes modal-fade {
  from {
    opacity: 0;
  }
}

@keyframes modal-up {
  from {
    opacity: 0;
    transform: translateY(16px) scale(0.98);
  }
}

@media (max-width: 600px) {
  .modal {
    place-items: end center;
    padding: 0;
  }

  .modal__dialog,
  .modal__dialog--wide {
    max-width: none;
    max-height: calc(100dvh - env(safe-area-inset-top, 0px) - 12px);
    padding: var(--sp-card);
    padding-bottom: calc(var(--sp-card) + env(safe-area-inset-bottom, 0px));
    border-radius: 14px 14px 0 0;
    overscroll-behavior: contain;
  }

  .modal__close {
    width: 44px;
    height: 44px;
    margin: -8px -8px 0 0;
  }

  .modal__actions {
    position: sticky;
    bottom: calc(-1 * var(--sp-card) - env(safe-area-inset-bottom, 0px));
    margin: var(--sp-card) calc(-1 * var(--sp-card)) calc(-1 * var(--sp-card));
    padding: var(--sp-3) var(--sp-card) calc(var(--sp-3) + env(safe-area-inset-bottom, 0px));
    background: var(--papel);
    border-top: 1px solid var(--linea);
  }
}
</style>

<style>
body.modal-open {
  overflow: hidden;
}

/* On a phone the buttons of a dialog are at the bottom, where the notices come up. */
@media (max-width: 600px) {
  body.modal-open {
    --toast-bottom: 84px;
  }
}
</style>
