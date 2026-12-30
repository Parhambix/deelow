import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PasswordResetControl } from '../features/admin/PasswordResetControl'
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage'

const token = 'a'.repeat(43)
const resetPath = `/reset-password#token=${token}`

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function LoginView() {
  const location = useLocation()
  return <div>{location.pathname} {location.hash} {location.state?.passwordResetComplete ? 'رمز تغییر کرد' : ''}</div>
}

function showReset(path = resetPath) {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/login" element={<LoginView />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>)
}

describe('password reset', () => {
  it('lets an admin create and copy a full private link', async () => {
    const issue = vi.fn().mockResolvedValue({ reset_path: resetPath, expires_at: '2026-12-30T12:00:00Z' })
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      render(<PasswordResetControl issue={issue} />)
      fireEvent.click(screen.getByRole('button', { name: 'فراموشی رمز عبور' }))
      const input = await screen.findByLabelText('لینک تغییر رمز')
      const expected = window.location.origin + resetPath
      expect(input).toHaveValue(expected)
      fireEvent.click(screen.getByRole('button', { name: 'کپی لینک' }))
      await screen.findByRole('button', { name: 'لینک کپی شد' })
      expect(writeText).toHaveBeenCalledWith(expected)
      expect(issue).toHaveBeenCalledTimes(1)
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('rejects mismatched passwords, posts the secret in the body and replaces the reset route', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ reset: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    showReset()
    fireEvent.change(screen.getByLabelText('رمز جدید', { exact: true }), { target: { value: 'new-password' } })
    fireEvent.change(screen.getByLabelText('تکرار رمز جدید'), { target: { value: 'different' } })
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره رمز جدید' }))
    expect(screen.getByRole('alert')).toHaveTextContent('تکرار رمز')
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('تکرار رمز جدید'), { target: { value: 'new-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره رمز جدید' }))
    await screen.findByText('/login رمز تغییر کرد')
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]!
    expect(url).toBe('/api/v1/auth/reset-password')
    expect(JSON.parse(options.body)).toEqual({ token, password: 'new-password' })
  })

  it('shows an invalid-link message without offering a password form', () => {
    showReset('/reset-password#token=invalid')
    expect(screen.getByRole('alert')).toHaveTextContent('لینک تغییر رمز معتبر نیست')
    expect(screen.queryByRole('button', { name: 'ذخیره رمز جدید' })).not.toBeInTheDocument()
  })

  it('shows an expired or consumed link error instead of permitting more attempts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ detail: { code: 'invalid_password_reset' } }), { status: 400 },
    )))
    showReset()
    fireEvent.change(screen.getByLabelText('رمز جدید', { exact: true }), { target: { value: 'new-password' } })
    fireEvent.change(screen.getByLabelText('تکرار رمز جدید'), { target: { value: 'new-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره رمز جدید' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('منقضی شده'))
    expect(screen.queryByRole('button', { name: 'ذخیره رمز جدید' })).not.toBeInTheDocument()
  })
})
