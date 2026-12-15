import type { Editor } from '@tiptap/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { normalizeLink } from './normalizeLink'

export function LinkBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(
    () => (editor.getAttributes('link') as { href?: string }).href ?? '',
  )
  const [invalid, setInvalid] = useState(false)

  function apply() {
    const href = normalizeLink(value)
    if (!href) {
      setInvalid(true)
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    onClose()
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-card p-2"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}
    >
      <Input
        aria-label={t('editorTools.linkAddress')}
        aria-invalid={invalid}
        className="w-64 max-w-full"
        dir="ltr"
        placeholder="https://"
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          setInvalid(false)
        }}
      />
      <Button type="submit" size="sm">
        {t('editorTools.linkApply')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!editor.isActive('link')}
        onClick={() => {
          editor.chain().focus().extendMarkRange('link').unsetLink().run()
          onClose()
        }}
      >
        {t('editorTools.linkRemove')}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
        {t('editorTools.close')}
      </Button>
      {invalid ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {t('editorTools.linkInvalid')}
        </p>
      ) : null}
    </form>
  )
}
