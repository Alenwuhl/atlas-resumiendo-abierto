// One toast queue for the whole app. Pages used to each hand-roll a local toast
// ref + timer; this centralises it so every screen reports success and — more
// importantly — failure the same way, out loud, in Spanish. Never a silent write.
export interface ToastAction {
  label: string
  onClick: () => void
}

export type ToastTone = 'default' | 'success' | 'error'

export interface ToastItem {
  id: number
  msg: string
  accent?: string
  tone: ToastTone
  action?: ToastAction
  timeout: number
}

let seq = 0

export function useToast() {
  const toasts = useState<ToastItem[]>('toasts', () => [])

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function push(
    msg: string,
    opts: Partial<Omit<ToastItem, 'id' | 'msg' | 'tone'>> & { tone?: ToastTone } = {},
  ) {
    const id = ++seq
    // An offered action (undo) lives a little longer, but must not outlive the
    // toast — once it's gone the offer is gone (see the deliver/undo rule).
    const timeout = opts.timeout ?? (opts.action ? 6000 : 3600)
    const item: ToastItem = {
      id,
      msg,
      accent: opts.accent,
      tone: opts.tone ?? 'default',
      action: opts.action,
      timeout,
    }
    toasts.value = [...toasts.value, item]
    if (timeout > 0 && import.meta.client) {
      setTimeout(() => dismiss(id), timeout)
    }
    return id
  }

  const success = (msg: string, opts: Parameters<typeof push>[1] = {}) =>
    push(msg, { accent: '✓', tone: 'success', ...opts })
  const error = (msg: string, opts: Parameters<typeof push>[1] = {}) =>
    push(msg, { tone: 'error', ...opts })

  return { toasts, push, success, error, dismiss }
}
