import type { Organs, OrgansData, Point, Whole } from './organs'
import type { Unit, Units } from './study'
import type { Sex } from './types'

/** Lower case and without accents, so "biceps" finds "Bíceps". */
export const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const wordsOf = (text: string) => plain(text).match(/[a-z0-9]+/g) ?? []
const LINKING = new Set(['a', 'al', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'lo', 'los', 'y'])
/** Without the words that only link others, unless there is nothing else yet. */
function asked(text: string) {
  const words = wordsOf(text)
  const main = words.filter((w) => !LINKING.has(w))
  return main.length ? main : words
}

/** The same word in singular. A plural is found by it, as it starts the same. */
function singulars(word: string): string[] {
  if (word.length < 4 || !word.endsWith('s')) return []
  const out = [word.slice(0, -1)]
  if (word.endsWith('ces')) out.push(`${word.slice(0, -3)}z`)
  else if (word.endsWith('es') && word.length > 5) out.push(word.slice(0, -2))
  return out
}
const sameWord = (a: string, b: string) =>
  a === b || singulars(a).includes(b) || singulars(b).includes(a)

/** What can be found: a structure, several under one name, or a spot of one. */
export interface Target {
  key: string
  name: string
  unit?: Unit
  whole?: Whole
  point?: Point
  /** Only in one of the two bodies. */
  sex: Sex | null
}
interface Entry extends Target {
  plainName: string
  nameWords: string[]
  /** Other names, Latin, and words that are only for searching. */
  otherWords: string[]
  /** The words somebody chose to find this one by. */
  chosen: string[]
  /** Settles a draw. */
  weight: number
}
export interface SearchIndex {
  entries: Entry[]
  vocabulary: string[]
  same: Map<string, string[]>
  missing: string[]
}

export interface Hit extends Target {
  /** The body it is in, when that isn't the one on show. */
  elsewhere: Sex | null
}
export interface Found {
  hits: Hit[]
  /** They look for something the model doesn't have, by its name. */
  missing: string | null
}

export function searchIndex(units: Units, organs: Organs, data: OrgansData): SearchIndex {
  const entry = (target: Target, others: string[], weight: number, chosen = ''): Entry => ({
    ...target,
    plainName: wordsOf(target.name).join(' '),
    nameWords: wordsOf(target.name),
    otherWords: [...new Set(wordsOf(others.join(' ')))],
    chosen: wordsOf(chosen),
    weight: weight + target.name.length / 1000,
  })
  const entries = [
    ...[...organs.wholes.values()].map((whole) =>
      entry(
        { key: whole.key, name: whole.name, whole, sex: whole.sex },
        [whole.words],
        0,
        whole.words,
      ),
    ),
    ...[...units.byKey.values(), ...units.extras.values()].map((unit) =>
      entry(
        { key: unit.key, name: unit.name, unit, sex: unit.sex },
        [
          unit.aka,
          ...unit.former,
          unit.latin,
          ...unit.parts.flatMap((p) => [p.name, ...p.pieces.slice(0, 1).map((x) => x.latin)]),
          data.words[unit.key] ?? '',
        ],
        0.1 + (unit.cite ? 0 : 0.1) + (unit.system === 'm' || unit.system === 'h' ? 0 : 0.05),
        data.words[unit.key],
      ),
    ),
    ...[...organs.points.values()].map((point) =>
      entry(
        { key: point.key, name: point.name, point, sex: point.unit.sex },
        [point.latin, point.words],
        0.5,
      ),
    ),
  ]
  return {
    entries,
    vocabulary: [...new Set(entries.flatMap((e) => [...e.nameWords, ...e.otherWords]))],
    same: new Map(Object.entries(data.same).map(([word, list]) => [plain(word), list.map(plain)])),
    missing: data.missing,
  }
}

/** One word of what they wrote, and what can stand for it. */
type Slot = string[]

function slotsFor(words: string[], same: SearchIndex['same']): Slot[][] {
  const slots = words.map((word) => {
    const forms = [word, ...singulars(word)]
    return [...new Set([...forms, ...forms.flatMap((f) => same.get(f) ?? [])])]
  })
  // An older name can be of two words: "maxilar inferior".
  const joined = [...same].flatMap(([old, now]) => {
    const parts = old.split(' ')
    if (parts.length < 2) return []
    const at = words.findIndex((_, i) => parts.every((p, n) => words[i + n] === p))
    return at < 0 ? [] : [[...slots.slice(0, at), now, ...slots.slice(at + parts.length)]]
  })
  return [slots, ...joined]
}

