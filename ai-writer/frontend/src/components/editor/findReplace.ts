import { Extension } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface FindMatch {
  from: number
  to: number
}

export interface FindState {
  term: string
  matchCase: boolean
  matches: FindMatch[]
  /** Index into `matches` of the highlighted match. */
  current: number
}

export const findReplaceKey = new PluginKey<FindState>('findReplace')

const EMPTY: FindState = { term: '', matchCase: false, matches: [], current: 0 }

/** Every occurrence of `term`, one text block at a time (a match never spans two blocks). */
export function findMatches(doc: ProseMirrorNode, term: string, matchCase: boolean): FindMatch[] {
  if (!term) return []
  const found: FindMatch[] = []
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true
    let text = ''
    const segments: { start: number; length: number; position: number }[] = []
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        segments.push({
          start: text.length,
          length: child.text.length,
          position: position + 1 + offset,
        })
        text += child.text
      } else {
        text += '\n' // keeps offsets aligned for hard breaks and other inline nodes
      }
    })
    const lower = text.toLowerCase()
    const lowerTerm = term.toLowerCase()
    const useLower = !matchCase && lower.length === text.length && lowerTerm.length === term.length
    const haystack = useLower ? lower : text
    const needle = useLower ? lowerTerm : term
    const locate = (index: number) =>
      segments.find((segment) => index >= segment.start && index < segment.start + segment.length)

    let index = haystack.indexOf(needle)
    while (index !== -1) {
      const end = index + needle.length
      const first = locate(index)
      const last = locate(end - 1)
      if (first && last) {
        found.push({
          from: first.position + (index - first.start),
          to: last.position + (end - 1 - last.start) + 1,
        })
      }
      index = haystack.indexOf(needle, end)
    }
    return false
  })
  return found
}

type FindMeta = Partial<Pick<FindState, 'term' | 'matchCase' | 'current'>>

/** Highlights matches of a search term. Driven by the helper functions below. */
export const FindReplace = Extension.create({
  name: 'findReplace',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findReplaceKey,
        state: {
          init: () => EMPTY,
          apply(transaction, value) {
            const meta = transaction.getMeta(findReplaceKey) as FindMeta | undefined
            if (!meta && !transaction.docChanged) return value
            const term = meta?.term ?? value.term
            const matchCase = meta?.matchCase ?? value.matchCase
            const matches = findMatches(transaction.doc, term, matchCase)
            const wanted = meta?.current ?? value.current
            const current =
              matches.length === 0 ? 0 : Math.min(Math.max(wanted, 0), matches.length - 1)
            return { term, matchCase, matches, current }
          },
        },
        props: {
          decorations(state) {
            const found = findReplaceKey.getState(state)
            if (!found || found.matches.length === 0) return null
            return DecorationSet.create(
              state.doc,
              found.matches.map((match, index) =>
                Decoration.inline(match.from, match.to, {
                  class: index === found.current ? 'find-match find-match-current' : 'find-match',
                }),
              ),
            )
          },
        },
      }),
    ]
  },
})

export function getFindState(editor: Editor): FindState {
  return findReplaceKey.getState(editor.state) ?? EMPTY
}

export function setFind(editor: Editor, term: string, matchCase: boolean): void {
  editor.view.dispatch(editor.state.tr.setMeta(findReplaceKey, { term, matchCase, current: 0 }))
}

export function clearFind(editor: Editor): void {
  setFind(editor, '', false)
}

/** Moves to the next (+1) or previous (-1) match, wrapping around, and scrolls to it. */
export function stepFind(editor: Editor, delta: 1 | -1): void {
  const found = getFindState(editor)
  const count = found.matches.length
  if (count === 0) return
  const next = (found.current + delta + count) % count
  const match = found.matches[next]
  if (!match) return
  const { tr, doc } = editor.state
  editor.view.dispatch(
    tr
      .setMeta(findReplaceKey, { current: next })
      .setSelection(TextSelection.create(doc, match.from, match.to))
      .scrollIntoView(),
  )
}

/** Replaces the highlighted match; the next one then becomes the highlighted one. */
export function replaceCurrent(editor: Editor, replacement: string): void {
  if (!editor.isEditable) return
  const match = getFindState(editor).matches[getFindState(editor).current]
  if (!match) return
  editor.view.dispatch(editor.state.tr.insertText(replacement, match.from, match.to))
}

/** Replaces every match in one undoable step. Returns how many were replaced. */
export function replaceAll(editor: Editor, replacement: string): number {
  if (!editor.isEditable) return 0
  const { matches } = getFindState(editor)
  if (matches.length === 0) return 0
  const { tr } = editor.state
  for (const match of [...matches].reverse()) tr.insertText(replacement, match.from, match.to)
  editor.view.dispatch(tr)
  return matches.length
}
