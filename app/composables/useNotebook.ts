import { onMounted, ref } from 'vue'
import {
  type Notebook,
  readNotebook,
  withNote,
  withSavedToggled,
  writeNotebook,
} from '~/utils/anatomia/notebook'

const store = () => window.localStorage

/** Notes and structures saved to review, on this device. */
export function useNotebook() {
  const toast = useToast()
  const notebook = ref<Notebook>({ notes: {}, saved: [] })
  let warned = false

  function keep(next: Notebook) {
    notebook.value = next
    if (writeNotebook(store, next) || warned) return
    // Once is enough: it would fail again with every letter.
    warned = true
    toast.error('No pudimos guardar en este dispositivo. Se pierde al cerrar la página.')
  }

  onMounted(() => {
    notebook.value = readNotebook(store)
  })

  return {
    notebook,
    setNote: (key: string, text: string) => keep(withNote(notebook.value, key, text)),
    toggleSaved: (key: string) => keep(withSavedToggled(notebook.value, key)),
  }
}
