<script setup lang="ts">
import type { Lock } from '~/utils/anatomia/parts'
import LockIcon from './LockIcon.vue'
import LockLinks from './LockLinks.vue'

// Something closed, said in the very place where it would be.
defineProps<{ name: string; lock: Lock }>()
</script>

<template>
  <div class="box">
    <LockIcon class="box__icon" />
    <div>
      <b>{{ name }}</b>
      <p v-if="lock.note">{{ lock.note }}</p>
      <p>{{ lock.text }}</p>
      <LockLinks :lock="lock" />
    </div>
  </div>
</template>

<style scoped>
.box {
  display: flex;
  gap: 10px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--rosa-t);
  font-size: 13.5px;
  line-height: 1.4;
}

.box__icon {
  margin-top: 1px;
  color: var(--rojo);
}

.box :deep(a) {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-right: 14px;
  color: var(--rojo-osc);
  font-weight: 700;
  text-decoration: underline;
}
</style>
