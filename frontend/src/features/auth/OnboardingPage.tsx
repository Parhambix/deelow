import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronUp, ImagePlus, LoaderCircle, Sparkles } from 'lucide-react'
import { authRequest, fetchAuthSession } from '../../services/auth'
import './auth.css'
import { interestCatalog, labelForInterest } from './interestCatalog'

type Gender = 'female' | 'male'
type Intent = 'serious_relationship' | 'meet_people' | 'friendship' | 'not_sure'
const intentOptions: { value: Intent; label: string; detail: string }[] = [
  { value: 'serious_relationship', label: 'رابطهٔ جدی', detail: 'به‌دنبال یک رابطهٔ پایدارم.' },
  { value: 'meet_people', label: 'آشنایی و گذراندن وقت', detail: 'دوست دارم آدم‌های تازه‌ای ببینم.' },
  { value: 'friendship', label: 'دوستی', detail: 'برای شروع، یک دوستی خوب.' },
  { value: 'not_sure', label: 'هنوز مطمئن نیستم', detail: 'بگذار ببینم آشنایی به کجا می‌رسد.' },
]
type Onboarding = {
  display_name: string | null; bio: string | null; city: string | null; gender: Gender | null
  match_preferences: Gender[]; relationship_intents: Intent[]; relationship_intent?: Intent | null; interests: string[]; languages: string[]
  onboarding_step: number; onboarding_completed: boolean; profile_submitted: boolean
  profile_status: 'pending' | 'approved' | 'rejected'; profile_review_reason: string | null; has_photo: boolean
}
async function toProfileWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const ratio = 4 / 5
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height
  if (bitmap.width / bitmap.height > ratio) { sw = bitmap.height * ratio; sx = (bitmap.width - sw) / 2 }
  else { sh = bitmap.width / ratio; sy = (bitmap.height - sh) / 2 }
  const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 1200
  const context = canvas.getContext('2d')
  if (!context) throw new Error('پردازش تصویر ممکن نشد.')
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, 960, 1200); bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('تبدیل تصویر انجام نشد.')), 'image/webp', 0.84))
}

