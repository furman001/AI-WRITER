import { useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  clearFind,
  getFindState,
  replaceAll,
  replaceCurrent,
  setFind,
  stepFind,
} from './findReplace'

export function FindReplaceBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation()
  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [replacedCount, setReplacedCount] = useState<number | null>(null)

  const found = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const state = current ? getFindState(current) : null
      return { count: state?.matches.length ?? 0, current: state?.current ?? 0 }
    },
    equalityFn: (a, b) => a?.count === b?.count && a?.current === b?.current,
  })

  // Closing the bar removes the highlights.
  useEffect(() => () => clearFind(editor), [editor])

  const count = found?.count ?? 0
  const canReplace = editor.isEditable && count > 0

  return (
    <div
      role="search"
      aria-label={t('editorTools.find')}
      className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-card p-2"
    >
      <Input
        aria-label={t('editorTools.findText')}
        className="w-48 max-w-full"
        value={term}
        onChange={(event) => {
          setTerm(event.target.value)
          setReplacedCount(null)
          setFind(editor, event.target.value, matchCase)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            stepFind(editor, event.shiftKey ? -1 : 1)
          }
        }}
      />
      <Input
        aria-label={t('editorTools.replaceWith')}
        className="w-48 max-w-full"
        value={replacement}
        onChange={(event) => setReplacement(event.target.value)}
      />
      <label className="flex items-center gap-1 text-sm">
        <input
          type="checkbox"
          checked={matchCase}
          onChange={(event) => {
            setMatchCase(event.target.checked)
            setFind(editor, term, event.target.checked)
          }}
        />
        {t('editorTools.matchCase')}
      </label>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-9"
        aria-label={t('editorTools.findPrevious')}
        title={t('editorTools.findPrevious')}
        disabled={count === 0}
        onClick={() => stepFind(editor, -1)}
      >
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-9"
        aria-label={t('editorTools.findNext')}
        title={t('editorTools.findNext')}
        disabled={count === 0}
        onClick={() => stepFind(editor, 1)}
      >
        <ChevronDown aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!canReplace}
        onClick={() => replaceCurrent(editor, replacement)}
      >
        {t('editorTools.replace')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!canReplace}
        onClick={() => setReplacedCount(replaceAll(editor, replacement))}
      >
        {t('editorTools.replaceAll')}
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-9"
        aria-label={t('editorTools.close')}
        title={t('editorTools.close')}
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </Button>
      <p className="w-full text-xs text-muted-foreground" role="status">
        {replacedCount !== null
          ? t('editorTools.replacedCount', { count: replacedCount })
          : term
            ? count === 0
              ? t('editorTools.noMatches')
              : t('editorTools.matchPosition', { current: (found?.current ?? 0) + 1, total: count })
            : ''}
      </p>
    </div>
  )
}
