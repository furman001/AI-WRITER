import { FolderPlus, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ApiError, useCreateFolder, useDeleteFolder, useFolders, useRenameFolder } from '@/lib/api'

/** The URL value for "documents that are in no folder". */
export const NO_FOLDER = 'none'

const inputClass =
  'h-9 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

interface FolderBarProps {
  /** `null` = all documents, `NO_FOLDER` = unfiled, otherwise a folder id. */
  selected: string | null
  onSelect: (folder: string | null) => void
}

type Editing = { kind: 'create' } | { kind: 'rename'; id: string; name: string } | null

export function FolderBar({ selected, onSelect }: FolderBarProps) {
  const { t } = useTranslation()
  const folders = useFolders()
  const create = useCreateFolder()
  const rename = useRenameFolder()
  const remove = useDeleteFolder()
  const [editing, setEditing] = useState<Editing>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const current = folders.data?.find((folder) => folder.id === selected)

  const open = (next: Editing, initial = '') => {
    setEditing(next)
    setName(initial)
    setError(null)
  }

  const close = () => {
    setEditing(null)
    setError(null)
  }

  const submit = (event: React.SyntheticEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || !editing) return
    const handlers = {
      onSuccess: close,
      onError: (failure: unknown) =>
        setError(
          failure instanceof ApiError && failure.code === 'CONFLICT'
            ? t('folders.nameTaken')
            : t('folders.failed'),
        ),
    }
    if (editing.kind === 'create') {
      create.mutate(trimmed, {
        ...handlers,
        onSuccess: (created) => {
          onSelect(created.id)
          close()
        },
      })
    } else {
      rename.mutate({ id: editing.id, name: trimmed }, handlers)
    }
  }

  const confirmDelete = () => {
    if (!current) return
    if (!window.confirm(t('folders.confirmDelete', { name: current.name }))) return
    remove.mutate(current.id, { onSuccess: () => onSelect(null) })
  }

  const chip = (value: string | null, label: string) => (
    <Button
      key={value ?? 'all'}
      variant={selected === value ? 'secondary' : 'outline'}
      size="sm"
      aria-pressed={selected === value}
      onClick={() => onSelect(value)}
    >
      <span dir="auto">{label}</span>
    </Button>
  )

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label={t('folders.label')}
        className="flex flex-wrap items-center gap-2"
      >
        {chip(null, t('folders.all'))}
        {chip(NO_FOLDER, t('folders.none'))}
        {folders.data?.map((folder) => chip(folder.id, folder.name))}
        <Button variant="ghost" size="sm" onClick={() => open({ kind: 'create' })}>
          <FolderPlus aria-hidden="true" />
          {t('folders.new')}
        </Button>
      </div>

      {current && !editing ? (
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              open({ kind: 'rename', id: current.id, name: current.name }, current.name)
            }
          >
            <Pencil aria-hidden="true" />
            {t('folders.rename')}
          </Button>
          <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={confirmDelete}>
            <Trash2 aria-hidden="true" />
            {t('folders.delete')}
          </Button>
        </div>
      ) : null}

      {editing ? (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <input
            autoFocus
            aria-label={t('folders.nameLabel')}
            placeholder={t('folders.namePlaceholder')}
            value={name}
            maxLength={100}
            dir="auto"
            className={inputClass}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            disabled={create.isPending || rename.isPending || !name.trim()}
          >
            {editing.kind === 'create' ? t('folders.create') : t('folders.save')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {t('folders.cancel')}
          </Button>
          {error ? (
            <p role="alert" className="w-full text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  )
}
