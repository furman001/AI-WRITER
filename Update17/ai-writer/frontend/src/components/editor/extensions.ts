import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import StarterKit from '@tiptap/starter-kit'
import { BidiDirection } from './bidiDirection'
import { BlockLineHeight } from './blockLineHeight'
import { FindReplace } from './findReplace'
import { ImageUpload, StoredImage } from './imageExtensions'
import type { ImageLoader, ImageUploader } from './imageExtensions'
import type { ImageProblem } from './imageRules'

/**
 * Everything the editor understands. StarterKit already brings underline, strikethrough, links,
 * code blocks and the horizontal rule. Links only accept safe protocols (Tiptap blocks
 * `javascript:`) and always open in a new tab with `noopener`.
 */
export interface ImageSupport {
  loadImage: ImageLoader
  upload: ImageUploader
  onProblem: (problem: ImageProblem) => void
}

export function buildExtensions(images?: ImageSupport) {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    TextStyle,
    Color,
    FontSize,
    Highlight,
    Subscript,
    Superscript,
    // "start" and "end" follow the paragraph's direction, so Urdu and English both look right.
    TextAlign.configure({
      types: ['heading', 'paragraph'],
      alignments: ['start', 'center', 'end', 'justify'],
      defaultAlignment: 'start',
    }),
    BlockLineHeight,
    Table,
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    FindReplace,
    BidiDirection,
    StoredImage.configure({
      loadImage: images?.loadImage ?? (() => Promise.reject(new Error('off'))),
    }),
    ...(images
      ? [ImageUpload.configure({ upload: images.upload, onProblem: images.onProblem })]
      : []),
  ]
}
