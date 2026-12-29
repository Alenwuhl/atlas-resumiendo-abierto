import { onMounted, ref } from 'vue'

/**
 * True when the primary pointer can't hover (touch). Charts use it to degrade
 * their hover readout into always-visible values / tap targets — a tooltip nobody
 * can reach on a phone is worse than no tooltip. SSR-safe: false until mounted, so
 * the server and first client render agree, then it flips if the device is coarse.
 */
export function useCoarsePointer() {
  const coarse = ref(false)
  onMounted(() => {
    coarse.value = window.matchMedia?.('(hover: none)').matches ?? false
  })
  return coarse
}
