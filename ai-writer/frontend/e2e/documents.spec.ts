import { expect, test } from '@playwright/test'
import { mockApi, mockSupabase, signIn } from './support'

test.beforeEach(async ({ page }) => {
  await mockApi(page)
  await mockSupabase(page)
  await signIn(page)
})

test('create, write (English and Urdu), reload, trash and restore a document', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await expect(page.getByText('No documents yet')).toBeVisible()

  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByRole('textbox', { name: 'Document title' }).fill('Plan ایک منصوبہ')
  const editor = page.getByRole('textbox', { name: 'Document editor' })
  await editor.click()
  await page.keyboard.type('Hello world')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('یہ ایک اردو جملہ ہے')

  await expect(page.getByRole('status')).toHaveText('All changes saved', { timeout: 10_000 })

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Document title' })).toHaveValue('Plan ایک منصوبہ')
  const reloaded = page.getByRole('textbox', { name: 'Document editor' })
  await expect(reloaded).toContainText('Hello world')
  await expect(reloaded).toContainText('یہ ایک اردو جملہ ہے')

  await page.getByRole('link', { name: 'All documents' }).click()
  await page.getByRole('button', { name: /Move to trash/ }).click()
  await expect(page.getByText('No documents yet')).toBeVisible()

  await page.getByRole('button', { name: 'Trash' }).click()
  await page.getByRole('button', { name: /^Restore:/ }).click()
  await expect(page.getByText('The trash is empty')).toBeVisible()
})

