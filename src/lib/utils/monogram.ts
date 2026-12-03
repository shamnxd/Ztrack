/**
 * Derives up to two uppercase initials from a person's display name or email.
 */
export function initialsFrom(value: string): string {
  const parts = value.split(/[\s@.]+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0]!}${parts[1]![0]!}`.toUpperCase()
}

export function getMonogram(name: string): string {
  const words = name
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((word) => word.length > 0 && !/^(the|and|of|de|la|le|el)$/i.test(word))

  if (words.length === 0) return name.slice(0, 2).toUpperCase() || '—'
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase()
  return `${words[0]![0]!}${words[1]![0]!}`.toUpperCase()
}
