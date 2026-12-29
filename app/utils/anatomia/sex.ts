import type { Sex } from './types'

/** Which body to show: the link decides, then what they chose last time. */
const KEY = 'resumiendo:anatomia:cuerpo'
const PARAM = 'cuerpo'
const WORDS: Record<Sex, string> = { m: 'varon', f: 'mujer' }

const parse = (word: string | null): Sex | null =>
  word === WORDS.f ? 'f' : word === WORDS.m ? 'm' : null

export function readSex(search: string, store: () => Pick<Storage, 'getItem'>): Sex {
  const linked = parse(new URLSearchParams(search).get(PARAM))
  if (linked) return linked
  try {
    return parse(store().getItem(KEY)) ?? 'm'
  } catch {
    return 'm'
  }
}

/** Not remembering it is no reason to bother anyone: the link still carries it. */
export function rememberSex(sex: Sex, store: () => Pick<Storage, 'setItem'>) {
  try {
    store().setItem(KEY, WORDS[sex])
  } catch {}
}

/** The query of a link to this body. Male is the default, but a shared link says it anyway. */
export function withSexParam(search: string, sex: Sex): string {
  const params = new URLSearchParams(search)
  params.set(PARAM, WORDS[sex])
  return `?${params}`
}
