<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'primary' | 'ghost' | 'subtle' | 'ok' | 'danger'
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    /** Full-width. */
    block?: boolean
  }>(),
  { variant: 'primary', type: 'button', disabled: false, block: false },
)
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="btn"
    :class="[`btn--${variant}`, { 'btn--block': block }]"
  >
    <slot />
  </button>
</template>

<style scoped>
/* Solid drop-shadow that lifts on hover and depresses on click — from the
 * approved mockup (.btn). */
.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  padding: 9px 16px;
  border-radius: 9px;
  font-family: var(--font-body);
  font-weight: 600;
  font-size: var(--fs-2);
  line-height: 1.2;
  min-height: 40px;
  color: #fff;
  background: var(--rojo);
  box-shadow: 0 2px 0 var(--rojo-osc);
  transition:
    transform 0.14s ease,
    box-shadow 0.14s ease,
    background-color 0.14s ease;
}

/* It lifts and sinks under the pointer. Without this, a pointer on its very edge falls off, it
 * comes back, and it shakes for as long as the pointer stays. */
.btn:not(:disabled):is(:hover, :active)::after {
  content: "";
  position: absolute;
  inset: -2px 0;
}

@media (max-width: 780px), (pointer: coarse) {
  .btn {
    min-height: 44px;
    padding: 10px 16px;
  }

  .btn--subtle {
    min-height: 44px;
    padding: 8px 12px;
  }
}

.btn--block {
  display: flex;
  width: 100%;
}

.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  transform: none !important;
}

.btn--primary:hover:not(:disabled) {
  background: var(--rojo-cl);
  transform: translateY(-1px);
  box-shadow: 0 3px 0 var(--rojo-osc);
}

.btn--primary:active:not(:disabled) {
  transform: translateY(1px);
  box-shadow: 0 1px 0 var(--rojo-osc);
}

/* Ghost: white with an inset red ring. */
.btn--ghost {
  color: var(--rojo);
  background: #fff;
  box-shadow: inset 0 0 0 1.5px var(--rojo);
}

.btn--ghost:hover:not(:disabled) {
  background: var(--rosa-t);
  transform: translateY(-1px);
}

/* Subtle: quiet text button. */
.btn--subtle {
  padding: 5px 11px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--gris-ink);
  background: transparent;
  box-shadow: none;
}

.btn--subtle:hover:not(:disabled) {
  background: var(--linea-f);
  color: var(--tinta);
}

/* Danger: destructive confirm (retire, void, merge). Deeper red than the primary
 * CTA so "this deletes/undoes something" reads differently from "save". */
.btn--danger {
  background: var(--rojo-osc);
  box-shadow: 0 2px 0 #7a121c;
}

.btn--danger:hover:not(:disabled) {
  background: #b3232f;
  transform: translateY(-1px);
  box-shadow: 0 3px 0 #7a121c;
}

.btn--danger:active:not(:disabled) {
  transform: translateY(1px);
  box-shadow: 0 1px 0 #7a121c;
}

/* Ok: green confirm (payments, approvals). Uses --ok-osc so white text clears
 * 4.5:1 (white on --ok itself is only 4.04 — see audit). */
.btn--ok {
  background: var(--ok-osc);
  box-shadow: 0 2px 0 #1a5236;
}

.btn--ok:hover:not(:disabled) {
  background: #2a7e50;
  transform: translateY(-1px);
  box-shadow: 0 3px 0 #1a5236;
}

.btn--ok:active:not(:disabled) {
  transform: translateY(1px);
  box-shadow: 0 1px 0 #1a5236;
}
</style>
