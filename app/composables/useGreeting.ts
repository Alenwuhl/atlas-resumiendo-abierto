export function useGreeting(..._: unknown[]) {
  const greeting = ref<{ name: string; values: Record<string, string> } | null>(null)
  return { greeting, greet: (_name: string) => {}, dismiss: () => {} }
}
