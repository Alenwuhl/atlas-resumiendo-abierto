export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false,
  css: ['~/assets/base.css'],
  components: [{ path: '~/components/ui', pathPrefix: false }],
})
