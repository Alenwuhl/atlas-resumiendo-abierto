<script setup lang="ts">
// Label + control (input / select / textarea) with hint and error text.
// v-model binds the control's value. Other attributes (autocomplete, maxlength…) go to it too.
defineOptions({ inheritAttrs: false })
const props = withDefaults(
  defineProps<{
    label: string
    modelValue?: string | number
    control?: 'input' | 'select' | 'textarea'
    type?: string
    placeholder?: string
    hint?: string
    error?: string
    required?: boolean
    disabled?: boolean
    options?: Array<{ label: string; value: string | number }>
    /** Free-text input with autocomplete suggestions (renders a <datalist>). */
    datalist?: string[]
    min?: number
    inputmode?: 'text' | 'numeric' | 'decimal' | 'email'
  }>(),
  {
    modelValue: '',
    control: 'input',
    type: 'text',
    placeholder: undefined,
    hint: undefined,
    error: undefined,
    required: false,
    disabled: false,
    options: () => [],
    datalist: undefined,
    min: undefined,
    inputmode: undefined,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

// Stable id so <label for> and aria-describedby line up across SSR/hydration.
const uid = useId()
const inputId = `field-${uid}`
const hintId = `${inputId}-hint`
const errorId = `${inputId}-error`

const describedBy = computed(() => {
  const ids: string[] = []
  if (props.hint) ids.push(hintId)
  if (props.error) ids.push(errorId)
  return ids.length ? ids.join(' ') : undefined
})

function onInput(e: Event) {
  emit(
    'update:modelValue',
    (e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value,
  )
}
</script>

<template>
  <div class="field" :class="{ 'field--error': error }">
    <label class="field__label" :for="inputId">
      {{ label }}
      <span v-if="required" class="field__req" aria-hidden="true">*</span>
    </label>

    <Select
      v-if="control === 'select'"
      :id="inputId"
      :model-value="modelValue"
      :options="options"
      :placeholder="placeholder ?? 'Elegí una opción'"
      :required="required"
      :disabled="disabled"
      :error="!!error"
      :aria-describedby="describedBy"
      @update:model-value="(v) => emit('update:modelValue', String(v))"
    />

    <textarea
      v-else-if="control === 'textarea'"
      v-bind="$attrs"
      :id="inputId"
      class="field__control field__control--area"
      :value="String(modelValue)"
      :placeholder="placeholder"
      :required="required"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :aria-invalid="error ? true : undefined"
      rows="3"
      @input="onInput"
    />

    <input
      v-else
      v-bind="$attrs"
      :id="inputId"
      class="field__control"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :required="required"
      :disabled="disabled"
      :min="min"
      :inputmode="inputmode"
      :list="datalist ? `${inputId}-list` : undefined"
      :aria-describedby="describedBy"
      :aria-invalid="error ? true : undefined"
      @input="onInput"
    >
    <datalist v-if="datalist" :id="`${inputId}-list`">
      <option v-for="opt in datalist" :key="opt" :value="opt" />
    </datalist>

    <p v-if="hint && !error" :id="hintId" class="field__hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="field__error">{{ error }}</p>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: var(--sp-label); /* label → control */
}

/* Uppercase label, like .fld label. */
.field__label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  font-weight: 700;
  color: var(--gris-ink);
}

.field__req {
  color: var(--rojo);
}

.field__control {
  width: 100%;
  min-height: 40px;
  padding: 9px 11px;
  font-size: 13.5px;
  color: var(--tinta);
  background: #fff;
  border: 1.5px solid var(--linea);
  border-radius: 9px;
  transition:
    border-color 0.13s ease,
    box-shadow 0.13s ease;
}

@media (max-width: 780px), (pointer: coarse) {
  .field__control {
    min-height: 44px;
  }
}

/* Tertiary ink: placeholders are supplementary hint text and the field always
 * renders a visible label, so the large-text rule is relaxed here. */
.field__control::placeholder {
  color: var(--gris-cl-ink);
}

.field__control:focus {
  outline: none;
  border-color: var(--rojo);
  box-shadow: 0 0 0 3px var(--rosa-t);
}

.field__control:disabled {
  background: var(--linea-f);
  opacity: 0.7;
}

/* Textarea uses the handwriting face, like the mockup's notes fields. */
.field__control--area {
  font-family: var(--font-hand);
  font-size: 15px;
  resize: vertical;
  min-height: 64px;
}

.field--error .field__control {
  border-color: var(--rojo);
}

.field__hint {
  font-size: var(--fs-3);
  color: var(--gris-ink);
}

.field__error {
  font-size: var(--fs-3);
  color: var(--rojo-osc);
  font-weight: 500;
}
</style>
