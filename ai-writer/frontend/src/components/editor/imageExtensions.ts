import Image from '@tiptap/extension-image'
import { Extension } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { checkImageFile } from './imageRules'
import type { ImageProblem } from './imageRules'

export type ImageLoader = (imageId: string) => Promise<string>
export type ImageUploader = (file: File) => Promise<{ id: string }>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A picture stored on the server. The document only keeps its id (`imageId`) and a description
 * (`alt`), never an address: pictures from outside (a web address or inline data) are not
 * accepted, so a document cannot make the browser contact another site.
 */
export const StoredImage = Image.extend<{ loadImage: ImageLoader }>({
  name: 'image',
  inline: false,
  group: 'block',
  draggable: true,

  addOptions() {
    return { ...this.parent?.(), loadImage: () => Promise.reject(new Error('No image loader')) }
  },

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const value = element.getAttribute('data-image-id')
          return value && UUID.test(value) ? value : null
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.imageId === 'string' ? { 'data-image-id': attributes.imageId } : {},
      },
      alt: { default: null },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'img[data-image-id]',
        // A bad id means the picture is dropped, not kept as an empty node.
        getAttrs: (element: HTMLElement | string) =>
          typeof element !== 'string' && UUID.test(element.getAttribute('data-image-id') ?? '')
            ? null
            : false,
      },
    ]
  },

  addNodeView() {
    const { loadImage } = this.options
    return ({ node }) => {
      const dom = document.createElement('img')
      dom.className = 'editor-image'
      dom.draggable = false
      let current = ''
      const show = (next: typeof node) => {
        dom.alt = typeof next.attrs.alt === 'string' ? next.attrs.alt : ''
        const id: unknown = next.attrs.imageId
        if (typeof id !== 'string' || id === current) return
        current = id
        dom.removeAttribute('src')
        loadImage(id)
          .then((url) => {
            if (current === id) dom.src = url
          })
          .catch(() => {
            dom.dataset.failed = 'true'
          })
      }
      show(node)
      return {
        dom,
        update: (updated) => {
          if (updated.type.name !== 'image') return false
          show(updated)
          return true
        },
      }
    }
  },
})

interface UploadStorage {
  editor: Editor | null
  options: { upload: ImageUploader; onProblem: (problem: ImageProblem) => void } | null
}

async function insertAll(state: UploadStorage, files: File[], at?: number) {
  let position = at
  for (const file of files) {
    const { editor, options } = state
    if (!editor || !options || editor.isDestroyed) return
    const problem = checkImageFile(file)
    if (problem) {
      options.onProblem(problem)
      continue
    }
    try {
      const { id } = await options.upload(file)
      if (editor.isDestroyed) return
      const node = { type: 'image', attrs: { imageId: id, alt: null } }
      if (position === undefined) editor.chain().focus().insertContent(node).run()
      else
        editor
          .chain()
          .insertContentAt(Math.min(position, editor.state.doc.content.size), node)
          .run()
    } catch {
      options.onProblem('failed')
    }
    position = undefined
  }
}

/** Uploads pictures and inserts them into the editor (toolbar button, paste and drop use this). */
export function insertImages(editor: Editor, files: File[], position?: number): boolean {
  // Read from the editor: Tiptap keeps its own copy of an extension's storage.
  const state = (editor.storage as unknown as Record<string, UploadStorage | undefined>).imageUpload
  if (!state || files.length === 0) return false
  void insertAll(state, files, position)
  return true
}

/** Pasting or dropping pictures uploads them and inserts them. */
export const ImageUpload = Extension.create<
  {
    upload: ImageUploader
    onProblem: (problem: ImageProblem) => void
  },
  UploadStorage
>({
  name: 'imageUpload',

  addOptions() {
    return { upload: () => Promise.reject(new Error('No uploader')), onProblem: () => undefined }
  },

  addStorage() {
    return { editor: null, options: null }
  },

  onBeforeCreate() {
    // Options are read here, once the extension has been configured.
    this.storage.editor = this.editor
    this.storage.options = this.options
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    const imagesIn = (list: FileList | null | undefined) =>
      Array.from(list ?? []).filter((file) => file.type.startsWith('image/'))
    return [
      new Plugin({
        key: new PluginKey('imageUpload'),
        props: {
          handlePaste: (_view, event) => {
            const files = imagesIn(event.clipboardData?.files)
            if (files.length === 0) return false
            event.preventDefault()
            return insertImages(editor, files)
          },
          handleDrop: (view, event) => {
            const files = imagesIn(event.dataTransfer?.files)
            if (files.length === 0) return false
            event.preventDefault()
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
            return insertImages(editor, files, at)
          },
        },
      }),
    ]
  },
})
