import type { Editor } from '@tiptap/react'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { downloadBlob, downloadTextFile, exportFileName } from '../export/download'
import { loadDocxImage } from '../export/docxImages'
import { toDocxBlob } from '../export/toDocx'
import { toMarkdown } from '../export/toMarkdown'
import { toPlainText } from '../export/toPlainText'

/**
 * Download the open document as .docx, .txt or .md, or save it as PDF through the browser's print
 * dialog. Everything is built in the browser from what is on screen; nothing is sent anywhere.
 */
export function ExportButtons({ editor, title }: { editor: Editor | null; title: string }) {
  const { t } = useTranslation()
  const fallback = t('export.untitled')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const exportWord = async () => {
    if (!editor) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await toDocxBlob(editor.getJSON(), {
        title,
        loadImage: loadDocxImage,
      })
      downloadBlob(exportFileName(title, 'docx', fallback), blob)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const saveAsPdf = () => {
    // Browsers suggest the page title as the PDF file name.
    const previous = document.title
    document.title = exportFileName(title, '', fallback).replace(/\.$/, '')
    const restore = () => {
      document.title = previous
      window.removeEventListener('afterprint', restore)
    }
    window.addEventListener('afterprint', restore)
    window.print()
  }

  return (
    <div
      role="group"
      aria-label={t('export.label')}
      className="flex flex-wrap items-center gap-1 print:hidden"
    >
      <Download aria-hidden="true" className="size-4 text-muted-foreground" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!editor || busy}
        title={t('export.docx')}
        aria-label={t('export.docx')}
        onClick={() => void exportWord()}
      >
        {busy ? t('export.preparing') : 'Word'}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!editor}
        title={t('export.pdf')}
        aria-label={t('export.pdf')}
        onClick={saveAsPdf}
      >
        PDF
      </Button>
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
      {failed ? (
        <span role="alert" className="text-xs text-destructive">
          {t('export.failed')}
        </span>
      ) : null}
    </div>
  )
}
