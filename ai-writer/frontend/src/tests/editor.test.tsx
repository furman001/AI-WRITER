import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RichTextEditor } from '@/components/editor/RichTextEditor'

describe('RichTextEditor foundation', () => {
  it('renders ProseMirror JSON content, including Urdu, with automatic text direction', async () => {
    render(
      <RichTextEditor
        ariaLabel="Document editor"
        content={{
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'یہ ایک اردو جملہ ہے' }] },
          ],
        }}
      />,
    )

    const editor = await screen.findByRole('textbox', { name: 'Document editor' })

    expect(editor).toHaveAttribute('dir', 'auto')
    expect(editor).toHaveTextContent('Hello world')
    expect(editor).toHaveTextContent('یہ ایک اردو جملہ ہے')
  })

  it('can be read-only', async () => {
    render(
      <RichTextEditor ariaLabel="Viewer" editable={false} content={{ type: 'doc', content: [] }} />,
    )

    expect(await screen.findByRole('textbox', { name: 'Viewer' })).toHaveAttribute(
      'contenteditable',
      'false',
    )
  })
})
