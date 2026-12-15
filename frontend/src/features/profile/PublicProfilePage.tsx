import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Ban, Heart, LoaderCircle } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { authApiUrl, authRequest } from '../../services/auth'
import { blockProfile, likeProfile } from '../../services/social'
import { ProfileShowcase, type ShowcaseProfile } from './ProfileShowcase'
import './profile.css'

type ProfileResponse = Omit<ShowcaseProfile, 'id'> & { id: string; photos: Array<{ id: string; slot: number; image_url: string }> }

export function PublicProfilePage() {
  const { userId = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [profile, setProfile] = useState<ProfileResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true); setNotFound(false)
    authRequest<ProfileResponse>('/profiles/' + userId).then((data) => { if (active) setProfile(data) }).catch(() => { if (active) setNotFound(true) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId])
  const likeMutation = useMutation({
    mutationFn: likeProfile,
    onSuccess: async (result) => {
      setNotice(result.matched ? 'مچ شدید! گفت‌وگو در بخش گفتگوها آماده است.' : 'لایکت ارسال شد.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['social-likes'] }),
        queryClient.invalidateQueries({ queryKey: ['social-matches'] }),
        queryClient.invalidateQueries({ queryKey: ['social-discover'] }),
      ])
    },
  })
  const blockMutation = useMutation({
    mutationFn: blockProfile,
    onSuccess: async (_, targetId) => {
      queryClient.removeQueries({ queryKey: ['social-messages'] })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['social-likes'] }),
        queryClient.invalidateQueries({ queryKey: ['social-matches'] }),
        queryClient.invalidateQueries({ queryKey: ['social-discover'] }),
      ])
      setProfile((current) => current?.id === targetId ? null : current)
      navigate('/app/events', { replace: true })
    },
  })
  if (loading) return <section className="profile-managed profile-public-page" dir="rtl"><LoaderCircle className="spin" /> در حال بارگذاری پروفایل...</section>
  if (notFound || !profile) return <section className="profile-managed profile-public-page" dir="rtl"><Link className="profile-public-back" to="/app/events"><ArrowRight size={18} />بازگشت</Link><div className="profile-public-unavailable"><h1>این پروفایل در دسترس نیست</h1><p>پروفایل تأیید نشده یا دیگر قابل مشاهده نیست.</p></div></section>
  return <section className="profile-managed profile-public-page" dir="rtl">
    <Link className="profile-public-back" to="/app/events"><ArrowRight size={18} />بازگشت</Link>
    <ProfileShowcase profile={profile} photos={profile.photos} getPhotoUrl={(photo) => authApiUrl(photo.image_url)} />
    {notice && <p className="profile-action-notice" role="status">{notice}</p>}
    {likeMutation.isError && <p className="profile-action-error" role="alert">{likeMutation.error.message}</p>}
    {blockMutation.isError && <p className="profile-action-error" role="alert">{blockMutation.error.message}</p>}
    <div className="public-profile-actions">
      <button className="button button-primary" disabled={likeMutation.isPending || blockMutation.isPending} onClick={() => { setNotice(''); likeMutation.mutate(profile.id) }}>
        <Heart size={18} />{likeMutation.isPending ? 'در حال ارسال…' : 'لایک'}
      </button>
      <button className="button button-secondary" disabled={likeMutation.isPending || blockMutation.isPending} onClick={() => {
        if (window.confirm('این حساب مسدود شود؟ دیگر پروفایل و گفت‌وگوهای این حساب نمایش داده نمی‌شوند.')) {
          setNotice('')
          blockMutation.mutate(profile.id)
        }
      }}>
        <Ban size={17} />مسدود کردن
      </button>
    </div>
  </section>
}
