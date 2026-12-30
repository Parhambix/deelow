import { useRef, useState } from 'react'
import { Check, Copy, KeyRound, LoaderCircle } from 'lucide-react'

export type ResetLink = { reset_path: string; expires_at: string }

export function PasswordResetControl({ issue, disabled = false }: {
  issue: () => Promise<ResetLink>
  disabled?: boolean
}) {
  const [link, setLink] = useState('')
  const [expiry, setExpiry] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  async function generate() {
    setBusy(true)
    setLink('')
    setExpiry('')
    setCopied(false)
    setError('')
    try {
      const result = await issue()
      if (!/^\/reset-password#token=[A-Za-z0-9_-]{43}$/.test(result.reset_path) || Number.isNaN(Date.parse(result.expires_at))) {
        throw new Error('لینک دریافت‌شده معتبر نیست.')
      }
      setLink(window.location.origin + result.reset_path)
      setExpiry(result.expires_at)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ساخت لینک انجام نشد.')
    } finally { setBusy(false) }
  }

  async function copyLink() {
    setError('')
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      inputRef.current?.focus()
      inputRef.current?.select()
      setError('لینک را از کادر بالا کپی کن.')
    }
  }

  return <section className="admin-user-modal-detail admin-password-reset">
    <div><strong>بازیابی رمز عبور</strong>
      <button type="button" className="admin-secondary" disabled={disabled || busy}
        onClick={() => void generate()}>
        {busy ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />}
        {link ? 'ساخت لینک جدید' : 'فراموشی رمز عبور'}
      </button>
    </div>
    {!link && <p>برای کاربر یک لینک خصوصی تغییر رمز بساز؛ اعتبار لینک یک ساعت است.</p>}
    {link && <>
      <label className="admin-reset-link-label">لینک تغییر رمز
        <input ref={inputRef} readOnly dir="ltr" value={link} onFocus={(e) => e.target.select()} />
      </label>
      <button type="button" className="admin-primary" onClick={() => void copyLink()}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied ? 'لینک کپی شد' : 'کپی لینک'}
      </button>
      <p>فقط برای همین کاربر بفرست. اعتبار تا {new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' }).format(new Date(expiry))}؛ یک‌بارمصرف است.</p>
    </>}
    {error && <div className="admin-error" role="alert">{error}</div>}
  </section>
}
