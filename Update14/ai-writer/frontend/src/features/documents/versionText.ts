/** Plain text of ProseMirror JSON, one block per line (for the version preview). */
export function contentToText(content: unknown): string {
  const lines: string[] = []
  const walk = (node: unknown, depth: number): void => {
    if (depth > 64 || typeof node !== 'object' || node === null) return
    const record = node as { type?: unknown; text?: unknown; content?: unknown }
    if (record.type === 'text' && typeof record.text === 'string') {
      lines.push(record.text)
      return
    }
    if (Array.isArray(record.content)) for (const child of record.content) walk(child, depth + 1)
    if (record.type !== 'doc' && record.type !== 'text') lines.push('\n')
  }
  walk(content, 0)
  return lines
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