export function OnboardingPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editing = searchParams.get('edit') === '1'
  const [checking, setChecking] = useState(true)
  const [data, setData] = useState<Onboarding | null>(null)
  const [step, setStep] = useState(1)
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const [city, setCity] = useState('')
  const [gender, setGender] = useState<Gender | null>(null)
  const [preferences, setPreferences] = useState<Gender[]>([])
  const [intents, setIntents] = useState<Intent[]>([])
  const [interests, setInterests] = useState<string[]>([])
  const [expandedInterestCategories, setExpandedInterestCategories] = useState<string[]>([])
  const [photoUrl, setPhotoUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([fetchAuthSession(), authRequest<Onboarding>('/onboarding')]).then(([session, current]) => {
      if (!session.onboarding_required && !editing) { navigate('/app/events', { replace: true }); return }
      setData(current); setName(current.display_name ?? ''); setBio(current.bio ?? ''); setCity(current.city ?? '')
      setGender(current.gender); setPreferences(current.match_preferences); setIntents(current.relationship_intents?.length ? current.relationship_intents : current.relationship_intent ? [current.relationship_intent] : [])
      setInterests(current.interests)
      setStep(editing ? 4 : current.profile_submitted ? Math.min(8, Math.max(4, current.onboarding_step)) : 1)
    }).catch(() => navigate('/login', { replace: true })).finally(() => setChecking(false))
  }, [navigate, editing])

  async function saveDraft(values: { display_name?: string; bio?: string }) {
    if (!Object.values(values).some((value) => value !== undefined)) return
    await authRequest('/onboarding/draft', { method: 'PATCH', body: JSON.stringify(values) })
  }
  async function saveStep(nextStep: number, patch: Record<string, unknown> = {}, finished = false) {
    await authRequest('/onboarding/preferences', { method: 'PATCH', body: JSON.stringify({ step: nextStep, ...patch, finished }) })
  }
  async function nextBasic() {
    setBusy(true); setError('')
    try { await saveDraft({ display_name: name.trim() }); setStep(2) }
    catch (err) { setError(err instanceof Error ? err.message : 'ذخیره انجام نشد.') }
    finally { setBusy(false) }
  }
  async function nextBio() {
    setBusy(true); setError('')
    try { await saveDraft({ bio: bio.trim() }); setStep(3) }
    catch (err) { setError(err instanceof Error ? err.message : 'ذخیره انجام نشد.') }
    finally { setBusy(false) }
  }
  async function uploadPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true); setError('')
    try {
      const webp = await toProfileWebp(file)
      const body = new FormData(); body.append('file', webp, 'profile-1.webp')
      await authRequest('/profile-photos?slot=1', { method: 'POST', body })
      setData((current) => current ? { ...current, has_photo: true } : current)
      setPhotoUrl(URL.createObjectURL(webp))
    } catch (err) { setError(err instanceof Error ? err.message : 'بارگذاری عکس انجام نشد.') }
    finally { setBusy(false) }
  }
  async function submitBasic() {
    if (!data?.has_photo) { setError('برای ادامه یک عکس واضح اضافه کن.'); return }
    setBusy(true); setError('')
    try {
      await authRequest('/onboarding/basic', { method: 'POST', body: JSON.stringify({ display_name: name.trim(), bio: bio.trim() }) })
      const current = await authRequest<Onboarding>('/onboarding')
      setData(current); setStep(4)
    } catch (err) { setError(err instanceof Error ? err.message : 'ارسال پروفایل انجام نشد.') }
    finally { setBusy(false) }
  }
  async function saveAndContinue(patch: Record<string, unknown> = {}, finish = false) {
    setBusy(true); setError('')
    try {
      await saveStep(step + 1, patch, finish)
      if (finish) navigate(editing ? '/app/me' : '/app/events', { replace: true })
      else setStep((current) => Math.min(8, current + 1))
    } catch (err) { setError(err instanceof Error ? err.message : 'ذخیره پاسخ انجام نشد.') }
    finally { setBusy(false) }
  }
  function toggle<T extends string>(value: T, values: T[], setValues: (next: T[]) => void, max?: number) {
    if (values.includes(value)) setValues(values.filter((item) => item !== value))
    else if (!max || values.length < max) setValues([...values, value])
  }

  if (checking || !data) return <main className="auth-loading"><LoaderCircle className="spin" /></main>
  const percent = Math.round((step / 8) * 100)
  const skip = () => void saveAndContinue({}, step === 8)
  const footer = (canContinue: boolean, onContinue: () => void, showSkip = false) => <div className="onboarding-actions">
    {showSkip && <button type="button" className="auth-skip" onClick={skip} disabled={busy}>بعداً</button>}
    <button type="button" className="auth-submit" onClick={onContinue} disabled={busy || !canContinue}>{busy ? <LoaderCircle className="spin" size={17} /> : <>ادامه <ChevronLeft size={17} /></>}</button>
  </div>

  return <main className="auth-page onboarding-page" dir="rtl"><section className="auth-card onboarding-card">
    <Link className="auth-back" to={editing ? '/app/me' : '/app/events'}><ArrowRight size={17} /> {editing ? 'بازگشت به پروفایل' : 'فعلاً بعداً ادامه می‌دهم'}</Link>
    <div className="auth-symbol"><Sparkles size={23} /></div>
    <span className="auth-kicker">DEELOW / YOUR PROFILE</span>
    <div className="onboarding-progress"><div><span>تکمیل پروفایل</span><strong>{percent}٪</strong></div><div className="onboarding-progress-track"><span style={{ width: `${percent}%` }} /></div></div>
    {step === 1 && <><h1>دوست داری چه صدات کنیم؟</h1><p>اسمی که در پروفایلت نمایش داده می‌شود.</p><div className="auth-form"><label>نام نمایشی<input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim().length >= 2) void saveDraft({ display_name: name.trim() }) }} minLength={2} maxLength={80} /></label>{error && <div className="auth-error">{error}</div>}{footer(name.trim().length >= 2, nextBasic)}</div></>}
    {step === 2 && <><h1>کمی از خودت بگو</h1><p>چند جمله که کمک کند دیگران با حال‌وهوایت آشنا شوند.</p><div className="auth-form"><label>بیوگرافی<textarea autoFocus value={bio} onChange={(e) => setBio(e.target.value)} onBlur={() => { if (bio.trim().length >= 20) void saveDraft({ bio: bio.trim() }) }} rows={5} minLength={20} maxLength={500} placeholder="مثلاً: عاشق موسیقی زنده، سفر و گفت‌وگوهای طولانی‌ام…" /><small>{bio.length}/۵۰۰ — حداقل ۲۰ نویسه</small></label>{error && <div className="auth-error">{error}</div>}{footer(bio.trim().length >= 20, nextBio)}</div></>}
    {step === 3 && <><h1>یک عکس واضح اضافه کن</h1><p>عکس و معرفی اولیه‌ات برای بررسی ارسال می‌شوند؛ لازم نیست منتظر تأیید بمانی و می‌توانی ادامه بدهی.</p><div className="onboarding-photo-upload">{photoUrl ? <img src={photoUrl} alt="پیش‌نمایش عکس پروفایل" /> : <div className="onboarding-photo-placeholder"><ImagePlus size={27} /><span>{data.has_photo ? 'عکس پروفایل ذخیره شده' : 'حداقل یک عکس لازم است'}</span></div>}<label className="button button-secondary"><ImagePlus size={16} />{data.has_photo ? 'تغییر عکس' : 'انتخاب عکس'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void uploadPhoto(e)} /></label></div>{error && <div className="auth-error">{error}</div>}{footer(data.has_photo, submitBasic)}</>}
    {step === 4 && <><h1>در کدام شهری؟</h1><p>برای نشان دادن رویدادهای نزدیک به تو.</p><div className="auth-form"><label>شهر<input autoFocus value={city} onChange={(e) => setCity(e.target.value)} placeholder="مثلاً تهران" maxLength={80} /></label>{error && <div className="auth-error">{error}</div>}{footer(city.trim().length >= 2, () => { void saveAndContinue({ city: city.trim() }) }, true)}</div></>}
    {step === 5 && <><h1>جنسیتت چیست؟</h1><p>برای هماهنگی معرفی‌ها و ظرفیت رویدادها استفاده می‌شود.</p><div className="onboarding-choice-grid">{([{ value: 'female', label: 'دختر', icon: '♀' }, { value: 'male', label: 'پسر', icon: '♂' }] as const).map((item) => <button key={item.value} className={`onboarding-choice${gender === item.value ? ' selected' : ''}`} onClick={() => setGender(item.value)}><span>{item.icon}</span>{item.label}{gender === item.value && <Check size={16} />}</button>)}</div>{error && <div className="auth-error">{error}</div>}{footer(Boolean(gender), () => { void saveAndContinue({ gender }) }, true)}</>}
    {step === 6 && <><h1>دوست داری با چه کسانی آشنا شوی؟</h1><p>می‌توانی یک یا هر دو گزینه را انتخاب کنی.</p><div className="onboarding-choice-grid">{([{ value: 'female', label: 'دختر' }, { value: 'male', label: 'پسر' }] as const).map((item) => <button key={item.value} className={`onboarding-choice${preferences.includes(item.value) ? ' selected' : ''}`} onClick={() => toggle(item.value, preferences, setPreferences)}><span>{preferences.includes(item.value) ? <Check size={16} /> : '○'}</span>{item.label}</button>)}</div>{error && <div className="auth-error">{error}</div>}{footer(preferences.length > 0, () => { void saveAndContinue({ match_preferences: preferences }) }, true)}</>}
    {step === 7 && <><h1>از آشنایی چه می‌خواهی؟</h1><p>پاسخت به بهتر شدن معرفی‌ها کمک می‌کند.</p><p className="onboarding-selection-limit">{intents.length}/2</p><div className="onboarding-intent-list">{intentOptions.map((item) => <button type="button" key={item.value} aria-pressed={intents.includes(item.value)} className={`onboarding-intent${intents.includes(item.value) ? ' selected' : ''}`} onClick={() => toggle(item.value, intents, setIntents, 2)}><span><strong>{item.label}</strong><small>{item.detail}</small></span>{intents.includes(item.value) && <Check size={17} />}</button>)}</div>{error && <div className="auth-error">{error}</div>}{footer(intents.length > 0, () => { void saveAndContinue({ relationship_intents: intents }) }, true)}</>}
    {step === 8 && <><h1>چه چیزهایی دوست داری؟</h1><p>تا ۵ علاقه انتخاب کن. انتخاب‌ها هر زمان از پروفایل قابل تغییرند.</p><div className="interest-picker-meta"><strong>{interests.length}/5</strong><span>{interests.length === 5 ? 'حداکثر انتخاب شد' : 'حداکثر ۵ مورد'}</span></div>{interests.length > 0 && <div className="interest-selected-list" aria-label="انتخاب‌های شما">{interests.map((id) => <span key={id}>{labelForInterest(id)}</span>)}</div>}<div className="interest-categories">{interestCatalog.map((category) => { const expanded = expandedInterestCategories.includes(category.id); const visibleInterests = expanded ? category.interests : category.interests.slice(0, 6); return <section className={`interest-category${expanded ? ' expanded' : ''}`} key={category.id}><div className="interest-category-heading"><h2>{category.title}</h2><span>{category.interests.length}</span></div><div className={`interest-options-frame${expanded ? ' expanded' : ''}`}><div className="interest-options">{visibleInterests.map((item) => { const selected = interests.includes(item.id); return <button type="button" key={item.id} aria-pressed={selected} disabled={!selected && interests.length >= 5} className={`interest-chip${selected ? ' selected' : ''}`} onClick={() => toggle(item.id, interests, setInterests, 5)}>{selected && <Check size={13} />}{item.label}</button> })}</div></div>{category.interests.length > 6 && <button type="button" className="interest-expand" aria-expanded={expanded} onClick={() => setExpandedInterestCategories((current) => expanded ? current.filter((id) => id !== category.id) : [...current, category.id])}>{expanded ? <>نمایش کمتر <ChevronUp size={15} /></> : <>مشاهده {category.interests.length - 6} علاقه دیگر <ChevronDown size={15} /></>}</button>}</section> })}</div>{error && <div className="auth-error">{error}</div>}{footer(interests.length > 0, () => { void saveAndContinue({ interests }, true) }, true)}</>}
    {data.profile_submitted && <div className={`onboarding-review-note ${data.profile_status}`}><span>{data.profile_status === 'approved' ? 'پروفایلت تأیید شده است.' : data.profile_status === 'rejected' ? `نیاز به اصلاح: ${data.profile_review_reason ?? 'عکس یا معرفی‌ات را بررسی کن.'}` : 'پروفایل اولیه‌ات برای بررسی ادمین ارسال شده است.'}</span></div>}
  </section></main>
}
