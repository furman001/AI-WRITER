import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  useDeleteDocumentForever,
  useDuplicateDocument,
  useRestoreDocument,
  useTrashDocument,
} from '@/lib/api'
import type { DocumentSummary } from '@/lib/api'
import { formatDateTime } from '../formatDateTime'

export function DocumentRow({ document }: { document: DocumentSummary }) {
  const { t, i18n } = useTranslation()
  const trash = useTrashDocument()
  const duplicate = useDuplicateDocument()
  const restore = useRestoreDocument()
  const deleteForever = useDeleteDocumentForever()
  const inTrash = document.deleted_at !== null
  const title = document.title || t('documents.untitled')
  const busy =
    trash.isPending || restore.isPending || deleteForever.isPending || duplicate.isPending
  const failed = trash.isError || restore.isError || deleteForever.isError || duplicate.isError

  const confirmDelete = () => {
    if (window.confirm(t('documents.confirmDelete', { title }))) deleteForever.mutate(document.id)
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        {inTrash ? (
          <span className="block truncate font-medium" dir="auto">
            {title}
          </span>
        ) : (
          <Link
            to={`/documents/${document.id}`}
            className="block truncate font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            dir="auto"
          >
            {title}
          </Link>
        )}
        <p className="text-xs text-muted-foreground">
          {t('documents.updated', { when: formatDateTime(document.updated_at, i18n.language) })}
        </p>
        {failed ? (
          <p role="alert" className="text-xs text-destructive">
            {t('documents.actionFailed')}
          </p>
        ) : null}
      </div>
      <div className="flex gap-2">
        {inTrash ? (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => restore.mutate(document.id)}
              aria-label={`${t('documents.restore')}: ${title}`}
            >
              {t('documents.restore')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={confirmDelete}
              aria-label={`${t('documents.deleteForever')}: ${title}`}
            >
              {t('documents.deleteForever')}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                duplicate.mutate({ id: document.id, title: t('documents.copyOf', { title }) })
              }
              aria-label={`${t('documents.duplicate')}: ${title}`}
            >
              {t('documents.duplicate')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => trash.mutate(document.id)}
              aria-label={`${t('documents.trash')}: ${title}`}
            >
              {t('documents.trash')}
            </Button>
          </>
        )}
      </div>
    </li>
  )
}
