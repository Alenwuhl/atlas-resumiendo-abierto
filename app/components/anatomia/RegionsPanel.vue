<script setup lang="ts">
import { REGIONS } from '~/utils/anatomia/catalog'
import type { Lock } from '~/utils/anatomia/parts'
import type { Unit } from '~/utils/anatomia/study'
import type { RegionKey } from '~/utils/anatomia/types'
import LockIcon from './LockIcon.vue'
import UnitChips from './UnitChips.vue'

defineProps<{
  region: RegionKey | null
  thumbs: Partial<Record<RegionKey, string>>
  saved: Unit[]
  locks: Partial<Record<RegionKey, Lock>>
}>()
defineEmits<{
  choose: [region: RegionKey | null]
  open: [unit: Unit]
  locked: [region: RegionKey]
}>()
</script>

<template>
  <div>
    <div class="regions">
      <button
        v-for="r in REGIONS"
        :key="r.key"
        type="button"
        class="region"
        :class="{ 'region--locked': locks[r.key] }"
        :aria-pressed="locks[r.key] ? undefined : region === r.key"
        @click="locks[r.key] ? $emit('locked', r.key) : $emit('choose', region === r.key ? null : r.key)"
      >
        <span v-if="locks[r.key]" class="region__thumb region__thumb--locked"><LockIcon /></span>
        <img v-else-if="thumbs[r.key]" class="region__thumb" :src="thumbs[r.key]" alt="">
        <span v-else class="region__thumb" aria-hidden="true" />
        {{ r.name }}
        <small v-if="locks[r.key]">{{ locks[r.key]?.text }}</small>
      </button>
    </div>
    <Button v-if="region" variant="ghost" block class="whole" @click="$emit('choose', null)">
      Ver el cuerpo entero
    </Button>
    <p v-else class="hint">Tocá cualquier parte del modelo para saber qué es.</p>
    <template v-if="saved.length">
      <h3 class="saved">Guardadas para repasar</h3>
      <UnitChips :units="saved" @choose="$emit('open', $event)" />
    </template>
  </div>
</template>

<style scoped>
.regions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.region {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 4px 4px 8px;
  border: 1.5px solid var(--linea);
  border-radius: 12px;
  background: #fff;
  color: var(--tinta);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
}

.region:hover {
  border-color: var(--rojo);
}

.region[aria-pressed='true'] {
  border-color: var(--rojo);
  background: var(--marcador);
  color: var(--rojo-osc);
}

.region--locked {
  background: var(--linea-f);
  color: var(--gris-ink);
}

.region small {
  font-size: 12px;
  font-weight: 500;
}

.region__thumb {
  display: block;
  width: 100%;
  height: clamp(72px, 13vh, 124px);
  border-radius: 9px;
  background: var(--linea-f);
  object-fit: contain;
}

.region__thumb--locked {
  display: grid;
  place-items: center;
}

.whole {
  margin-top: 12px;
}

.saved {
  margin: 16px 0 6px;
  font-size: 13px;
  font-weight: 700;
}

.hint {
  margin: 14px 2px 2px;
  color: var(--gris-ink);
  font-family: var(--font-hand);
  font-size: 19px;
  line-height: 1.2;
}

@media (max-width: 900px) {
  .regions {
    grid-template-columns: repeat(3, 1fr);
  }

  .region__thumb {
    height: 84px;
  }
}
</style>
