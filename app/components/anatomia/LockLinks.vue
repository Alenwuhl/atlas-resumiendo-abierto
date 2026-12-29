<script setup lang="ts">
import type { Lock } from '~/utils/anatomia/parts'

// The way to open something closed: the summaries that do it, or the shop when any does.
defineProps<{ lock: Lock }>()
</script>

<template>
  <NuxtLink v-for="o in lock.offers" :key="o.itemId" :to="offerLink(o.itemId)">Ver {{ o.name }}</NuxtLink>
  <NuxtLink v-if="!lock.offers.length" to="/#resumenes">Ver los resúmenes</NuxtLink>
</template>
