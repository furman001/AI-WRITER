import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { downloadFile, errorMessageKey, useDeleteFile } from '@/lib/api'
import type { StoredFile } from '@/lib/api'
import { formatDateTime } from '../documents/formatDateTime'

const KNOWN_FAILURES = [
  'NO_TEXT',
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
    </li>
  )
}
