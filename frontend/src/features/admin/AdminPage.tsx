import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { readJson } from '../../services/network'
import { ApiError } from '../../services/auth'
import { eventCoverUrl } from '../../services/events'
import { BrandMark } from '../../components/BrandMark'
import { ArrowRight, CalendarDays, Check, Copy, DoorOpen, Heart, HeartHandshake, ImagePlus, LoaderCircle, Plus, Save, Search, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import './admin.css'
import './admin-media.css'
import './admin-users.css'
import { UsersManagement } from './UsersManagement'
import { EventParticipants } from './EventParticipants'
import { InteractionLogs } from './InteractionLogs'

type EventStatus = 'draft' | 'published' | 'registration_closed' | 'ongoing' | 'completed' | 'cancelled'
type AdminEvent = {
  id: number; slug: string; title: string; stage: string; description: string; status: EventStatus
  starts_at: string | null; ends_at: string | null; registration_deadline: string | null
  price_toman: number | null; payment_required: boolean; capacity: number | null; cover_media_key: string
  female_capacity: number | null; male_capacity: number | null; bank_name: string | null; card_number: string | null; card_holder: string | null
  female_registered: number; male_registered: number
  location_visibility: string; created_at: string; published_at: string | null
}
type EventForm = {
  slug: string; title: string; stage: string; description: string; status: EventStatus
  starts_at: string; ends_at: string; registration_deadline: string
  price_toman: string; payment_required: boolean; capacity: string; female_capacity: string; male_capacity: string; bank_name: string; card_number: string; card_holder: string; cover_media_key: string; location_visibility: string
}

const API = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')
const emptyForm: EventForm = { slug: '', title: '', stage: '', description: '', status: 'draft', starts_at: '', ends_at: '', registration_deadline: '', price_toman: '', payment_required: true, capacity: '', female_capacity: '', male_capacity: '', bank_name: '', card_number: '', card_holder: '', cover_media_key: '', location_visibility: 'attendees' }
const statuses: { value: EventStatus; label: string }[] = [
  { value: 'draft', label: 'پیش‌نویس' }, { value: 'published', label: 'منتشرشده' },
  { value: 'registration_closed', label: 'ثبت‌نام بسته' }, { value: 'ongoing', label: 'در حال برگزاری' },
  { value: 'completed', label: 'پایان‌یافته' }, { value: 'cancelled', label: 'لغوشده' },
]

function csrfToken() {
  return document.cookie.split('; ').find((part) => part.startsWith('deelow_admin_csrf='))?.split('=').slice(1).join('=') ?? ''
}
function localDate(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
function apiDate(value: string) { return value ? new Date(value).toISOString() : null }
async function toEventWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const targetRatio = 16 / 9
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height
  if (bitmap.width / bitmap.height > targetRatio) {
    sw = bitmap.height * targetRatio
    sx = (bitmap.width - sw) / 2
  } else {
    sh = bitmap.width / targetRatio
    sy = (bitmap.height - sh) / 2
  }
  const canvas = document.createElement('canvas')
  canvas.width = 1600; canvas.height = 900
  const context = canvas.getContext('2d')
  if (!context) throw new Error('مرورگر امکان آماده‌سازی تصویر را نداد.')
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, 1600, 900)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('ساخت WebP ناموفق بود.')), 'image/webp', 0.84))
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken())
  const url = `${API}/api/v1/admin${path}`
  const options: RequestInit = { ...init, headers, credentials: 'include' }
  const { response, data: body } = !init.method || init.method === 'GET'
    ? await readJson(url, options)
    : await fetch(url, options).then(async response => ({ response, data: await response.json().catch(() => null) }))
  if (!response.ok) {
    const code = body?.detail?.code
    throw new ApiError(code === 'admin_password_not_configured' ? 'رمز ادمین در تنظیمات سرور ثبت نشده است.' : code === 'invalid_credentials' ? 'رمز عبور درست نیست.' : code === 'csrf_validation_failed' ? 'نشست منقضی شده؛ دوباره وارد شو.' : code === 'event_slug_conflict' ? 'این شناسهٔ انگلیسی قبلاً استفاده شده است.' : code === 'admin_auth_required' ? 'برای ادامه دوباره وارد شو.' : body?.detail?.message ?? 'درخواست انجام نشد.', response.status, code)
  }
  if (response.status === 204) return undefined as T
  if (body === null) throw new Error('پاسخ سرور معتبر نیست؛ دوباره تلاش کن.')
  return body as T
}

