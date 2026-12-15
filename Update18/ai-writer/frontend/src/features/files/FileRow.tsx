import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { downloadFile, errorMessageKey, useDeleteFile, useReadFileWithAi } from '@/lib/api'
import type { StoredFile } from '@/lib/api'
import { formatDateTime } from '../documents/formatDateTime'

const KNOWN_FAILURES = [
  'NO_TEXT',
  'NO_TEXT_SCAN',
  'ENCRYPTED_FILE',
  'CORRUPT_FILE',
  'TOO_MANY_PAGES',
  'UNSUPPORTED_ENCODING',
  'UNSUPPORTED_FILE_TYPE',
  'TIMEOUT',
  'TOO_LARGE',
  'FILE_MISSING',
  'TOO_MANY_ATTEMPTS',
  'INTERNAL_ERROR',
  'OCR_UNAVAILABLE',
  'OCR_TOO_MANY_PAGES',
  'OCR_TIMEOUT',
  'OCR_RATE_LIMITED',
  'OCR_REJECTED',
  'OCR_FAILED',
  'OCR_TOO_LONG',
  'OCR_NO_TEXT',
] as const
type Failure = (typeof KNOWN_FAILURES)[number]
const failureKey = (code: string | null): Failure | 'UNKNOWN' =>
  KNOWN_FAILURES.find((known) => known === code) ?? 'UNKNOWN'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function FileRow({ file }: { file: StoredFile }) {
  const { t, i18n } = useTranslation()
  const remove = useDeleteFile()
  const readWithAi = useReadFileWithAi()
  const [asking, setAsking] = useState(false)
  const [downloadError, setDownloadError] = useState<unknown>(null)

  const download = async () => {
    setDownloadError(null)
    try {
      const blob = await downloadFile(file.id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file.original_name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setDownloadError(error)
    }
  }

  const variant =
    file.status === 'processed' ? 'success' : file.status === 'failed' ? 'destructive' : 'secondary'

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-1">
        <span className="block truncate font-medium" dir="auto">
          {file.original_name}
        </span>
        <p className="text-xs text-muted-foreground">
          {formatSize(file.size_bytes)} · {formatDateTime(file.created_at, i18n.language)}
          {file.page_count ? ` · ${t('files.pages', { count: file.page_count })}` : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={variant}>{t(`files.status.${file.status}`)}</Badge>
          {file.status === 'needs_ocr' && file.error_code ? (
            <span
              role={file.error_code === 'NO_TEXT' ? undefined : 'alert'}
              className={
                file.error_code === 'NO_TEXT'
                  ? 'text-xs text-muted-foreground'
                  : 'text-xs text-destructive'
              }
            >
              {t(
                `files.failure.${file.error_code === 'NO_TEXT' ? 'NO_TEXT_SCAN' : failureKey(file.error_code)}`,
              )}
            </span>
          ) : null}
          {readWithAi.isError ? (
            <span role="alert" className="text-xs text-destructive">
              {t(errorMessageKey(readWithAi.error))}
            </span>
          ) : null}
          {file.status === 'failed' ? (
            <span role="alert" className="text-xs text-destructive">
              {t(`files.failure.${failureKey(file.error_code)}`)}
            </span>
          ) : null}
          {downloadError ? (
            <span role="alert" className="text-xs text-destructive">
              {t(errorMessageKey(downloadError))}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {file.status === 'needs_ocr' && !asking ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              readWithAi.reset()
              setAsking(true)
            }}
          >
            {t('files.readWithAi')}
          </Button>
        ) : null}
        {file.document_id ? (
          <Button asChild size="sm" variant="outline">
            <Link to={`/documents/${file.document_id}`}>{t('files.openDocument')}</Link>
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => void download()}>
          {t('files.download')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(t('files.confirmDelete', { name: file.original_name }))) {
              remove.mutate(file.id)
            }
          }}
        >
          {t('files.delete')}
        </Button>
      </div>
      {asking && file.status === 'needs_ocr' ? (
        <div
          role="group"
          aria-label={t('files.ocrNoticeTitle')}
          className="w-full space-y-2 rounded-md border border-input bg-muted p-3 text-sm"
        >
          <p className="font-medium">{t('files.ocrNoticeTitle')}</p>
          <p>{t('files.ocrNotice')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={readWithAi.isPending}
              onClick={() => {
                readWithAi.mutate(file.id, { onSettled: () => setAsking(false) })
              }}
            >
              {t('files.ocrConfirm')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t('files.ocrCancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
