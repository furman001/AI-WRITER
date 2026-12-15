import type { Editor } from '@tiptap/react'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { downloadTextFile, exportFileName } from '../export/download'
import { toMarkdown } from '../export/toMarkdown'
import { toPlainText } from '../export/toPlainText'

/** Download the open document as .txt or .md. Built in the browser from what is on screen. */
export function ExportButtons({ editor, title }: { editor: Editor | null; title: string }) {
  const { t } = useTranslation()
  const fallback = t('export.untitled')

  return (
    <div
      role="group"
      aria-label={t('export.label')}
      className="flex items-center gap-1 print:hidden"
    >
      <Download aria-hidden="true" className="size-4 text-muted-foreground" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!editor}
        title={t('export.txt')}
        aria-label={t('export.txt')}
        onClick={() =>
          editor &&
          downloadTextFile(
            exportFileName(title, 'txt', fallback),
            toPlainText(editor.getJSON()),
            'text/plain',
            true,
          )
        }
      >
        TXT
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!editor}
        title={t('export.md')}
        aria-label={t('export.md')}
        onClick={() =>
          editor &&
          downloadTextFile(
            exportFileName(title, 'md', fallback),
            toMarkdown(editor.getJSON()),
            'text/markdown',
          )
        }
      >
        Markdown
      </Button>
    </div>
  )
}
