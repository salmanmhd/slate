/** A word starting with # in a task's text is a tag: "#launch", "#q4-plan". */
const TAG_RE = /(?:^|\s)#([\p{L}\p{N}_-]+)/gu

export function extractTags(text: string | undefined | null): string[] {
  if (!text) return []
  const out = new Set<string>()
  for (const m of text.matchAll(TAG_RE)) out.add(m[1].toLowerCase())
  return [...out]
}
