<script setup lang="ts">
// The design-system Select. Replaces the OS's unstyled <select> list, which
// jarred against the notebook look and got unwieldy past a handful of options.
//   - Desktop / keyboard: a styled listbox — arrow keys, Enter, Escape, and a
//     search box once there are more than ~10 options.
//   - Touch: falls back to the native <select>, which is genuinely nicer on a
//     phone (the OS wheel/sheet), still wearing our trigger styling.
// Used directly, or via <Field control="select"> which forwards to it.
export interface SelectOption {
  label: string
  value: string | number
  disabled?: boolean
  description?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number
    options: SelectOption[]
    placeholder?: string
    disabled?: boolean
    required?: boolean
    error?: boolean
    /** Force the search box on/off; defaults to on when > 10 options. */
    searchable?: boolean
    id?: string
    ariaDescribedby?: string
  }>(),
  {
    placeholder: 'Elegí una opción',
    disabled: false,
    required: false,
    error: false,
    searchable: undefined,
    id: undefined,
    ariaDescribedby: undefined,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>()

const uid = useId()
const rootId = computed(() => props.id ?? `select-${uid}`)
const listId = `listbox-${uid}`

const open = ref(false)
const query = ref('')
const activeIndex = ref(-1)
const root = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const popEl = ref<HTMLElement | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const listEl = ref<HTMLElement | null>(null)

// Floating popup — position: fixed so the dropdown escapes any overflow:auto
// ancestor (modals, scrollable cards). Recomputed on every open + scroll/resize.
const floatStyle = reactive<Record<string, string>>({})

function updateFloatStyle() {
  const rect = triggerEl.value?.getBoundingClientRect()
  if (!rect) return
  const vh = window.innerHeight
  const openUp = vh - rect.bottom < 220 && rect.top > vh - rect.bottom
  Object.assign(floatStyle, {
    position: 'fixed',
    zIndex: '200',
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    top: openUp ? '' : `${rect.bottom + 4}px`,
    bottom: openUp ? `${vh - rect.top + 4}px` : '',
  })
}

// Touch devices get the native picker. Decided on mount to avoid an SSR mismatch
// (server always renders the custom control; we swap after hydration if coarse).
const mounted = ref(false)
const isCoarse = ref(false)
onMounted(() => {
  mounted.value = true
  isCoarse.value = window.matchMedia?.('(pointer: coarse)').matches ?? false
})
const useNative = computed(() => mounted.value && isCoarse.value)

const showSearch = computed(() => props.searchable ?? props.options.length > 10)

const selected = computed(() => props.options.find((o) => o.value === props.modelValue))
const triggerLabel = computed(() => selected.value?.label ?? '')

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

const filtered = computed(() => {
  const q = norm(query.value)
  if (!q) return props.options
  return props.options.filter((o) => norm(o.label).includes(q))
})

function openList() {
  if (props.disabled) return
  updateFloatStyle()
  open.value = true
  query.value = ''
  // Start on the selected option (or the first) so arrow keys move from there.
  const idx = filtered.value.findIndex((o) => o.value === props.modelValue)
  activeIndex.value = idx >= 0 ? idx : 0
  nextTick(() => {
    if (showSearch.value) searchInput.value?.focus()
    scrollActiveIntoView()
  })
}

function closeList(returnFocus = true) {
  open.value = false
  if (returnFocus)
    nextTick(() => (root.value?.querySelector('.sel__trigger') as HTMLElement)?.focus())
}

function pick(opt: SelectOption) {
  if (opt.disabled) return
  emit('update:modelValue', opt.value)
  closeList()
}

function move(delta: number) {
  const list = filtered.value
  if (!list.length) return
  let i = activeIndex.value
  for (let step = 0; step < list.length; step++) {
    i = (i + delta + list.length) % list.length
    if (!list[i]?.disabled) break
  }
  activeIndex.value = i
  scrollActiveIntoView()
}

function scrollActiveIntoView() {
  nextTick(() => {
    const el = listEl.value?.querySelector<HTMLElement>(`[data-idx="${activeIndex.value}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function onTriggerKeydown(e: KeyboardEvent) {
  if (props.disabled) return
  if (!open.value) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      openList()
    }
    return
  }
}

function onListKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      move(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      move(-1)
      break
    case 'Enter': {
      e.preventDefault()
      const opt = filtered.value[activeIndex.value]
      if (opt) pick(opt)
      break
    }
    case 'Escape':
      e.preventDefault()
      closeList()
      break
    case 'Tab':
      closeList(false)
      break
    case 'Home':
      e.preventDefault()
      activeIndex.value = 0
      scrollActiveIntoView()
      break
    case 'End':
      e.preventDefault()
      activeIndex.value = filtered.value.length - 1
      scrollActiveIntoView()
      break
  }
}

// Keep the active row valid as the query narrows the list.
watch(filtered, (list) => {
  if (activeIndex.value >= list.length) activeIndex.value = Math.max(0, list.length - 1)
})

function onDocPointer(e: PointerEvent) {
  const t = e.target as Node
  // The popup is Teleported to <body>, so check both the root trigger and the
  // floating popup element — clicks inside either should not close the list.
  if (root.value?.contains(t) || popEl.value?.contains(t)) return
  closeList(false)
}
function onScrollOrResize() {
  if (open.value) updateFloatStyle()
}
watch(open, (isOpen) => {
  if (import.meta.client) {
    if (isOpen) {
      document.addEventListener('pointerdown', onDocPointer, true)
      document.addEventListener('scroll', onScrollOrResize, true)
      window.addEventListener('resize', onScrollOrResize)
    } else {
      document.removeEventListener('pointerdown', onDocPointer, true)
      document.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }
})
onBeforeUnmount(() => {
  if (import.meta.client) {
    document.removeEventListener('pointerdown', onDocPointer, true)
    document.removeEventListener('scroll', onScrollOrResize, true)
    window.removeEventListener('resize', onScrollOrResize)
  }
})

function onNativeChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLSelectElement).value)
}
</script>

<template>
  <div ref="root" class="sel" :class="{ 'sel--error': error, 'sel--disabled': disabled }">
    <!-- Touch: native picker wearing the trigger styling. -->
    <div v-if="useNative" class="sel__native-wrap">
      <select
        :id="rootId"
        class="sel__trigger sel__native"
        :value="modelValue"
        :disabled="disabled"
        :required="required"
        :aria-describedby="ariaDescribedby"
        :aria-invalid="error ? true : undefined"
        @change="onNativeChange"
      >
        <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
        <option v-for="opt in options" :key="opt.value" :value="opt.value" :disabled="opt.disabled">
          {{ opt.label }}
        </option>
      </select>
      <span class="sel__caret" aria-hidden="true">▾</span>
    </div>

    <!-- Desktop / keyboard: styled listbox. Popup is Teleported to <body>
         so it escapes any overflow:auto ancestor (modals, scrollable cards). -->
    <template v-else>
      <button
        :id="rootId"
        ref="triggerEl"
        type="button"
        class="sel__trigger"
        :class="{ 'sel__trigger--placeholder': !selected }"
        :disabled="disabled"
        aria-haspopup="listbox"
        :aria-expanded="open"
        :aria-controls="open ? listId : undefined"
        :aria-describedby="ariaDescribedby"
        :aria-invalid="error ? true : undefined"
        @click="open ? closeList() : openList()"
        @keydown="onTriggerKeydown"
      >
        <span class="sel__value">{{ triggerLabel || placeholder }}</span>
        <span class="sel__caret" aria-hidden="true">▾</span>
      </button>

      <Teleport to="body">
        <div v-if="open" ref="popEl" class="sel__pop" :style="floatStyle" @keydown="onListKeydown">
          <div v-if="showSearch" class="sel__search">
            <input
              ref="searchInput"
              v-model="query"
              type="text"
              class="sel__search-input"
              placeholder="Buscar…"
              aria-label="Buscar opciones"
            >
          </div>
          <ul
            :id="listId"
            ref="listEl"
            class="sel__list"
            role="listbox"
            :aria-activedescendant="filtered[activeIndex] ? `${listId}-${activeIndex}` : undefined"
            tabindex="-1"
          >
            <li
              v-for="(opt, i) in filtered"
              :id="`${listId}-${i}`"
              :key="opt.value"
              :data-idx="i"
              class="sel__opt"
              :class="{
                'sel__opt--active': i === activeIndex,
                'sel__opt--selected': opt.value === modelValue,
                'sel__opt--disabled': opt.disabled,
              }"
              role="option"
              :aria-selected="opt.value === modelValue"
              :aria-disabled="opt.disabled ? true : undefined"
              @click="pick(opt)"
              @mousemove="activeIndex = i"
            >
              <div class="sel__opt-body">
                <span class="sel__opt-label">{{ opt.label }}</span>
                <span v-if="opt.description" class="sel__opt-desc">{{ opt.description }}</span>
              </div>
              <span v-if="opt.value === modelValue" class="sel__opt-check" aria-hidden="true">✓</span>
            </li>
            <li v-if="!filtered.length" class="sel__empty">Sin resultados</li>
          </ul>
        </div>
      </Teleport>
    </template>
  </div>
</template>

<style scoped>
.sel {
  position: relative;
  width: 100%;
}

.sel__trigger {
  width: 100%;
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px;
  font-size: 13.5px;
  font-family: var(--font-body);
  color: var(--tinta);
  background: #fff;
  border: 1.5px solid var(--linea);
  border-radius: 9px;
  text-align: left;
  touch-action: manipulation;
  transition:
    border-color 0.13s ease,
    box-shadow 0.13s ease;
}

@media (max-width: 780px), (pointer: coarse) {
  .sel__trigger {
    min-height: 44px;
  }
}
.sel__trigger:focus-visible {
  outline: none;
  border-color: var(--rojo);
  box-shadow: 0 0 0 3px var(--rosa-t);
}
.sel--error .sel__trigger {
  border-color: var(--rojo);
}
.sel--disabled .sel__trigger {
  background: var(--linea-f);
  opacity: 0.7;
  cursor: not-allowed;
}
.sel__value {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sel__trigger--placeholder .sel__value {
  color: var(--gris-cl-ink);
}
.sel__caret {
  flex: none;
  font-size: 11px;
  color: var(--gris-ink);
  pointer-events: none;
}

/* Native fallback: same box, real <select> with a caret drawn over it. */
.sel__native-wrap {
  position: relative;
}
.sel__native {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 30px;
  /* iOS Safari zooms into any focused control under 16px — native <select> is
     shown on coarse-pointer (touch) devices so it must meet the threshold. */
  font-size: 16px;
}
.sel__native-wrap .sel__caret {
  position: absolute;
  right: 11px;
  top: 50%;
  transform: translateY(-50%);
}

/* Popup — position/size are provided via :style (Teleported to body so it
   escapes overflow:auto ancestors). Only visual properties live in CSS. */
.sel__pop {
  background: #fff;
  border: 1.5px solid var(--linea);
  border-radius: 11px;
  box-shadow: 0 12px 30px rgba(23, 21, 18, 0.16);
  overflow: hidden;
  animation: sel-pop 0.13s ease;
}
@keyframes sel-pop {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
}
.sel__search {
  padding: 8px;
  border-bottom: 1px solid var(--linea-f);
}
.sel__search-input {
  width: 100%;
  padding: 7px 10px;
  font-size: 13px;
  border: 1.5px solid var(--linea);
  border-radius: 8px;
}
.sel__search-input:focus {
  outline: none;
  border-color: var(--rojo);
  box-shadow: 0 0 0 3px var(--rosa-t);
}
.sel__list {
  max-height: 240px;
  overflow-y: auto;
  padding: 5px;
}
.sel__opt {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13.5px;
  color: var(--tinta);
  cursor: pointer;
}
.sel__opt-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sel__opt-label {
  line-height: 1.3;
}
.sel__opt-desc {
  font-size: 11px;
  color: var(--gris-ink);
  line-height: 1.3;
}
.sel__opt-check {
  color: var(--rojo);
  font-size: 12px;
  padding-top: 2px;
  flex: none;
}
.sel__opt--active {
  background: var(--rosa-t);
}
.sel__opt--selected {
  font-weight: 600;
}
.sel__opt--disabled {
  color: var(--gris-cl-ink);
  cursor: not-allowed;
}
.sel__empty {
  padding: 12px 10px;
  text-align: center;
  font-size: 13px;
  color: var(--gris-cl-ink);
}
</style>
