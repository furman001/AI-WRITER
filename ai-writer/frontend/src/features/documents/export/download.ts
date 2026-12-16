const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

/** A safe file name from a document title (letters of any language, digits, spaces, . _ -). */
export function exportFileName(title: string, extension: string, fallback: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim()
  return `${cleaned || fallback}.${extension}`
}

/** Starts a browser download of `text` as a UTF-8 file. Nothing is sent anywhere. */
export function downloadTextFile(fileName: string, text: string, mimeType: string, bom = false) {
  const blob = new Blob([bom ? BYTE_ORDER_MARK + text : text], {
    type: `${mimeType};charset=utf-8`,
  })
  downloadBlob(fileName, blob)
}

/** Starts a browser download of a file made in the browser. Nothing is sent anywhere. */
export function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
