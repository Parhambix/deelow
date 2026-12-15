import { useMemo, useRef, useState } from 'react'
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, LoaderCircle, LockKeyhole, Phone, TicketCheck } from 'lucide-react'
import { loginAccount, registerAccount } from '../../services/auth'
import './auth.css'

const faDigits = (value: string) => value.replace(/[\u06f0-\u06f9]/g, (digit) => String('\u06f0\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7\u06f8\u06f9'.indexOf(digit))).replace(/[\u0660-\u0669]/g, (digit) => String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(digit)))
const currentJalaliYear = Number(new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric' }).format(new Date()))
const phoneError = 'شماره تلفن معتبر نیست. نمونه‌های قابل قبول: 09123456789، +989123456789 یا 00989123456789.'

function jalaliDateToIso(year: number, month: number, day: number): string | null {
  if (year < 1300 || year > currentJalaliYear || month < 1 || month > 12 || day < 1 || day > 31) return null
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' })
  const start = Date.UTC(year + 621, 2, 18)
  for (let offset = 0; offset < 370; offset++) {
    const date = new Date(start + offset * 86_400_000)
    const parts = formatter.formatToParts(date)
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
    if (get('year') === year && get('month') === month && get('day') === day) return date.toISOString().slice(0, 10)
  }
  return null
}

function normalizedPhone(value: string): string | null {
  const cleaned = faDigits(value).trim().replace(/[\s()-]/g, '')
  const national = cleaned.match(/^09\d{9}$/)
  const intl = cleaned.match(/^(?:\+98|0098|98)(9\d{9})$/)
  if (national) return cleaned
  if (intl) return `0${intl[1]}`
  return null
}

function isAdult(isoDate: string | null): boolean {
  if (!isoDate) return false
  const birth = new Date(`${isoDate}T00:00:00`)
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const beforeBirthday = today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())
  if (beforeBirthday) age -= 1
  return age >= 18
}

