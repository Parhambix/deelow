import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, LoaderCircle, LockKeyhole, Phone, TicketCheck } from 'lucide-react'
import { loginAccount, registerAccount } from '../../services/auth'
import './auth.css'
import './auth-inputs.css'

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
  const location = useLocation()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const registering = mode === 'register'
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState(() => (searchParams.get('code') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5))
  const [jalali, setJalali] = useState({ day: '', month: '', year: '' })
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const phoneRef = useRef<HTMLInputElement>(null)
  const monthRef = useRef<HTMLInputElement>(null)
  const yearRef = useRef<HTMLInputElement>(null)
  const dateOfBirth = useMemo(() => {
    if (!jalali.year || !jalali.month || !jalali.day) return null
    return jalaliDateToIso(Number(jalali.year), Number(jalali.month), Number(jalali.day))
  }, [jalali])
  const errors: Partial<Record<FieldName, string>> = {}
  if (registering && touched.invite && inviteCode.length !== 5) errors.invite = 'کد دعوت باید ۵ حرف انگلیسی باشد.'
  if (touched.phone && !normalizedPhone(phone)) errors.phone = phoneError
  if (registering && touched.password && password.length < 8) errors.password = 'رمز باید حداقل ۸ کاراکتر باشد.'
  if (registering && touched.birth && !dateOfBirth) errors.birth = 'تاریخ تولد معتبر وارد کن.'
  if (registering && inviteCode.length === 5 && normalizedPhone(phone) && password.length >= 8 && dateOfBirth && !isAdult(dateOfBirth)) errors.birth = 'برای ثبت‌نام باید حداقل ۱۸ سال داشته باشی.'
  const registrationValid = inviteCode.length === 5 && Boolean(normalizedPhone(phone)) && password.length >= 8 && isAdult(dateOfBirth)
  const mark = (field: FieldName) => setTouched((current) => ({ ...current, [field]: true }))
  const fieldClass = (field: FieldName) => errors[field] ? 'auth-field has-error' : 'auth-field'

  function updateInvite(raw: string) {
    const value = raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)
    setInviteCode(value); setError('')
    if (value.length === 5) phoneRef.current?.focus()
  }
  function updateDate(field: 'day' | 'month' | 'year', raw: string) {
    const value = faDigits(raw).replace(/\D/g, '').slice(0, field === 'year' ? 4 : 2)
    setJalali((current) => ({ ...current, [field]: value }))
    if (field === 'day' && value.length === 2) monthRef.current?.focus()
    if (field === 'month' && value.length === 2) yearRef.current?.focus()
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('')
    if (registering && !registrationValid) {
      setTouched({ invite: true, phone: true, password: true, birth: true }); return
    }
    setBusy(true)
    try {
      const session = registering
        ? await registerAccount({ invite_code: inviteCode, phone: normalizedPhone(phone)!, password, date_of_birth: dateOfBirth! })
        : await loginAccount({ phone: normalizedPhone(phone) ?? faDigits(phone), password })
      // Do not reuse the previous account's authenticated data after login.
      await queryClient.cancelQueries({ queryKey: ['auth-session'] })
      for (const key of ['social-likes', 'social-matches', 'social-discover', 'social-messages', 'event-participants']) {
        queryClient.removeQueries({ queryKey: [key] })
      }
      queryClient.setQueryData(['auth-session'], session)
      navigate(session.onboarding_required ? '/onboarding' : '/app/events', { replace: true })
    } catch (err) { setError(err instanceof Error ? err.message : 'درخواست انجام نشد.') }
    finally { setBusy(false) }
  }
  return <main className="auth-page" dir="rtl"><section className="auth-card">
    <Link className="auth-back" to="/app/events"><ArrowRight size={17} /> بازگشت به رویدادها</Link>
    <div className="auth-symbol"><LockKeyhole size={23} /></div>
    <span className="auth-kicker">DEELOW / MEMBERS</span>
    <h1>{registering ? 'ساخت حساب کاربری' : 'ورود'}</h1>
    <p>{registering ? 'با کد دعوتت حساب کاربری بساز.' : 'به حساب خودت وارد شو.'}</p>
    {!registering && (location.state as { passwordResetComplete?: boolean } | null)?.passwordResetComplete &&
      <div className="onboarding-review-note approved" role="status">رمز عبور تغییر کرد. با رمز جدید وارد شو.</div>}
    <form className="auth-form" onSubmit={submit} noValidate>
      {registering && <div className={fieldClass('invite')}>
        <label htmlFor="invite-code"><span><TicketCheck size={15} /> کد دعوت</span></label>
        <div className="invite-single-field" dir="ltr">
          <div className="invite-code-boxes" aria-hidden="true">{Array.from({ length: 5 }, (_, i) =>
            <span key={i} className={i === inviteCode.length ? 'current' : ''}>{inviteCode[i] || ''}</span>)}</div>
          <input id="invite-code" value={inviteCode} onChange={(e) => updateInvite(e.target.value)}
            onPaste={(e) => { e.preventDefault(); updateInvite(e.clipboardData.getData('text')) }}
            onBlur={() => mark('invite')} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            aria-invalid={Boolean(errors.invite)} aria-describedby={errors.invite ? 'invite-error' : undefined} />
        </div>
        {errors.invite && <small id="invite-error" className="field-error" role="alert">{errors.invite}</small>}
      </div>}
      <div className={fieldClass('phone')}>
        <label htmlFor="auth-phone"><span><Phone size={15} /> شماره تلفن همراه</span>
          <input ref={phoneRef} id="auth-phone" type="tel" inputMode="numeric" dir="ltr" placeholder="09123456789" value={phone}
            onChange={(e) => { setPhone(e.target.value); setError('') }} onBlur={() => mark('phone')}
            aria-invalid={Boolean(errors.phone)} autoComplete="tel" maxLength={24} /></label>
        {errors.phone && <small className="field-error" role="alert">{errors.phone}</small>}
      </div>
      <div className={fieldClass('password')}>
        <label htmlFor="auth-password"><span><LockKeyhole size={15} /> رمز عبور</span>
          <input id="auth-password" type="password" value={password}
            onChange={(e) => { setPassword(e.target.value); setError('') }} onBlur={() => mark('password')}
            autoComplete={registering ? 'new-password' : 'current-password'} maxLength={128} /></label>
        {registering && <small>حداقل ۸ کاراکتر</small>}
        {errors.password && <small className="field-error" role="alert">{errors.password}</small>}
      </div>
      {registering && <fieldset className={fieldClass('birth')} onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark('birth')
      }}>
        <legend>تاریخ تولد</legend>
        <div className="jalali-birth-inputs" dir="rtl">
          <input aria-label="روز تولد" placeholder="روز ۰۱" inputMode="numeric" value={jalali.day} onChange={(e) => updateDate('day', e.target.value)} />
          <input ref={monthRef} aria-label="ماه تولد" placeholder="ماه ۰۱" inputMode="numeric" value={jalali.month} onChange={(e) => updateDate('month', e.target.value)} />
          <input ref={yearRef} aria-label="سال تولد" placeholder="سال ۱۳۸۰" inputMode="numeric" value={jalali.year} onChange={(e) => updateDate('year', e.target.value)} />
        </div>
        {errors.birth && <small className="field-error" role="alert">{errors.birth}</small>}
      </fieldset>}
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="auth-submit" disabled={busy || (registering ? !registrationValid : !normalizedPhone(phone) || !password)}>
        {busy ? <LoaderCircle className="spin" size={17} /> : registering ? 'ثبت‌نام' : 'ورود'}
      </button>
    </form>
    <div className="auth-switch">{registering ? <>حساب داری؟ <Link to="/login">ورود</Link></> : <>حساب نداری؟ <Link to="/register">ثبت‌نام</Link></>}</div>
  </section></main>
}
