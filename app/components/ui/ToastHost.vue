<script setup lang="ts">
// The single toast stack for the app, mounted once in app.vue. Reads the
// useToast() queue and renders each as a dark pill, newest at the bottom.
import Toast from '~/components/ui/Toast.vue'

const { toasts, dismiss } = useToast()
</script>

<template>
  <Teleport to="body">
    <div class="toast-host" aria-live="polite" aria-atomic="false">
      <TransitionGroup name="toast">
        <div v-for="t in toasts" :key="t.id" class="toast-host__item">
          <Toast :tone="t.tone" @dismiss="dismiss(t.id)">
            <template v-if="t.accent" #accent>{{ t.accent }}</template>
            {{ t.msg }}
            <template v-if="t.action" #action>
              <button type="button" @click="t.action.onClick(); dismiss(t.id)">
                {{ t.action.label }}
              </button>
            </template>
          </Toast>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-host {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(var(--toast-bottom, 18px) + env(safe-area-inset-bottom, 0px));
  z-index: 60;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}
.toast-host__item {
  pointer-events: auto;
}
.toast-enter-active,
.toast-leave-active {
  transition:
    transform 0.22s ease,
    opacity 0.22s ease;
}
.toast-enter-from,
.toast-leave-to {
  transform: translateY(14px);
  opacity: 0;
}
</style>
