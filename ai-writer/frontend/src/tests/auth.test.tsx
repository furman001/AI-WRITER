import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { PREFERENCES_APPLIED_KEY } from '@/app/useApplySavedPreferences'
import { SignInError } from '@/lib/auth/types'
import {
  fakeAuthClient,
  healthyApi,
  jsonResponse,
  mePayload,
  mockApi,
  overviewPayload,
  renderApp,
} from './helpers'

describe('route protection', () => {
  it('sends a signed-out visitor to the sign-in page', async () => {
    healthyApi()
    await renderApp('/', fakeAuthClient(null))

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument()
  })

  it('protects the settings page too', async () => {
    healthyApi()
    await renderApp('/settings', fakeAuthClient(null))

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
  })

  it('lets a signed-in user in and shows their email', async () => {
    healthyApi()
    await renderApp()

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByText('appwrite01@gmail.com')).toBeInTheDocument()
  })

  it('redirects a signed-in user away from the sign-in page', async () => {
    healthyApi()
    await renderApp('/login')

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
  })
})

describe('sign in', () => {
  it('signs in with valid credentials and opens the dashboard', async () => {
    healthyApi()
    const client = fakeAuthClient(null)
    await renderApp('/login', client)

    await userEvent.type(await screen.findByLabelText('Email address'), 'appwrite01@gmail.com')
    await userEvent.type(screen.getByLabelText('Password'), 'secret-password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(client.signInCalls).toEqual([['appwrite01@gmail.com', 'secret-password']])
  })

  it('shows a clear message for wrong credentials and stays on the page', async () => {
    healthyApi()
    const client = fakeAuthClient(null, () =>
      Promise.reject(new SignInError('INVALID_CREDENTIALS')),
    )
    await renderApp('/login', client)

    await userEvent.type(await screen.findByLabelText('Email address'), 'appwrite01@gmail.com')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('The email or password is incorrect.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
  })

  it('validates the form before calling the provider', async () => {
    healthyApi()
    const client = fakeAuthClient(null)
    await renderApp('/login', client)

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(client.signInCalls).toHaveLength(0)
  })

  it('explains how to configure sign-in when Supabase is not configured', async () => {
    healthyApi()
    await renderApp('/login', null)

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in is not configured')
  })

  it('shows the sign-in page in Urdu with right-to-left direction', async () => {
    healthyApi()
    await renderApp('/login', fakeAuthClient(null))

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Language' }), 'ur')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'سائن اِن کریں' }),
    ).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })
})

describe('sign out and access control', () => {
  it('signs out and returns to the sign-in page', async () => {
    healthyApi()
    await renderApp()

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
  })

  it('shows "access not allowed" when the backend answers 403', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/me': () =>
        jsonResponse({ error: { code: 'FORBIDDEN', message: 'no', request_id: 'r1' } }, 403),
    })
    await renderApp()

    expect(await screen.findByText('Access not allowed')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Dashboard' })).not.toBeInTheDocument()
  })

  it('signs the user out when the backend answers 401', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/me': () =>
        jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'no', request_id: 'r2' } }, 401),
    })
    await renderApp()

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
  })

  it('sends the access token with API requests', async () => {
    const fetchMock = healthyApi()
    await renderApp()

    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const calls = fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][]
    const meCall = calls.find(([input]) => String(input).endsWith('/api/v1/me'))
    const headers = meCall?.[1]?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-access-token')
  })
})

describe('sign-in error messages', () => {
  it.each([
    ['EMAIL_NOT_CONFIRMED', 'This email address has not been confirmed yet.'],
    ['RATE_LIMITED', 'Too many attempts.'],
    ['NETWORK', 'Could not reach the sign-in service.'],
  ] as const)('explains %s', async (code, message) => {
    healthyApi()
    await renderApp(
      '/login',
      fakeAuthClient(null, () => Promise.reject(new SignInError(code))),
    )

    await userEvent.type(await screen.findByLabelText('Email address'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })
})

describe('saved preferences', () => {
  const saved = (language: string, theme: string, customized: boolean) => ({
    ...mePayload,
    data: {
      ...mePayload.data,
      settings: { ui_language: language, theme, is_customized: customized },
    },
  })

  it('adopts the saved language and theme on the first sign-in in this browser', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/me': () => jsonResponse(saved('ur', 'dark', true)),
    })
    await renderApp()

    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'))
    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem(PREFERENCES_APPLIED_KEY)).toBe(mePayload.data.id)
  })

  it('does not override the browser again after the first time', async () => {
    window.localStorage.setItem(PREFERENCES_APPLIED_KEY, mePayload.data.id)
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/me': () => jsonResponse(saved('ur', 'dark', true)),
    })
    await renderApp()

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })

  it('keeps the browser choice when the account never saved preferences', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/me': () => jsonResponse(saved('ur', 'dark', false)),
    })
    await renderApp()

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })

  it('forgets the marker on sign-out so the next sign-in adopts the saved choice', async () => {
    healthyApi()
    await renderApp()
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
    expect(window.localStorage.getItem(PREFERENCES_APPLIED_KEY)).not.toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await screen.findByRole('heading', { level: 1, name: 'Sign in' })
    expect(window.localStorage.getItem(PREFERENCES_APPLIED_KEY)).toBeNull()
  })
})
