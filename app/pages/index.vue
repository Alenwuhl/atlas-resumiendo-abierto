<script setup lang="ts">
import AtlasViewer from '~/components/anatomia/AtlasViewer.vue'

useHead({ title: 'Atlas de anatomía 3D', htmlAttrs: { lang: 'es' } })
</script>

<template>
  <main class="page">
    <AtlasViewer />
  </main>
</template>

<style scoped>
.page {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  overflow: clip;
}
</style>
