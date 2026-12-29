// Promise-based confirmation for destructive actions only (retire, void, merge).
// Routine toggles (visibility, featured) must NOT call this — confirming the
// harmless trains people to click through the dangerous.
export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'default'
}

interface ConfirmState extends ConfirmOptions {
  id: number
  resolve: (value: boolean) => void
}

let seq = 0

export function useConfirm() {
  const state = useState<ConfirmState | null>('confirm', () => null)

  function confirm(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      state.value = { ...opts, id: ++seq, resolve }
    })
  }

  function answer(value: boolean) {
    state.value?.resolve(value)
    state.value = null
  }

  return { state, confirm, answer }
}