type FieldName = 'invite' | 'phone' | 'password' | 'birth'

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const registering = mode === 'register'
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [inviteChars, setInviteChars] = useState<string[]>(() => { const code = (searchParams.get('code') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); return Array.from({ length: 5 }, (_, index) => code[index] ?? '') })
  const inviteRefs = useRef<Array<HTMLInputElement | null>>([])
  const [jalali, setJalali] = useState({ year: '', month: '', day: '' })
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inviteCode = inviteChars.join('')
  const dateOfBirth = useMemo(() => {
    if (!jalali.year || !jalali.month || !jalali.day) return null
    return jalaliDateToIso(Number(jalali.year), Number(jalali.month), Number(jalali.day))
  }, [jalali])

  const allRegistrationFieldsFilled = Boolean(inviteCode.length === 5 && phone.trim() && password && jalali.year && jalali.month && jalali.day)
  const errors: Partial<Record<FieldName, string>> = {}
  if (registering && touched.invite && inviteCode.length !== 5) errors.invite = 'کد دعوت باید ۵ حرف داشته باشد.'
  if (touched.phone && phone && !normalizedPhone(phone)) errors.phone = phoneError
  else if (touched.phone && !phone.trim()) errors.phone = 'شماره تلفن را وارد کنید.'
  if (registering && touched.password && password && password.length < 8) errors.password = 'رمز عبور باید حداقل ۸ کاراکتر باشد.'
  else if (registering && touched.password && !password) errors.password = 'رمز عبور را وارد کنید.'
  if (registering && touched.birth && (!jalali.year || !jalali.month || !jalali.day || !dateOfBirth)) errors.birth = 'تاریخ تولد را کامل و درست وارد کنید.'
  else if (registering && allRegistrationFieldsFilled && dateOfBirth && !isAdult(dateOfBirth)) errors.birth = 'ثبت‌نام فقط برای افراد ۱۸ ساله و بالاتر امکان‌پذیر است.'
  else if (registering && allRegistrationFieldsFilled && !dateOfBirth) errors.birth = 'تاریخ تولد را کامل و درست وارد کنید.'

  const registrationValid = registering
    && inviteCode.length === 5
    && Boolean(normalizedPhone(phone))
    && password.length >= 8
    && Boolean(dateOfBirth)
    && isAdult(dateOfBirth)

  function markTouched(field: FieldName) {
    setTouched((current) => ({ ...current, [field]: true }))
  }
  function setInviteAt(index: number, raw: string) {
    const chars = raw.toUpperCase().replace(/[^A-Z]/g, '').slice(-1)
    const next = [...inviteChars]
    next[index] = chars
    setInviteChars(next)
    setError('')
  }
  function pasteInvite(event: ClipboardEvent<HTMLInputElement>) {
    const value = event.clipboardData.getData('text').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)
    if (!value) return
    event.preventDefault()
    setInviteChars(Array.from({ length: 5 }, (_, i) => value[i] ?? ''))
    inviteRefs.current[Math.min(value.length, 4)]?.focus()
  }
  function inviteKey(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key === 'Backspace' && !inviteChars[index] && index > 0) inviteRefs.current[index - 1]?.focus()
    if (event.key === 'ArrowLeft' && index < 4) inviteRefs.current[index + 1]?.focus()
    if (event.key === 'ArrowRight' && index > 0) inviteRefs.current[index - 1]?.focus()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (registering && !registrationValid) {
      setTouched({ invite: true, phone: true, password: true, birth: true })
      return
    }
    setBusy(true)
    try {
      const session = registering
        ? await registerAccount({ invite_code: inviteCode, phone: normalizedPhone(phone)!, password, date_of_birth: dateOfBirth! })
        : await loginAccount({ phone: normalizedPhone(phone) ?? faDigits(phone), password })
      navigate(session.onboarding_required ? '/onboarding' : '/app/events', { replace: true })
    } catch (err) { setError(err instanceof Error ? err.message : 'درخواست انجام نشد؛ دوباره تلاش کنید.') }
    finally { setBusy(false) }
  }

  const fieldClass = (field: FieldName) => errors[field] ? 'auth-field has-error' : 'auth-field'

  return <main className="auth-page" dir="rtl"><section className="auth-card">
    <Link className="auth-back" to="/app/events"><ArrowRight size={17} /> بازگشت به رویدادها</Link>
    <div className="auth-symbol"><LockKeyhole size={23} /></div>
    <span className="auth-kicker">DEELOW / MEMBERS</span>
    <h1>{registering ? 'به دیلو بپیوند' : 'ورود'}</h1>
    <p>{registering ? 'با دعوت‌نامه ثبت‌نام کن و برای دیدارهای واقعی آماده شو.' : 'به حساب خودت وارد شو.'}</p>
    <form className="auth-form" onSubmit={submit} noValidate>
      {registering && <div className={fieldClass('invite')} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) markTouched('invite') }}>
        <label><span><TicketCheck size={15} /> کد دعوت</span><div className="invite-code-inputs" dir="ltr">{inviteChars.map((value, index) => <input key={index} ref={(el) => { inviteRefs.current[index] = el }} aria-label={`حرف ${index + 1} کد دعوت`} aria-invalid={Boolean(errors.invite)} aria-describedby={errors.invite ? 'invite-error' : undefined} value={value} onChange={(e) => setInviteAt(index, e.target.value)} onKeyDown={(e) => inviteKey(e, index)} onPaste={pasteInvite} autoComplete="off" maxLength={1} pattern="[A-Za-z]" inputMode="text" />)}</div></label>
        {errors.invite && <small id="invite-error" className="field-error" role="alert">{errors.invite}</small>}
      </div>}
      <div className={fieldClass('phone')}>
        <label htmlFor="auth-phone"><span><Phone size={15} /> شماره تلفن همراه</span><input id="auth-phone" type="tel" dir="ltr" placeholder="09123456789" value={phone} onChange={(e) => { setPhone(e.target.value); setError('') }} onFocus={() => setTouched((current) => ({ ...current, phone: false }))} onBlur={() => markTouched('phone')} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'phone-error' : undefined} autoComplete="tel" maxLength={24} /></label>
        {errors.phone && <small id="phone-error" className="field-error" role="alert">{errors.phone}</small>}
      </div>
      <div className={fieldClass('password')}>
        <label htmlFor="auth-password"><span><LockKeyhole size={15} /> رمز عبور</span><input id="auth-password" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} onFocus={() => setTouched((current) => ({ ...current, password: false }))} onBlur={() => markTouched('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'password-error' : undefined} autoComplete={registering ? 'new-password' : 'current-password'} maxLength={128} /></label>
        {registering && <small>حداقل ۸ کاراکتر</small>}
        {errors.password && <small id="password-error" className="field-error" role="alert">{errors.password}</small>}
      </div>
      {registering && <div className={fieldClass('birth')} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) markTouched('birth') }}>
        <label><span>تاریخ تولد شمسی</span><div className="jalali-birth-inputs" dir="ltr">
          <input aria-label="روز تولد" placeholder="روز" inputMode="numeric" value={jalali.day} onChange={(e) => setJalali({ ...jalali, day: faDigits(e.target.value).replace(/\D/g, '').slice(0, 2) })} />
          <input aria-label="ماه تولد" placeholder="ماه" inputMode="numeric" value={jalali.month} onChange={(e) => setJalali({ ...jalali, month: faDigits(e.target.value).replace(/\D/g, '').slice(0, 2) })} />
          <input aria-label="سال تولد" placeholder="سال" inputMode="numeric" value={jalali.year} onChange={(e) => setJalali({ ...jalali, year: faDigits(e.target.value).replace(/\D/g, '').slice(0, 4) })} />
        </div></label>
        <small>تاریخ تولد باید شمسی باشد.</small>
        {errors.birth && <small className="field-error" role="alert">{errors.birth}</small>}
      </div>}
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="auth-submit" disabled={busy || (registering ? !registrationValid : !normalizedPhone(phone) || !password)}>{busy ? <LoaderCircle className="spin" size={17} /> : registering ? 'ثبت‌نام' : 'ورود'}</button>
    </form>
    <div className="auth-switch">{registering ? <>قبلاً عضو شدی؟ <Link to="/login">ورود</Link></> : <>دعوت‌نامه داری؟ <Link to="/register">ثبت‌نام</Link></>}</div>
  </section></main>
}
