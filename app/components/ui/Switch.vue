<script setup lang="ts">
// Accessible on/off toggle. Uses a real button with role="switch" so keyboard
// and screen readers work; Space/Enter toggle it natively.
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    label: string
    disabled?: boolean
  }>(),
  { disabled: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

function toggle() {
  if (props.disabled) return
  emit('update:modelValue', !props.modelValue)
}
</script>

<template>
  <button
    type="button"
    role="switch"
    class="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    @click="toggle"
  >
    <span class="switch__track" :class="{ 'switch__track--on': modelValue }">
      <span class="switch__thumb" />
    </span>
    <span class="switch__label">{{ label }}</span>
  </button>
</template>

<style scoped>
.switch {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  padding: 2px;
}

.switch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.switch__track {
  position: relative;
  width: 38px;
  height: 22px;
  border-radius: 20px;
  background: var(--linea);
  transition: background-color 0.18s ease;
  flex: none;
}

.switch__track--on {
  background: var(--ok);
}

.switch__thumb {
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
  transition: transform 0.18s ease;
}

.switch__track--on .switch__thumb {
  transform: translateX(16px);
}

.switch__label {
  font-size: var(--fs-2);
  font-weight: 500;
  color: var(--tinta);
}
</style>
