import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Heart, HeartHandshake, LoaderCircle, Search } from 'lucide-react'

type LogType = 'likes' | 'matches'
type LogItem = {
  id: string
  created_at: string
  actor_id?: string
  actor_name?: string | null
  actor_role?: 'user' | 'admin'
  actor_phone?: string | null
  target_id?: string
  target_name?: string | null
  target_role?: 'user' | 'admin'
  target_phone?: string | null
  first_id?: string
  first_name?: string | null
  first_role?: 'user' | 'admin'
  first_phone?: string | null
  second_id?: string
  second_name?: string | null
  second_role?: 'user' | 'admin'
  second_phone?: string | null
}
type LogResult = { total: number; items: LogItem[] }
const API = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')

export function InteractionLogs({ type }: { type: LogType }) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<LogResult>({ total: 0, items: [] })
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const title = type === 'likes' ? 'لایک‌ها' : 'مچ‌ها'

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoading(true); setError('')
      const query = new URLSearchParams({ search: search.trim(), limit: '50', offset: String(page * 50) })
      try {
        const response = await fetch(`${API}/api/v1/admin/${type}?${query}`, { credentials: 'include', headers: { Accept: 'application/json' } })
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.detail?.message ?? 'بارگذاری لاگ انجام نشد.')
        if (!cancelled) setResult(data as LogResult)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'بارگذاری لاگ انجام نشد.')
      } finally { if (!cancelled) setLoading(false) }
    }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [type, search, page])

  return <section className="interaction-log-page">
    <div className="admin-heading"><div><span className="admin-kicker">گزارش تعامل کاربران</span><h1>{title}</h1><p>جست‌وجو در نام و شمارهٔ کاربران مرتبط با هر رکورد.</p></div></div>
    <div className="interaction-log-toolbar"><label className="admin-crm-search"><Search size={16} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} placeholder="جست‌وجوی نام یا شمارهٔ تلفن" /></label><span>{new Intl.NumberFormat('fa-IR').format(result.total)} رکورد</span></div>
    {error && <div className="admin-error" role="alert">{error}</div>}
    <section className="interaction-log-table">
      <div className="admin-list-heading"><h2>{title}</h2><span>{loading ? 'در حال به‌روزرسانی' : `${new Intl.NumberFormat('fa-IR').format(result.total)} مورد`}</span></div>
      {loading ? <div className="admin-empty"><LoaderCircle className="spin" /><span>در حال بارگذاری…</span></div> : result.items.length ? <div className="interaction-log-rows">{result.items.map((item) => {
        const oneName = type === 'likes' ? item.actor_name : item.first_name
        const onePhone = type === 'likes' ? item.actor_phone : item.first_phone
        const twoName = type === 'likes' ? item.target_name : item.second_name
        const twoPhone = type === 'likes' ? item.target_phone : item.second_phone
        const oneRole = type === 'likes' ? item.actor_role : item.first_role
        const twoRole = type === 'likes' ? item.target_role : item.second_role
        return <article className="interaction-log-row" key={item.id}><div className="interaction-person"><strong>{oneName || 'کاربر حذف‌شده'}</strong>{oneRole === 'admin' && <em className="admin-organizer-tag">{'\u0628\u0631\u06af\u0632\u0627\u0631\u06a9\u0646\u0646\u062f\u0647'}</em>}<small>{onePhone || '—'}</small></div><span className="interaction-log-symbol">{type === 'likes' ? <Heart size={17} /> : <HeartHandshake size={18} />}</span><div className="interaction-person"><strong>{twoName || 'کاربر حذف‌شده'}</strong>{twoRole === 'admin' && <em className="admin-organizer-tag">{'\u0628\u0631\u06af\u0632\u0627\u0631\u06a9\u0646\u0646\u062f\u0647'}</em>}<small>{twoPhone || '—'}</small></div><time dateTime={item.created_at}>{new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' }).format(new Date(item.created_at))}</time></article>
      })}</div> : <div className="admin-empty">{type === 'likes' ? <Heart size={22} /> : <HeartHandshake size={22} />}<strong>{search ? 'نتیجه‌ای پیدا نشد' : 'هنوز رکوردی ثبت نشده است'}</strong><span>{search ? 'عبارت دیگری را جست‌وجو کن.' : 'با ثبت لایک‌ها و مچ‌ها، فهرست اینجا نمایش داده می‌شود.'}</span></div>}
      {!loading && result.total > 50 && <div className="interaction-log-pagination"><span>{new Intl.NumberFormat('fa-IR').format(page * 50 + 1)} تا {new Intl.NumberFormat('fa-IR').format(Math.min((page + 1) * 50, result.total))} از {new Intl.NumberFormat('fa-IR').format(result.total)}</span><div><button className="admin-secondary" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0}><ArrowRight size={15} /> قبلی</button><button className="admin-secondary" onClick={() => setPage((current) => current + 1)} disabled={(page + 1) * 50 >= result.total}>بعدی <ArrowLeft size={15} /></button></div></div>}
    </section>
  </section>
}
