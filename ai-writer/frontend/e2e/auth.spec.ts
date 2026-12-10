import { expect, test } from '@playwright/test'
import { mockApi, mockSupabase, signIn, TEST_EMAIL } from './support'

test.beforeEach(async ({ page }) => {
  await mockApi(page)
})

test('a signed-out visitor is sent to the sign-in page', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/settings')

  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
})

test('a wrong password shows an error and stays on the sign-in page', async ({ page }) => {
  await mockSupabase(page, { wrongPassword: true })
  await page.goto('/')
  await page.getByLabel('Email address').fill(TEST_EMAIL)
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByText('The email or password is incorrect.')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test('signing in works, the session survives a reload, and signing out protects the app', async ({
  page,
}) => {
  await mockSupabase(page)
  await signIn(page)
  await expect(page.getByText(TEST_EMAIL)).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/login$/)
})

test('the sign-in page works in Urdu and right-to-left', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ur')

  await expect(page.getByRole('heading', { level: 1, name: 'سائن اِن کریں' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})
