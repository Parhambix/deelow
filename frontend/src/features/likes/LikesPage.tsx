import { useState } from 'react'
import { Ban, Heart } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { blockProfile, fetchLikes, likeProfile } from '../../services/social'
import { authApiUrl } from '../../services/auth'
import './likes.css'

export function LikesPage() {
  const [tab, setTab] = useState<'received' | 'sent'>('received')
  const [notice, setNotice] = useState('')
  const queryClient = useQueryClient()

  const likes = useQuery({
    queryKey: ['social-likes'],
    queryFn: ({ signal }) => fetchLikes(signal),
    refetchInterval: 10000,
    retry: false,
  })

  const mutation = useMutation({
    mutationFn: likeProfile,
    onMutate: () => setNotice(''),
    onSuccess: async (result) => {
      setNotice(result.matched ? 'مچ شدین!' : 'لایک ثبت شد.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['social-likes'] }),
        queryClient.invalidateQueries({ queryKey: ['social-matches'] }),
      ])
    },
  })

  const blockMutation = useMutation({
    mutationFn: blockProfile,
    onSuccess: async () => {
      setNotice('این حساب مسدود شد.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['social-likes'] }),
        queryClient.invalidateQueries({ queryKey: ['social-matches'] }),
        queryClient.invalidateQueries({ queryKey: ['social-discover'] }),
      ])
    },
  })

  const items = likes.data?.[tab] ?? []

  return (
    <section className="social-page" dir="rtl">
      <h1>لایک‌ها</h1>

      <div className="social-tabs">
        <button
          className={tab === 'received' ? 'active' : ''}
          onClick={() => setTab('received')}
        >
          دریافتی
        </button>
        <button
          className={tab === 'sent' ? 'active' : ''}
          onClick={() => setTab('sent')}
        >
          ارسالی
        </button>
      </div>

      {likes.isPending && <p>در حال دریافت لایک‌ها...</p>}

      {likes.isError && (
        <div role="alert">
          <p>{likes.error.message}</p>
          <Link to="/login">ورود به حساب</Link>
          <button onClick={() => void likes.refetch()}>تلاش دوباره</button>
        </div>
      )}

      {notice && <p role="status">{notice}</p>}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
      {blockMutation.isError && <p role="alert">{blockMutation.error.message}</p>}

      {likes.isSuccess && items.length === 0 && (
        <div className="social-empty">
          <Heart size={32} />
          <h2>هنوز لایکی اینجا نیست.</h2>
        </div>
      )}

      {likes.isSuccess && (
        <div className="social-grid">
          {items.map((person) => (
            <article className="social-card" key={person.id}>
              <Link to={`/app/profiles/${person.id}`}>
                {person.photo_url ? (
                  <img src={authApiUrl(person.photo_url)} alt="" />
                ) : (
                  <div className="social-photo-placeholder">
                    {person.display_name?.slice(0, 1) ?? '؟'}
                  </div>
                )}
                <strong>{person.display_name}، {person.age}</strong>
              </Link>
              <button
                className="button button-secondary"
                disabled={person.liked || mutation.isPending || blockMutation.isPending}
                onClick={() => mutation.mutate(person.id)}
              >
                <Heart size={17} fill={person.liked ? 'currentColor' : 'none'} />
                {person.liked ? 'لایک شده' : 'لایک'}
              </button>
              <button
                className="button button-secondary social-block-button"
                aria-label={`مسدود کردن ${person.display_name ?? 'کاربر'}`}
                disabled={mutation.isPending || blockMutation.isPending}
                onClick={() => {
                  if (window.confirm('این حساب مسدود شود؟ دیگر پروفایل و گفت‌وگوهای این حساب نمایش داده نمی‌شوند.')) {
                    blockMutation.mutate(person.id)
                  }
                }}
              >
                <Ban size={15} />مسدود کردن
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
