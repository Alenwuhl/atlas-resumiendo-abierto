<script setup lang="ts">
import type { Lock } from '~/utils/anatomia/parts'

defineProps<{ name: string; lock: Lock }>()
defineEmits<{ close: [] }>()
</script>

<template><!-- everything is open here --></template>
