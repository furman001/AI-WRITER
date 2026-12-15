import type { Editor } from '@tiptap/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** Edits the description (alt text) of the selected picture, for screen readers. */
export function ImageAltBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(
    () => (editor.getAttributes('image') as { alt?: string | null }).alt ?? '',
  )

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-card p-2"
      onSubmit={(event) => {
        event.preventDefault()
        editor
          .chain()
          .focus()
          .updateAttributes('image', { alt: value.trim().slice(0, 300) || null })
          .run()
        onClose()
      }}
    >
      <Input
        aria-label={t('images.altLabel')}
        className="w-80 max-w-full"
        maxLength={300}
        placeholder={t('images.altPlaceholder')}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <Button type="submit" size="sm">
        {t('editorTools.linkApply')}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
        {t('editorTools.close')}
      </Button>
    </form>
  )
}
