import { History } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  errorMessageKey,
  useCreateVersion,
  useRestoreVersion,
  useVersion,
  useVersions,
} from '@/lib/api'
import { formatDateTime } from '../formatDateTime'
import { contentToText } from '../versionText'

interface VersionHistoryProps {
  documentId: string
  /** The document is in the trash or has a save conflict: history can be read, not changed. */
  disabled: boolean
  /** Sends any unsaved edits to the server first, so a version reflects what the person sees. */
  saveNow: () => Promise<void>
  /** The revision the editor's next save is based on. */
  getRevision: () => number
  /** Called after a successful restore; the parent loads the restored document. */
  onRestored: () => void
}

/** The "Version history" button and its panel: list, preview, save a version, restore. */
export function VersionHistory({
  documentId,
  disabled,
  saveNow,
  getRevision,
  onRestored,
}: VersionHistoryProps) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const versions = useVersions(documentId, open)
  const preview = useVersion(documentId, selected)
  const create = useCreateVersion(documentId)
  const restore = useRestoreVersion(documentId)

  const saveVersion = async () => {
    await saveNow()
    create.mutate('manual')
  }

  const restoreSelected = async () => {
    if (!selected) return
    await saveNow()
    restore.mutate(
      { versionId: selected, baseRevision: getRevision() },
      {
        onSuccess: () => {
          setConfirming(false)
          setSelected(null)
          setOpen(false)
          onRestored()
        },
      },
    )
  }

  return (
    <div className="space-y-3 print:hidden">
      <Button
        type="button"
        variant={open ? 'secondary' : 'outline'}
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <History aria-hidden="true" className="size-4" />
        {t('versions.title')}
      </Button>

      {open ? (
        <section
          aria-label={t('versions.title')}
          className="space-y-3 rounded-md border border-input bg-card p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{t('versions.help')}</p>
            <Button
              type="button"
              size="sm"
              disabled={disabled || create.isPending}
              onClick={() => void saveVersion()}
            >
              {t('versions.saveNow')}
            </Button>
          </div>

          {create.data && !create.data.created ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('versions.nothingNew')}
            </p>
          ) : null}
          {create.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {t(errorMessageKey(create.error))}
            </p>
          ) : null}

          {versions.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('versions.loading')}
            </p>
          ) : versions.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {t(errorMessageKey(versions.error))}
            </p>
          ) : versions.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('versions.empty')}</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <ul aria-label={t('versions.list')} className="max-h-72 space-y-1 overflow-y-auto">
                {versions.data.map((version) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      aria-pressed={selected === version.id}
                      onClick={() => {
                        setSelected(version.id)
                        setConfirming(false)
                        restore.reset()
                      }}
                      className={`w-full rounded-md border px-3 py-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected === version.id ? 'border-ring bg-muted' : 'border-input'
                      }`}
                    >
                      <span className="block font-medium">
                        {formatDateTime(version.created_at, i18n.language)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`versions.reason.${version.reason}`)} ·{' '}
                        {t('versions.characters', { count: version.char_count })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              <div className="space-y-2">
                {selected === null ? (
                  <p className="text-sm text-muted-foreground">{t('versions.choose')}</p>
                ) : preview.isPending ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {t('versions.loading')}
                  </p>
                ) : preview.isError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {t(errorMessageKey(preview.error))}
                  </p>
                ) : (
                  <>
                    <div
                      role="region"
                      aria-label={t('versions.preview')}
                      dir="auto"
                      className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border border-input p-3 text-sm"
                    >
                      {contentToText(preview.data.content) || t('versions.emptyText')}
                    </div>
                    {confirming ? (
                      <div role="alert" className="space-y-2 rounded-md bg-muted p-3 text-sm">
                        <p>{t('versions.confirm')}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={restore.isPending}
                            onClick={() => void restoreSelected()}
                          >
                            {t('versions.restoreConfirm')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirming(false)}
                          >
                            {t('versions.cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={disabled}
                        onClick={() => setConfirming(true)}
                      >
                        {t('versions.restore')}
                      </Button>
                    )}
                    {restore.isError ? (
                      <p role="alert" className="text-sm text-destructive">
                        {t(errorMessageKey(restore.error))}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}
