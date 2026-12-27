import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Heart, LoaderCircle, Send, ShieldCheck, UserRound, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { authApiUrl, fetchOptionalAuthSession } from '../../services/auth'
import { blockProfile, fetchMatches, fetchMessages, sendMessage, unmatch, type SocialMatch } from '../../services/social'
import './conversations.css'

export function ConversationsPage() {
  const queryClient = useQueryClient()
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const messageEnd = useRef<HTMLDivElement>(null)

  const sessionQuery = useQuery({
    queryKey: ['auth-session'],
    queryFn: ({ signal }) => fetchOptionalAuthSession(signal),
    retry: false,
    staleTime: 60_000,
  })
  const matchesQuery = useQuery({
    queryKey: ['social-matches'],
    queryFn: ({ signal }) => fetchMatches(signal),
    refetchInterval: 10_000,
    retry: false,
  })
  const matches = matchesQuery.data ?? []
  const selected = matches.find((item) => item.match_id === selectedMatchId) ?? null

  useEffect(() => {
    if (!selectedMatchId && matches.length) setSelectedMatchId(matches.at(0)?.match_id ?? null)
    else if (selectedMatchId && matches.length && !matches.some((item) => item.match_id === selectedMatchId)) {
      setSelectedMatchId(matches.at(0)?.match_id ?? null)
    }
  }, [matches, selectedMatchId])

  const messagesQuery = useQuery({
    queryKey: ['social-messages', selectedMatchId],
    queryFn: ({ signal }) => fetchMessages(selectedMatchId!, signal),
    enabled: Boolean(selectedMatchId),
    refetchInterval: 3_000,
    retry: false,
  })

  useEffect(() => {
    const node = messageEnd.current
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messagesQuery.data])

  const sendMutation = useMutation({
    mutationFn: () => sendMessage(selectedMatchId!, draft),
    onSuccess: async () => {
      setDraft('')
      setNotice('پیامت ارسال شد.')
      await queryClient.invalidateQueries({ queryKey: ['social-messages', selectedMatchId] })
    },
  })

  function removeMatchFromCache(matchId: string) {
    queryClient.setQueryData<SocialMatch[]>(['social-matches'], (current) => current?.filter((item) => item.match_id !== matchId) ?? [])
    queryClient.removeQueries({ queryKey: ['social-messages', matchId], exact: true })
    setSelectedMatchId((current) => current === matchId ? null : current)
  }

  const unmatchMutation = useMutation({
    mutationFn: (matchId: string) => unmatch(matchId),
    onSuccess: async (_, matchId) => {
      removeMatchFromCache(matchId)
      setNotice('مچ پایان یافت. تاریخچهٔ گفت‌وگو برای بررسی‌های بعدی نگه داشته شد.')
      await queryClient.invalidateQueries({ queryKey: ['social-matches'] })
    },
  })

  const blockMutation = useMutation({
    mutationFn: (userId: string) => blockProfile(userId),
    onSuccess: async (_, userId) => {
      const affected = matches.filter((item) => item.id === userId)
      affected.forEach((item) => removeMatchFromCache(item.match_id))
      setNotice('این حساب مسدود شد و گفت‌وگوی آن در دسترس نیست.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['social-matches'] }),
        queryClient.invalidateQueries({ queryKey: ['social-likes'] }),
        queryClient.invalidateQueries({ queryKey: ['social-discover'] }),
      ])
    },
  })

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice('')
    if (selected && draft.trim()) sendMutation.mutate()
  }

  function confirmUnmatch() {
    if (selected && window.confirm('مچ پایان پیدا کند؟ پیام‌های قبلی حذف نمی‌شوند.')) {
      setNotice('')
      unmatchMutation.mutate(selected.match_id)
    }
  }

  function confirmBlock() {
    if (selected && window.confirm('این حساب مسدود شود؟ دیگر به پروفایل و گفت‌وگو دسترسی نخواهید داشت.')) {
      setNotice('')
      blockMutation.mutate(selected.id)
    }
  }

  const mutationError = sendMutation.error ?? unmatchMutation.error ?? blockMutation.error

  return (
    <section className="conversation-page" dir="rtl">
      <header className="conversation-heading">
        <span className="section-kicker">آشنایی در دنیای واقعی</span>
        <h1>گفت‌وگوها</h1>
        <p>گفت‌وگو با کسی که با هم مچ شده‌اید.</p>
      </header>

      {notice && <p className="conversation-notice" role="status">{notice}</p>}
      {mutationError && <p className="conversation-error" role="alert">{mutationError.message}</p>}

      {matchesQuery.isError && <div className="conversation-error" role="alert">
        <span>{matchesQuery.error.message}</span>
        <button className="button button-secondary" onClick={() => void matchesQuery.refetch()}>تلاش دوباره</button>
      </div>}

      {matchesQuery.isPending && <div className="conversation-loading" role="status"><LoaderCircle className="spin" /> در حال دریافت مچ‌ها…</div>}

      {matchesQuery.isSuccess && matches.length === 0 && <div className="conversation-empty">
        <div className="conversation-empty-icon"><Heart size={25} /></div>
        <h2>هنوز گفت‌وگویی نداری.</h2>
        <p>وقتی علاقهٔ دوطرفه باشد، مچ و گفت‌وگوهایت اینجا نمایش داده می‌شوند.</p>
        <Link className="button button-primary" to="/app/likes">دیدن لایک‌ها</Link>
        <div className="privacy-note"><ShieldCheck size={16} /><span>فقط خودتان و طرف مقابل به پیام‌ها دسترسی دارید.</span></div>
      </div>}

      {matches.length > 0 && <>
        <section className="match-stories" aria-label="مچ‌ها">
          {matches.map((person) => <button
            className={`match-story${person.match_id === selectedMatchId ? ' active' : ''}`}
            key={person.match_id}
            onClick={() => { setSelectedMatchId(person.match_id); setNotice(''); setDraft('') }}
            aria-pressed={person.match_id === selectedMatchId}
          >
            <span className="match-story-ring">
              {person.photo_url ? <img src={authApiUrl(person.photo_url)} alt="" /> : <UserRound size={25} />}
            </span>
            <span className="match-story-name">{person.display_name || 'کاربر'}</span>
          </button>)}
        </section>

        {selected && <section className="conversation-panel" aria-label={`گفت‌وگو با ${selected.display_name || 'کاربر'}`}>
          <header className="conversation-peer">
            <Link to={`/app/profiles/${selected.id}`} className="conversation-peer-profile">
              {selected.photo_url ? <img src={authApiUrl(selected.photo_url)} alt="" /> : <span className="conversation-avatar-placeholder"><UserRound size={20} /></span>}
              <span><strong>{selected.display_name || 'کاربر'}، {selected.age}</strong><small>{selected.role === 'admin' ? 'برگزارکننده' : 'مچ شما'}</small></span>
            </Link>
            <div className="conversation-actions">
              <button className="icon-button" aria-label="پایان مچ" title="پایان مچ" disabled={unmatchMutation.isPending || blockMutation.isPending} onClick={confirmUnmatch}><X size={18} /></button>
              <button className="icon-button danger" aria-label="مسدود کردن" title="مسدود کردن" disabled={unmatchMutation.isPending || blockMutation.isPending} onClick={confirmBlock}><Ban size={18} /></button>
            </div>
          </header>

          <div className="conversation-messages" aria-live="polite" aria-label="پیام‌ها">
            {messagesQuery.isPending && <p className="conversation-placeholder">در حال دریافت پیام‌ها…</p>}
            {messagesQuery.isError && <div className="conversation-error" role="alert"><span>{messagesQuery.error.message}</span><button className="button button-secondary" onClick={() => void messagesQuery.refetch()}>تلاش دوباره</button></div>}
            {messagesQuery.isSuccess && messagesQuery.data.length === 0 && <p className="conversation-placeholder">شروع گفت‌وگو با توست.</p>}
            {messagesQuery.data?.map((message) => <article className={`message-bubble${message.sender_id === sessionQuery.data?.user.id ? ' sent' : ' received'}`} key={message.id}>
              <p>{message.body}</p><time dateTime={message.created_at}>{new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' }).format(new Date(message.created_at))}</time>
            </article>)}
            <div ref={messageEnd} />
          </div>

          <form className="conversation-composer" onSubmit={submitMessage}>
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} rows={1} placeholder="پیامت را بنویس…" aria-label="متن پیام" />
            <button type="submit" className="button button-primary" aria-label="ارسال پیام" disabled={!draft.trim() || sendMutation.isPending || messagesQuery.isError}>
              {sendMutation.isPending ? <LoaderCircle className="spin" size={18} /> : <Send size={18} />}
            </button>
          </form>
        </section>}
      </>}
    </section>
  )
}
