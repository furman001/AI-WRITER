export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
/** Same limit as the server default; the server is the one that enforces it. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export type ImageProblem = 'unsupported' | 'tooLarge' | 'failed'

/** A quick check before uploading. The server checks the real bytes again. */
export function checkImageFile(file: File): ImageProblem | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'unsupported'
  if (file.size > MAX_IMAGE_BYTES) return 'tooLarge'
  return null
}
