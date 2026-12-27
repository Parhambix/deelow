import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { AuthPage } from '../features/auth/AuthPage'

afterEach(cleanup)

describe('registration input', () => {
  it('accepts a pasted invitation and focuses the phone field', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AuthPage mode="register" /></MemoryRouter></QueryClientProvider>)
    const invite = document.getElementById('invite-code')!
    fireEvent.paste(invite, { clipboardData: { getData: () => 'abcde' } })
    expect(invite).toHaveValue('ABCDE')
    expect(document.getElementById('auth-phone')).toHaveFocus()
  })

  it('moves through the date fields and keeps submission disabled until valid', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AuthPage mode="register" /></MemoryRouter></QueryClientProvider>)
    const day = screen.getByLabelText('روز تولد')
    const month = screen.getByLabelText('ماه تولد')
    const year = screen.getByLabelText('سال تولد')
    fireEvent.change(day, { target: { value: '۱۲' } })
    expect(month).toHaveFocus()
    fireEvent.change(month, { target: { value: '۰۳' } })
    expect(year).toHaveFocus()
    expect(year).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByRole('button', { name: 'ثبت‌نام' })).toBeDisabled()
  })
})
