import { currentKey } from './moved'

/**
 * What the student keeps on this device: notes and structures saved to review.
 * Storage may be full, blocked or hold something odd. Reading then gives an
 * empty notebook, and writing says whether it worked so the page can tell.
 */
export interface Notebook {
  notes: Record<string, string>
  saved: string[]
}

type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'resumiendo:anatomia'
export const NOTE_MAX = 2000

/** Two notes that end up on the same structure are kept one after the other. */
function joinNotes(entries: Array<[string, unknown]>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [old, text] of entries) {
    if (typeof text !== 'string' || text === '') continue
    const key = currentKey(old)
    out[key] = out[key] ? `${out[key]}\n${text}` : text
  }
  return out
}

export function readNotebook(store: () => Store): Notebook {
  const empty: Notebook = { notes: {}, saved: [] }
  try {
    const data: unknown = JSON.parse(store().getItem(KEY) ?? 'null')
    if (typeof data !== 'object' || data === null) return empty
    const { notes, saved } = data as { notes?: unknown; saved?: unknown }
    return {
      notes:
        typeof notes === 'object' && notes !== null && !Array.isArray(notes)
          ? joinNotes(Object.entries(notes))
          : {},
      saved: Array.isArray(saved)
        ? [...new Set(saved.filter((k): k is string => typeof k === 'string').map(currentKey))]
        : [],
    }
  } catch {
    return empty
  }
}

export function writeNotebook(store: () => Store, notebook: Notebook): boolean {
  try {
    store().setItem(KEY, JSON.stringify(notebook))
    return true
  } catch {
    return false
  }
}

/** An empty note is no note. */
export function withNote(notebook: Notebook, key: string, text: string): Notebook {
  const { [key]: _old, ...rest } = notebook.notes
  return {
    ...notebook,
    notes: text.trim() ? { ...rest, [key]: text.slice(0, NOTE_MAX) } : rest,
  }
}

export const withSavedToggled = (notebook: Notebook, key: string): Notebook => ({
  ...notebook,
  saved: notebook.saved.includes(key)
    ? notebook.saved.filter((k) => k !== key)
    : [...notebook.saved, key],
})