/** How well it answers, 0 the best. Null when it doesn't. */
function rank(e: Entry, slots: Slot[]): number | null {
  // Another name of this very structure: "bulbo" is the medulla before what is next to it.
  const other = slots.every((slot, i) => slot.some((s) => sameWord(e.chosen[i] ?? '', s)))
  const starts = (words: string[], slot: Slot) =>
    slot.some((s) => words.some((w) => w.startsWith(s)))
  const inName = slots.every((slot) => starts(e.nameWords, slot))
  if (inName) {
    const main = e.nameWords.filter((w) => !LINKING.has(w))
    const whole =
      main.length === slots.length &&
      slots.every((slot, i) => slot.some((s) => sameWord(main[i] ?? '', s)))
    if (whole) return 0
    // The first word as it was written, or another one for it, begins the name.
    if (slots[0]?.some((s) => e.nameWords[0]?.startsWith(s))) {
      const full = slots.every((slot) => slot.some((s) => e.nameWords.some((w) => sameWord(w, s))))
      // Of a set and one of its pieces, both by their full name, the set goes first.
      return full ? (e.whole ? 0.8 : 1) : 1.4
    }
  }
  // Its own name says it too, or it only goes by it: then a name that begins with it goes first.
  const said = slots.every((slot) => slot.some((s) => e.nameWords.some((w) => sameWord(w, s))))
  if (e.unit && other) return said ? 0.7 : 1.05
  // The eye before the muscles of the eye.
  if (e.whole?.organ && other) return 0.75
  const all = [...e.nameWords, ...e.otherWords]
  const allOf = (words: string[]) =>
    slots.every((slot) => slot.some((s) => words.some((w) => sameWord(w, s))))
  if (
    allOf([...e.nameWords, ...e.chosen]) &&
    e.whole &&
    slots.some((slot) => starts(e.nameWords, slot))
  )
    return 0.8
  // Its first other name says more than one it is only related to.
  if (allOf(all)) return inName ? 2.4 : other ? 1.9 : 2
  if (inName) return 3
  if (slots.every((slot) => starts(all, slot))) return 4
  // The middle of a word, once there is enough of it to mean something.
  const within = (slot: Slot) => slot.some((s) => s.length > 3 && all.some((w) => w.includes(s)))
  return slots.every((slot) => starts(all, slot) || within(slot)) ? 5 : null
}

/** One letter wrong, missing, extra or swapped with the next one. */
export function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const rest = (s: string, from: number) => s.slice(from)
  return (
    rest(a, i + 1) === rest(b, i + 1) ||
    rest(a, i + 1) === rest(b, i) ||
    rest(a, i) === rest(b, i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, i + 2) === rest(b, i + 2))
  )
}
const TYPO_FROM = 5

function find({ entries }: SearchIndex, ways: Slot[][], sex: Sex): Hit[] {
  const found = entries.flatMap((e) => {
    const best = Math.min(...ways.map((slots) => rank(e, slots) ?? Number.POSITIVE_INFINITY))
    return best === Number.POSITIVE_INFINITY ? [] : [{ e, best }]
  })
  // Each body has its own bladder and its own skin: the other one's would be there twice.
  const here = new Set(
    found.flatMap(({ e }) => ((!e.sex || e.sex === sex) && !e.point ? [e.plainName] : [])),
  )
  return found
    .flatMap(({ e, best }) => {
      const elsewhere = e.sex && e.sex !== sex ? e.sex : null
      const host = e.point ? wordsOf(e.point.unit.name).join(' ') : e.plainName
      if (elsewhere && (here.has(host) || hasTwin(entries, host, sex))) return []
      return [{ e, elsewhere, score: best + e.weight + (elsewhere ? 0.9 : 0) }]
    })
    .sort((a, b) => a.score - b.score)
    .map(({ e: { key, name, unit, whole, point, sex: own }, elsewhere }) => ({
      key,
      name,
      unit,
      whole,
      point,
      sex: own,
      elsewhere,
    }))
}
const hasTwin = (entries: Entry[], name: string, sex: Sex) =>
  entries.some((e) => e.unit && e.sex === sex && e.plainName === name)

function lacking(missing: string[], words: string[], same: (a: string, b: string) => boolean) {
  return (
    missing.find((name) => {
      const own = asked(name)
      return own.length === words.length && own.every((w, i) => same(w, words[i] ?? ''))
    }) ?? null
  )
}

export function search(index: SearchIndex, query: string, sex: Sex = 'm'): Found {
  const words = asked(query)
  if (!words.length) return { hits: [], missing: null }
  const hits = find(index, slotsFor(words, index.same), sex)
  const missing = lacking(index.missing, words, sameWord)
  if (hits.length || missing) return { hits, missing }
  // They are still writing it.
  const begun = lacking(index.missing, words, (w, typed) => typed.length > 3 && w.startsWith(typed))
  if (begun) return { hits, missing: begun }
  const near = (word: string) =>
    index.vocabulary.some((w) => w.startsWith(word)) || word.length < TYPO_FROM
      ? [word]
      : index.vocabulary.filter((w) => w.length >= TYPO_FROM - 1 && nearly(word, w))
  const ways = words.map(near)
  if (ways.every((slot) => slot.length)) {
    const close = find(index, [ways], sex)
    if (close.length) return { hits: close, missing: null }
  }
  return {
    hits: [],
    missing: lacking(
      index.missing,
      words,
      (w, typed) => sameWord(w, typed) || (typed.length >= TYPO_FROM && nearly(typed, w)),
    ),
  }
}
