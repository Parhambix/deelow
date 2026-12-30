import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { LoaderCircle, LockKeyhole } from 'lucide-react'
import { ApiError, resetPassword } from '../../services/auth'
import './auth.css'

export function ResetPasswordPage() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? ''
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !validToken || invalid) return
    if (password.length < 8 || password.length > 128) {
      setError('رمز جدید باید بین ۸ تا ۱۲۸ کاراکتر باشد.')
      return
    }
    if (password !== confirm) {
      setError('تکرار رمز با رمز جدید یکسان نیست.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await resetPassword(token, password)
      if (!result?.reset) throw new Error('تغییر رمز تأیید نشد. دوباره تلاش کن.')
      await queryClient.cancelQueries()
      queryClient.clear()
      navigate('/login', { replace: true, state: { passwordResetComplete: true } })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_password_reset') setInvalid(true)
      setError(err instanceof Error ? err.message : 'تغییر رمز انجام نشد. دوباره تلاش کن.')
    } finally { setBusy(false) }
  }

  return <main className="auth-page" dir="rtl">
    <section className="auth-card">
      <div className="auth-symbol"><LockKeyhole size={23} /></div>
      <h1>تغییر رمز عبور</h1>
      {validToken && !invalid ? <>
        <p>یک رمز جدید برای حساب دیلو انتخاب کن.</p>
        <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
          <label>رمز جدید
            <input type="password" aria-label="رمز جدید" aria-describedby="new-password-hint" autoComplete="new-password" value={password}
              onChange={(event) => setPassword(event.target.value)} maxLength={128} required />
            <small id="new-password-hint">حداقل ۸ کاراکتر</small>
          </label>
          <label>تکرار رمز جدید
            <input type="password" autoComplete="new-password" value={confirm}
              onChange={(event) => setConfirm(event.target.value)} maxLength={128} required />
          </label>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button type="submit" className="auth-submit" disabled={busy || !password || !confirm}>
            {busy ? <LoaderCircle className="spin" size={17} /> : 'ذخیره رمز جدید'}
          </button>
        </form>
      </> : <div className="auth-error" role="alert">
        {error || 'لینک تغییر رمز معتبر نیست. از ادمین لینک جدید بگیر.'}
      </div>}
      <div className="auth-switch"><Link to="/login" replace>بازگشت به ورود</Link></div>
    </section>
  </main>
}
