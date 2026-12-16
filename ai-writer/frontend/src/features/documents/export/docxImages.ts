import { fetchImage } from '@/lib/api'
import type { DocxImage } from './toDocx'

type Kind = 'png' | 'jpg' | 'gif' | 'webp'

function sniff(bytes: Uint8Array): Kind | null {
  const starts = (signature: number[], offset = 0) =>
    signature.every((value, index) => bytes[offset + index] === value)
  if (starts([0x89, 0x50, 0x4e, 0x47])) return 'png'
  if (starts([0xff, 0xd8, 0xff])) return 'jpg'
  if (starts([0x47, 0x49, 0x46, 0x38])) return 'gif'
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'webp'
  return null
}

/** Loads a stored picture for Word. WebP is converted to PNG because Word does not read it. */
export async function loadDocxImage(imageId: string): Promise<DocxImage | null> {
  try {
    const blob = await fetchImage(imageId)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const kind = sniff(bytes)
    if (!kind) return null
    const bitmap = await createImageBitmap(blob)
    const { width, height } = bitmap
    if (kind !== 'webp') {
      bitmap.close()
      return { data: bytes, type: kind, width, height }
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    bitmap.close()
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) return null
    return { data: new Uint8Array(await png.arrayBuffer()), type: 'png', width, height }
  } catch {
    return null
  }
}
