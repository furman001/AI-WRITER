import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessageKey, useFiles, useUploadFile } from '@/lib/api'
import { FileRow } from './FileRow'
import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_BYTES } from './uploadRules'

type Problem = { name: string; key: 'files.tooLarge' | 'files.unsupported' | 'api'; api?: unknown }

export function FilesPage() {
  const { t } = useTranslation()
  const files = useFiles()
  const upload = useUploadFile()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [problems, setProblems] = useState<Problem[]>([])

  const send = async (selected: File[]) => {
    const found: Problem[] = []
    for (const file of selected) {
      const lower = file.name.toLowerCase()
      if (!ACCEPTED_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
        found.push({ name: file.name, key: 'files.unsupported' })
      } else if (file.size > MAX_UPLOAD_BYTES) {
        found.push({ name: file.name, key: 'files.tooLarge' })
      } else {
        try {
          await upload.mutateAsync(file)
        } catch (error) {
          found.push({ name: file.name, key: 'api', api: error })
        }
      }
    }
    setProblems(found)
    if (input.current) input.current.value = ''
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void send(Array.from(event.dataTransfer.files))
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('files.title')}</h1>
        <p className="text-muted-foreground">{t('files.subtitle')}</p>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-8 text-center ${
          dragging ? 'border-ring bg-muted' : 'border-input'
        }`}
      >
        <Upload aria-hidden="true" className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t('files.drop')}</p>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_EXTENSIONS.join(',')}
          aria-label={t('files.choose')}
          data-testid="file-input"
          onChange={(event) => void send(Array.from(event.target.files ?? []))}
        />
        <Button disabled={upload.isPending} onClick={() => input.current?.click()}>
          {upload.isPending ? t('files.uploading') : t('files.choose')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('files.limits')}</p>
        <p className="text-xs text-muted-foreground">{t('files.scanNote')}</p>
      </div>

      {problems.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-destructive">
          {problems.map((problem) => (
            <li key={problem.name} dir="auto">
              {problem.name}:{' '}
              {problem.key === 'api' ? t(errorMessageKey(problem.api)) : t(problem.key)}
            </li>
          ))}
        </ul>
      ) : null}

      {files.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : files.isError ? (
        <ErrorState error={files.error} onRetry={() => void files.refetch()} />
      ) : files.data.length === 0 ? (
        <p className="text-muted-foreground">{t('files.empty')}</p>
      ) : (
        <ul
          aria-label={t('files.list')}
          className="divide-y divide-border rounded-lg border border-input"
        >
          {files.data.map((file) => (
            <FileRow key={file.id} file={file} />
          ))}
        </ul>
      )}
    </div>
  )
}
