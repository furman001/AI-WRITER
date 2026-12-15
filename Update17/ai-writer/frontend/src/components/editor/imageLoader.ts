import { fetchImage } from '@/lib/api'

const cache = new Map<string, Promise<string>>()

/**
 * Loads a stored picture through the API (with the sign-in token) and returns a local blob URL.
 * Results are cached per picture so the same image is only downloaded once per session.
 */
export function loadImage(imageId: string): Promise<string> {
  let pending = cache.get(imageId)
  if (!pending) {
    pending = fetchImage(imageId).then((blob) => URL.createObjectURL(blob))
    cache.set(imageId, pending)
    // A failed load must be retried next time, not remembered.
    pending.catch(() => cache.delete(imageId))
  }
  return pending
}