export function AdminPage() {
  const [authenticated, setAuthenticated] = useState(false)
  const [checking, setChecking] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const [password, setPassword] = useState('')
  const [events, setEvents] = useState<AdminEvent[]>([])
  const [form, setForm] = useState<EventForm>(emptyForm)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [generatedInvite, setGeneratedInvite] = useState('')
  const [coverUploading, setCoverUploading] = useState(false)
  const [activeTab, setActiveTab] = useState<'events' | 'users' | 'likes' | 'matches'>('events')
  const [eventSearch, setEventSearch] = useState('')
  const [eventStageFilter, setEventStageFilter] = useState('')
  const [eventStatusFilter, setEventStatusFilter] = useState('')
  const [eventDateFilter, setEventDateFilter] = useState('all')
  const [participantsEvent, setParticipantsEvent] = useState<AdminEvent | null>(null)
  const [newUserRequest, setNewUserRequest] = useState(0)
  const coverFileRef = useRef<HTMLInputElement>(null)

  async function issueInvite() {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await request<{ code: string }>('/invitations', { method: 'POST', body: JSON.stringify({ expires_in_days: 30 }) })
      setGeneratedInvite(result.code)
    } catch (err) { setError(err instanceof Error ? err.message : 'ساخت دعوت‌نامه ناموفق بود.') }
    finally { setBusy(false) }
  }

  async function copyInvite() {
    if (!generatedInvite) return
    await navigator.clipboard.writeText(generatedInvite)
    setNotice('کد دعوت‌نامه کپی شد.')
  }

  async function loadEvents() { setEvents(await request<AdminEvent[]>('/events')) }
  const visibleEvents = events.filter((item) => {
    const matchesText = `${item.title} ${item.slug} ${item.description}`.toLocaleLowerCase().includes(eventSearch.trim().toLocaleLowerCase())
    const matchesStage = !eventStageFilter || item.stage === eventStageFilter
    const matchesStatus = !eventStatusFilter || item.status === eventStatusFilter
    const when = item.starts_at ? new Date(item.starts_at).getTime() : 0
    const now = Date.now()
    const matchesDate = eventDateFilter === 'all' || (eventDateFilter === 'upcoming' ? when >= now : eventDateFilter === 'past' ? when > 0 && when < now : eventDateFilter === 'unscheduled' ? !when : true)
    return matchesText && matchesStage && matchesStatus && matchesDate
  })
  async function uploadCover(file?: File) {
    if (!file) return
    setCoverUploading(true); setError('')
    try {
      const webp = await toEventWebp(file)
      if (webp.size > 15 * 1024 * 1024) throw new Error('حجم تصویر آماده‌شده باید کمتر از ۱۵ مگابایت باشد.')
      const body = new FormData()
      body.append('file', webp, 'event-cover.webp')
      const response = await fetch(`${API}/api/v1/admin/media/event-cover`, { method: 'POST', body, credentials: 'include', headers: { 'X-CSRF-Token': csrfToken(), Accept: 'application/json' } })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.detail?.code === 'admin_auth_required' ? 'نشست ادمین منقضی شده؛ دوباره وارد شو.' : 'آپلود تصویر انجام نشد.')
      setForm((current) => ({ ...current, cover_media_key: result.key }))
      setNotice('تصویر رویداد آپلود شد.')
    } catch (err) { setError(err instanceof Error ? err.message : 'آپلود تصویر انجام نشد.') }
    finally { setCoverUploading(false) }
  }
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setChecking(true); setSessionError('')
    request<{ authenticated: boolean }>('/auth/session', { signal: controller.signal }).then(async () => {
      if (!active) return
      setAuthenticated(true)
      setChecking(false)
      try {
        const items = await request<AdminEvent[]>('/events', { signal: controller.signal })
        if (active) setEvents(items)
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'رویدادها بارگذاری نشدند.')
      }
    }).catch(err => {
      if (!active) return
      if (err instanceof ApiError && err.status === 401 && err.code === 'admin_auth_required') setAuthenticated(false)
      else setSessionError(err instanceof Error ? err.message : 'ارتباط با سرور برقرار نشد.')
    }).finally(() => { if (active) setChecking(false) })
    return () => { active = false; controller.abort() }
  }, [sessionAttempt])

  async function signIn(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await request('/auth/login', { method: 'POST', body: JSON.stringify({ password }) })
      setPassword(''); setAuthenticated(true); await loadEvents()
    } catch (err) { setError(err instanceof Error ? err.message : 'ورود انجام نشد.') }
    finally { setBusy(false) }
  }

  function editEvent(item: AdminEvent) {
    setEditingId(item.id)
    setForm({ slug: item.slug, title: item.title, stage: item.stage, description: item.description, status: item.status,
      starts_at: localDate(item.starts_at), ends_at: localDate(item.ends_at), registration_deadline: localDate(item.registration_deadline),
      price_toman: item.price_toman === null ? '' : String(item.price_toman), payment_required: item.payment_required, capacity: item.capacity === null ? '' : String(item.capacity),
      female_capacity: item.female_capacity === null ? '' : String(item.female_capacity), male_capacity: item.male_capacity === null ? '' : String(item.male_capacity),
      bank_name: item.bank_name ?? '', card_number: item.card_number ?? '', card_holder: item.card_holder ?? '',
      cover_media_key: item.cover_media_key ?? '', location_visibility: item.location_visibility })
    setShowForm(true); setNotice(''); setError('')
  }

  async function saveEvent(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const body = { ...form, starts_at: apiDate(form.starts_at), ends_at: apiDate(form.ends_at), registration_deadline: apiDate(form.registration_deadline),
      price_toman: form.price_toman === '' ? null : Number(form.price_toman), capacity: form.female_capacity === '' || form.male_capacity === '' ? null : Number(form.female_capacity) + Number(form.male_capacity),
      female_capacity: form.female_capacity === '' ? null : Number(form.female_capacity), male_capacity: form.male_capacity === '' ? null : Number(form.male_capacity),
      bank_name: form.bank_name || null, card_number: form.card_number || null, card_holder: form.card_holder || null,
      cover_media_key: form.cover_media_key }
    try {
      await request(editingId ? `/events/${editingId}` : '/events', { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(body) })
      await loadEvents(); setShowForm(false); setEditingId(null); setForm(emptyForm); setNotice('تغییرات ذخیره شد.')
    } catch (err) { setError(err instanceof Error ? err.message : 'ذخیره انجام نشد.') }
    finally { setBusy(false) }
  }

  async function signOut() {
    try { await request('/auth/logout', { method: 'POST' }) } catch { /* session may already be expired */ }
    setAuthenticated(false); setEvents([]); setNotice('')
  }

  if (checking) return <main className="admin-loading"><LoaderCircle className="spin" /> در حال بررسی نشست...</main>
  if (sessionError) return <main className="admin-login-page" dir="rtl"><section className="admin-login-card"><div className="admin-error" role="alert">{sessionError}</div><button className="admin-primary" onClick={() => setSessionAttempt(attempt => attempt + 1)}>تلاش دوباره</button></section></main>
  if (!authenticated) return <main className="admin-login-page" dir="rtl"><section className="admin-login-card">
    <a className="admin-back" href="/app/events"><ArrowRight size={17} /> بازگشت به دیلو</a>
    <div className="admin-emblem"><ShieldCheck size={25} /></div><span className="admin-kicker">DEELow · ADMIN</span>
    <h1>ورود به مدیریت</h1><p>برای مدیریت پیش‌نویس‌ها و رویدادهای منتشرشده وارد شو.</p>
    <form onSubmit={signIn} className="admin-login-form"><label>رمز عبور<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
      {error && <div className="admin-error" role="alert">{error}</div>}<button className="admin-primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : 'ورود'}</button></form>
  </section></main>

  return <main className="admin-page" dir="rtl"><header className="admin-topbar"><a href="/app/events" className="admin-wordmark" aria-label="دیلو"><BrandMark /><span className="admin-brand-name">deelow</span></a><button className="admin-quiet-button" onClick={signOut}><DoorOpen size={16} /> خروج</button><div className="admin-header-actions">{activeTab === 'events' ? <><button className="admin-header-secondary" onClick={() => void issueInvite()} disabled={busy}><UserPlus size={16} />صدور دعوت‌نامه</button><button className="admin-header-cta" onClick={() => { setEditingId(null); setForm(emptyForm); setShowForm(true); setError('') }}><Plus size={17} />رویداد جدید</button></> : activeTab === 'users' ? <button className="admin-header-cta" onClick={() => setNewUserRequest((value) => value + 1)}><Plus size={17} />کاربر جدید</button> : null}</div></header>
    <aside className="admin-sidebar"><a href="/admin" className="admin-sidebar-brand">deelow<span>ADMIN</span></a><span className="admin-sidebar-caption">مدیریت پلتفرم</span><nav aria-label="بخش‌های مدیریت"><button className={activeTab === 'events' ? 'active' : ''} onClick={() => setActiveTab('events')}><CalendarDays size={17} />رویدادها</button><button className={activeTab === 'users' ? 'active' : ''} onClick={() => setActiveTab('users')}><UserPlus size={17} />کاربران</button><button className={activeTab === 'likes' ? 'active' : ''} onClick={() => setActiveTab('likes')}><Heart size={17} />لایک‌ها</button><button className={activeTab === 'matches' ? 'active' : ''} onClick={() => setActiveTab('matches')}><HeartHandshake size={17} />مچ‌ها</button></nav><div className="admin-sidebar-footer"><span>پنل مدیریت Deelow</span></div></aside>
    <section className="admin-content"><nav className="admin-tabs" aria-label="بخش‌های مدیریت"><button className={activeTab === 'events' ? 'active' : ''} onClick={() => setActiveTab('events')}>مدیریت رویدادها</button><button className={activeTab === 'users' ? 'active' : ''} onClick={() => setActiveTab('users')}>مدیریت کاربران</button></nav>
      {activeTab === 'events' ? <><div className="admin-heading"><div><span className="admin-kicker">مدیریت محتوا</span><h1>رویدادها</h1><p>پیش‌نویس‌ها و رویدادهای منتشرشده را مدیریت کن.</p></div><button className="admin-secondary" onClick={() => void issueInvite()} disabled={busy}><UserPlus size={16} /> ساخت کد دعوت</button><button className="admin-primary" onClick={() => { setEditingId(null); setForm(emptyForm); setShowForm(true); setError('') }}><Plus size={17} /> رویداد جدید</button></div>
      {generatedInvite && <div className="admin-invite-result"><span>کد دعوت یک‌بارمصرف:</span><code dir="ltr">{generatedInvite}</code><button className="admin-secondary" onClick={() => void copyInvite()}><Copy size={15} /> کپی کد</button></div>}{notice && <div className="admin-notice"><Check size={16} /> {notice}</div>}{error && !showForm && <div className="admin-error" role="alert">{error} <button className="admin-secondary" onClick={() => { setError(''); void loadEvents().catch(err => setError(err instanceof Error ? err.message : 'رویدادها بارگذاری نشدند.')) }}>بارگذاری دوباره</button></div>}
      <div className="admin-summary"><div><span>همهٔ رویدادها</span><strong>{events.length}</strong></div><div><span>منتشرشده</span><strong>{events.filter((item) => item.status === 'published').length}</strong></div><div><span>پیش‌نویس</span><strong>{events.filter((item) => item.status === 'draft').length}</strong></div></div>
      <div className="admin-event-filters"><label className="admin-crm-search"><Search size={16} /><input value={eventSearch} onChange={(e) => setEventSearch(e.target.value)} placeholder="جست‌وجوی عنوان، نشانی یا توضیحات رویداد" /></label><select value={eventStageFilter} onChange={(e) => setEventStageFilter(e.target.value)}><option value="">همه دسته‌بندی‌ها</option>{[...new Set(events.map((item) => item.stage))].sort().map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select><select value={eventStatusFilter} onChange={(e) => setEventStatusFilter(e.target.value)}><option value="">همه وضعیت‌ها</option>{statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select><select value={eventDateFilter} onChange={(e) => setEventDateFilter(e.target.value)}><option value="all">همه زمان‌ها</option><option value="upcoming">آینده</option><option value="past">گذشته</option><option value="unscheduled">بدون زمان</option></select><span>{visibleEvents.length} رویداد</span></div>
      <section className="admin-event-list"><div className="admin-list-heading"><h2>فهرست رویدادها</h2><span>{events.length} مورد</span></div>{events.length === 0 ? <div className="admin-empty"><CalendarDays size={23} /><strong>هنوز رویدادی ثبت نشده</strong><span>یک پیش‌نویس بساز تا جزئیاتش را بعداً تکمیل کنی.</span></div> : visibleEvents.map((item) => <article className="admin-event-row" key={item.id}><img className="admin-event-thumb" src={eventCoverUrl(item.cover_media_key)} alt="" /><div className="admin-event-copy"><div className="admin-event-tags"><span className={`admin-status ${item.status}`}>{statuses.find((s) => s.value === item.status)?.label ?? item.status}</span><code>{item.slug}</code></div><h3>{item.title}</h3><p>{item.description || 'بدون توضیحات'}</p><small>مرحله: {item.stage}</small></div><span className="admin-event-capacity-summary"><i>♀ دختر {item.female_registered}/{item.female_capacity ?? "—"}</i><i>♂ پسر {item.male_registered}/{item.male_capacity ?? "—"}</i></span><button className="admin-secondary" onClick={() => setParticipantsEvent(item)}>شرکت‌کنندگان</button><button className="admin-secondary" onClick={() => editEvent(item)}>ویرایش</button></article>)}</section></> : activeTab === 'users' ? <UsersManagement newUserRequest={newUserRequest} /> : <InteractionLogs type={activeTab} />}
    </section>
    {showForm && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowForm(false) }}><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="event-form-title"><div className="admin-modal-heading"><div><span className="admin-kicker">اطلاعات رویداد</span><h2 id="event-form-title">{editingId ? 'ویرایش رویداد' : 'ساخت رویداد'}</h2></div><button className="admin-close" onClick={() => setShowForm(false)} aria-label="بستن">×</button></div>
      <form className="admin-event-form" onSubmit={saveEvent}><div className="admin-cover-field"><span>تصویر رویداد</span><div className="admin-cover-controls"><button type="button" className="admin-secondary" onClick={() => coverFileRef.current?.click()} disabled={coverUploading}><ImagePlus size={16} />{form.cover_media_key ? 'تغییر عکس' : 'انتخاب عکس'}</button>{form.cover_media_key && <button type="button" className="admin-danger" onClick={() => { setForm((current) => ({ ...current, cover_media_key: '' })); setNotice('عکس فعلی برداشته شد؛ برای ذخیره باید عکس جایگزین انتخاب کنی.') }} disabled={coverUploading}><Trash2 size={15} /> حذف عکس فعلی</button>}<input ref={coverFileRef} className="admin-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { void uploadCover(e.target.files?.[0]); e.currentTarget.value = '' }} disabled={coverUploading} /></div><small>عکس پس از انتخاب به WebP با ابعاد ۱۶۰۰×۹۰۰ (نسبت ۱۶:۹) تبدیل می‌شود.</small></div>{form.cover_media_key && <img className="admin-cover-preview" src={eventCoverUrl(form.cover_media_key)} alt="پیش‌نمایش تصویر رویداد" />}<label>عنوان<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={180} /></label>
        <label>شناسهٔ انگلیسی<input dir="ltr" placeholder="evening-meetup" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={120} /></label>
        <label>مرحلهٔ رویداد<input value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} required maxLength={32} /></label>
        <label>وضعیت<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as EventStatus })}>{statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
        <label>توضیحات<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={4} maxLength={10_000} /></label>
        <div className="admin-form-grid"><label>شروع<input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} /></label><label>پایان<input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} /></label>
        <label>قیمت (تومان)<input type="number" min="0" value={form.price_toman} onChange={(e) => setForm({ ...form, price_toman: e.target.value })} /></label><label>ظرفیت<input type="number" min="1" value={Number(form.female_capacity || 0) + Number(form.male_capacity || 0)} readOnly /></label></div>
        <label className="admin-payment-toggle"><input type="checkbox" checked={form.payment_required} onChange={(e) => setForm({ ...form, payment_required: e.target.checked })} />دریافت پرداخت داخل اپ لازم است</label><div className="admin-capacity-editor"><strong>ظرفیت ثبت‌نام بر اساس جنسیت</strong><div className="admin-form-grid"><label>ظرفیت دختر<input type="number" min="0" value={form.female_capacity} onChange={(e) => setForm({ ...form, female_capacity: e.target.value, capacity: String(Number(e.target.value || 0) + Number(form.male_capacity || 0)) })} /></label><label>ظرفیت پسر<input type="number" min="0" value={form.male_capacity} onChange={(e) => setForm({ ...form, male_capacity: e.target.value, capacity: String(Number(form.female_capacity || 0) + Number(e.target.value || 0)) })} /></label></div><small>ظرفیت کل رویداد از جمع این دو مقدار محاسبه می‌شود.</small></div>
        {Number(form.price_toman) > 0 && <div className="admin-capacity-editor"><strong>اطلاعات کارت‌به‌کارت</strong><div className="admin-form-grid"><label>نام بانک<input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} maxLength={100} /></label><label>نام صاحب کارت<input value={form.card_holder} onChange={(e) => setForm({ ...form, card_holder: e.target.value })} maxLength={120} /></label><label>شماره کارت<input dir="ltr" inputMode="numeric" value={form.card_number} onChange={(e) => setForm({ ...form, card_number: e.target.value.replace(/\D/g, '').slice(0, 16) })} maxLength={16} /></label></div></div>}
        {form.status === 'published' && (!form.starts_at || form.price_toman === '' || (form.female_capacity === '' || form.male_capacity === '')) && <p className="admin-hint">برای انتشار باید زمان شروع، قیمت و ظرفیت را مشخص کنی.</p>}
        {error && <div className="admin-error" role="alert">{error}</div>}<div className="admin-form-actions"><button type="button" className="admin-secondary" onClick={() => setShowForm(false)}>انصراف</button><button className="admin-primary" disabled={busy || coverUploading || !form.cover_media_key}>{busy || coverUploading ? <LoaderCircle className="spin" size={16} /> : <><Save size={16} /> ذخیره</>}</button></div>
      </form></section></div>}
    {participantsEvent && <EventParticipants eventId={participantsEvent.id} eventTitle={participantsEvent.title} femaleCapacity={participantsEvent.female_capacity} maleCapacity={participantsEvent.male_capacity} onClose={() => setParticipantsEvent(null)} />}
  </main>
}