test('search and duplicate', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  for (const title of ['Budget', 'Trip']) {
    await page.getByRole('button', { name: 'New document' }).click()
    await page.getByRole('textbox', { name: 'Document title' }).fill(title)
    await expect(page.getByRole('status')).toHaveText('All changes saved', { timeout: 10_000 })
    await page.getByRole('link', { name: 'All documents' }).click()
  }

  await page.getByRole('searchbox', { name: 'Search documents' }).fill('tri')
  await expect(page.getByRole('link', { name: 'Trip' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Budget' })).toHaveCount(0)
  await expect(page).toHaveURL(/q=tri/)

  await page.reload()
  await expect(page.getByRole('searchbox', { name: 'Search documents' })).toHaveValue('tri')

  await page.getByRole('button', { name: 'Duplicate: Trip' }).click()
  await expect(page.getByRole('link', { name: 'Trip (copy)' })).toBeVisible()
})

test('create a folder, put a document in it, filter, delete the folder', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByRole('textbox', { name: 'Document title' }).fill('Chapter')
  await expect(page.getByRole('status')).toHaveText('Unsaved changes')
  await expect(page.getByRole('status')).toHaveText('All changes saved', { timeout: 10_000 })
  await page.getByRole('link', { name: 'All documents' }).click()

  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Book ڈرافٹ')
  await page.getByRole('button', { name: 'Create' }).click()
  const bar = page.getByRole('group', { name: 'Folders' })
  await expect(bar.getByRole('button', { name: 'Book ڈرافٹ' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText('No documents yet')).toBeVisible()

  await bar.getByRole('button', { name: 'All documents' }).click()
  await page
    .getByRole('combobox', { name: 'Move to folder: Chapter' })
    .selectOption({ label: 'Book ڈرافٹ' })
  await bar.getByRole('button', { name: 'Book ڈرافٹ' }).click()
  await expect(page.getByRole('link', { name: 'Chapter' })).toBeVisible()

  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Delete folder' }).click()
  await expect(bar.getByRole('button', { name: 'Book ڈرافٹ' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Chapter' })).toBeVisible()
})

test('AI improves the selected text only after you accept', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  const editor = page.getByRole('textbox', { name: 'Document editor' })
  await editor.click()
  await page.keyboard.type('Hello world')

  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Improve' }).click()
  await expect(page.getByTestId('ai-suggestion')).toHaveText('Improved: Hello world')
  await expect(page.getByText('Working on your selected text.')).toBeVisible()
  await expect(editor).toHaveText('Hello world')

  await page.getByRole('button', { name: 'Replace text' }).click()
  await expect(editor).toHaveText('Improved: Hello world')
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: 10_000,
  })
})

test('upload a text file and see it in the Files list', async ({ page }) => {
  await page.getByRole('link', { name: 'Files' }).first().click()
  await expect(page.getByText('No files yet.')).toBeVisible()

  await page.getByTestId('file-input').setInputFiles({
    name: 'Notes اردو.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  })

  const list = page.getByRole('list', { name: 'Uploaded files' })
  await expect(list.getByText('Notes اردو.txt')).toBeVisible()
  await expect(list.getByText('Ready')).toBeVisible()
})

test('insert a picture, describe it, and it survives a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByRole('textbox', { name: 'Document title' }).fill('With picture')
  await page.getByRole('textbox', { name: 'Document editor' }).click()
  await page.keyboard.type('Before the picture')

  await page.getByLabel('Choose pictures').setInputFiles({
    name: 'cat.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not-a-real-png'),
  })
  const picture = page.locator('.ProseMirror img.editor-image')
  await expect(picture).toBeVisible()
  await expect(picture).toHaveAttribute('src', /^blob:/)

  await picture.click()
  await page.getByRole('button', { name: 'Picture description' }).click()
  await page.getByRole('textbox', { name: /Picture description/ }).fill('A cat')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(picture).toHaveAttribute('alt', 'A cat')

  await expect(page.getByRole('status')).toHaveText('All changes saved', { timeout: 10_000 })
  await page.reload()
  const reloaded = page.locator('.ProseMirror img.editor-image')
  await expect(reloaded).toHaveAttribute('alt', 'A cat')
  await expect(reloaded).toHaveAttribute('src', /^blob:/)
})

test('a picture that is not allowed shows a clear message', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByLabel('Choose pictures').setInputFiles({
    name: 'drawing.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  })
  await expect(page.getByRole('alert')).toContainText('Only PNG, JPEG, WebP and GIF')
  await expect(page.locator('.ProseMirror img')).toHaveCount(0)
})

test('a picture waits for the owner, then is read with AI after confirmation', async ({ page }) => {
  await page.getByRole('link', { name: 'Files' }).first().click()
  await page.getByTestId('file-input').setInputFiles({
    name: 'receipt.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not-a-real-png'),
  })
  const list = page.getByRole('list', { name: 'Uploaded files' })
  await expect(list.getByText('Needs AI reading')).toBeVisible()

  await list.getByRole('button', { name: 'Read text with AI' }).click()
  await expect(page.getByText('sent over the internet to Google Gemini')).toBeVisible()
  await page.getByRole('button', { name: 'Send and read' }).click()

  await expect(list.getByText('Ready')).toBeVisible()
  await expect(list.getByRole('link', { name: 'Open document' })).toBeVisible()
})

test('download a Word file and open the PDF print dialog', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByRole('textbox', { name: 'Document title' }).fill('Export me')
  await page.getByRole('textbox', { name: 'Document editor' }).click()
  await page.keyboard.type('Hello Word. یہ اردو ہے')

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download as Word (.docx)' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('Export me.docx')
  const path = await download.path()
  const { readFileSync } = await import('node:fs')
  const bytes = readFileSync(path)
  expect(bytes.subarray(0, 2).toString()).toBe('PK') // a zip package, as .docx is

  await page.evaluate(() => {
    ;(window as unknown as { printed: string[] }).printed = []
    window.print = () => (window as unknown as { printed: string[] }).printed.push(document.title)
  })
  await page.getByRole('button', { name: /Save as PDF/ }).click()
  expect(await page.evaluate(() => (window as unknown as { printed: string[] }).printed)).toEqual([
    'Export me',
  ])
})

test('Research: search, answer with consent, insert answer and sources', async ({ page }) => {
  await page.getByRole('link', { name: 'Documents' }).first().click()
  await page.getByRole('button', { name: 'New document' }).click()
  const editor = page.getByRole('textbox', { name: 'Document editor' })
  await editor.click()
  await page.keyboard.type('My notes')

  await page.getByRole('button', { name: 'Research' }).click()
  await page.getByRole('searchbox', { name: 'Search the web' }).fill('clean energy')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('Panels turn light into power.')).toBeVisible()

  await page.getByRole('checkbox', { name: /Solar basics/ }).check()
  await page.getByRole('button', { name: 'Answer with sources' }).click()
  await expect(page.getByText(/will be sent to Google Gemini/)).toBeVisible()
  await page.getByRole('button', { name: 'Send and answer' }).click()
  await expect(page.getByTestId('research-answer')).toHaveText('Solar is clean [1].')
  await expect(editor).toHaveText('My notes')

  await page.getByRole('button', { name: 'Insert answer and sources' }).click()
  await expect(editor).toContainText('Solar is clean [1].')
  await expect(editor.getByRole('link', { name: 'Solar basics' })).toHaveAttribute(
    'href',
    'https://one.example/solar',
  )
})
