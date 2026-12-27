import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Download, Heart, MessageCircle, Sparkles, UserRound, WifiOff, X } from 'lucide-react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
import { Dialog } from '../components/Dialog'
import { PWAUpdatePrompt } from '../components/PWAUpdatePrompt'
import { authRequest, fetchOptionalAuthSession, isAuthRequired } from '../services/auth'
import './notifications.css'

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
type NotificationItem = { id: string; message: string; read: boolean; created_at: string }
type NotificationsResponse = { items: NotificationItem[]; unread_count: number }

const tabs = [
  { to: '/app/events', label: 'رویدادها', Icon: Sparkles },
  { to: '/app/likes', label: 'لایک‌ها', Icon: Heart },
  { to: '/app/conversations', label: 'گفتگوها', Icon: MessageCircle },
  { to: '/app/me', label: 'من', Icon: UserRound },
]

export function AppShell() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const [online, setOnline] = useState(navigator.onLine)
  const sessionQuery = useQuery({
    queryKey: ['auth-session'],
    queryFn: ({ signal }) => fetchOptionalAuthSession(signal),
    staleTime: 60_000,
    retry: false,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const signedIn = Boolean(sessionQuery.data?.authenticated)
  const userId = sessionQuery.data?.user.id
  const previousUserId = useRef<string | undefined>(undefined)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [notificationToast, setNotificationToast] = useState<NotificationItem | null>(null)
  const [notificationError, setNotificationError] = useState('')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const seenNotificationIds = useRef(new Set<string>())
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [showIOSGuide, setShowIOSGuide] = useState(false)
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone)))
  const unreadCount = notifications.filter((item) => !item.read).length

  // Clear only authenticated data when the server confirms expiry or the
  // account changes. Never cancel the public events request on network errors.
  useEffect(() => {
    if (sessionQuery.data === undefined) return
    if (!userId || (previousUserId.current && previousUserId.current !== userId)) {
      for (const key of ['social-likes', 'social-matches', 'social-discover', 'social-messages', 'event-participants']) {
        queryClient.removeQueries({ queryKey: [key] })
      }
    }
    previousUserId.current = userId
  }, [sessionQuery.data, userId, queryClient])

  useEffect(() => {
    setNotifications([])
    setNotificationToast(null)
    setNotificationError('')
    seenNotificationIds.current.clear()
    if (!signedIn) return

    let active = true
    let initialized = false
    let refreshing = false
    const controller = new AbortController()
    const refreshNotifications = async () => {
      if (refreshing || document.hidden || !navigator.onLine) return
      refreshing = true
      try {
        const result = await authRequest<NotificationsResponse>('/notifications', { signal: controller.signal })
        if (!active) return
        const fresh = initialized ? result.items.filter((item) => !seenNotificationIds.current.has(item.id)) : []
        result.items.forEach((item) => seenNotificationIds.current.add(item.id))
        setNotifications(result.items)
        if (fresh[0]) setNotificationToast(fresh[0])
        setNotificationError('')
        initialized = true
      } catch (error) {
        if (!active || controller.signal.aborted) return
        // Confirm an actual 401 against the session endpoint; a 5xx/timeout
        // leaves both the existing sign-in state and query data intact.
        if (isAuthRequired(error)) void queryClient.invalidateQueries({ queryKey: ['auth-session'] })
        setNotificationError('اعلان‌ها به‌روز نشدند؛ دوباره تلاش کن.')
      } finally {
        refreshing = false
      }
    }
    const resume = () => { if (!document.hidden) void refreshNotifications() }
    void refreshNotifications()
    const poll = window.setInterval(resume, 5_000)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      active = false
      controller.abort()
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [signedIn, userId, queryClient])

  useEffect(() => {
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null) }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !('MSStream' in window)
  const showInstall = !installed && (Boolean(installPrompt) || isIOS)

  async function install() {
    if (!installPrompt) { setShowIOSGuide(true); return }
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') setInstalled(true)
    setInstallPrompt(null)
  }

  async function openNotifications() {
    setNotificationsOpen(true)
    if (!notifications.some((item) => !item.read)) return
    try {
      await authRequest('/notifications/read-all', { method: 'POST' })
      setNotifications((current) => current.map((item) => ({ ...item, read: true })))
      setNotificationError('')
    } catch {
      setNotificationError('وضعیت خوانده‌شدن اعلان‌ها ثبت نشد؛ دوباره تلاش کن.')
    }
  }

  return (
    <div className="app-frame">
      <header className="topbar">
          <Link className="brand-lockup" to="/app/events" aria-label="دیلو، صفحه رویدادها">
          <BrandMark />
          <span>deelow</span>
          </Link>
        <div className="topbar-actions">
          {showInstall && <button className="icon-button install-button" onClick={install} aria-label="نصب دیلو"><Download size={18} /><span>نصب</span></button>}
          <button className="icon-button notification-button" aria-label={`اعلان‌ها${unreadCount ? `، ${new Intl.NumberFormat('fa-IR').format(unreadCount)} خوانده‌نشده` : ''}`} disabled={!signedIn} title={signedIn ? 'اعلان‌ها' : 'برای دیدن اعلان‌ها وارد شو'} onClick={() => void openNotifications()}><Bell size={19} />{unreadCount > 0 && <span className="notification-badge">{unreadCount > 9 ? '۹+' : new Intl.NumberFormat('fa-IR').format(unreadCount)}</span>}</button>
        </div>
      </header>

      {online && sessionQuery.isError && <div className="offline-banner" role="status"><WifiOff size={15} /> ارتباط با سرور برقرار نشد. <button className="text-action" onClick={() => void sessionQuery.refetch()}>تلاش دوباره</button></div>}
      {!online && <div className="offline-banner" role="status"><WifiOff size={15} /> اتصال اینترنت قطع است؛ تغییرات تا دریافت تأیید سرور ثبت‌شده محسوب نمی‌شوند.</div>}
      {notificationToast && <div className="notification-toast" role="status"><Bell size={16} /><span>{notificationToast.message}</span><button aria-label="بستن اعلان تازه" onClick={() => setNotificationToast(null)}><X size={15} /></button></div>}

      <main className="main-content" key={location.pathname}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      <nav className="bottom-nav" aria-label="ناوبری اصلی">
        {tabs.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} aria-current={location.pathname === to ? 'page' : undefined}>
            <span className="nav-icon-wrap"><Icon size={21} strokeWidth={1.8} /></span><span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <ScrollRestoration getKey={(location) => location.pathname.startsWith('/app/') ? location.pathname : location.key} />
      <PWAUpdatePrompt />

      <Dialog open={notificationsOpen} onOpenChange={setNotificationsOpen} title="اعلان‌ها" description="وضعیت بررسی پروفایل و عکس‌ها اینجا به تو اطلاع داده می‌شود.">
        {notificationError && <p className="notification-error" role="alert">{notificationError}</p>}
        <div className="notification-list">{notifications.length ? notifications.map((item) => <article key={item.id} className={`notification-item${item.read ? '' : ' unread'}`}><p>{item.message}</p><small>{new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' }).format(new Date(item.created_at))}</small></article>) : <p className="notification-empty">اعلان تازه‌ای نداری.</p>}</div>
        <button className="button button-secondary dialog-close" onClick={() => setNotificationsOpen(false)}><X size={17} /> بستن</button>
      </Dialog>

      <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide} title="دیلو را به صفحهٔ اصلی اضافه کن" description="برای باز کردن دیلو مثل یک اپلیکیشن، این مراحل را انجام بده.">
        <div className="install-steps"><p><span>۱</span> دکمهٔ اشتراک‌گذاری <span className="share-glyph" aria-label="اشتراک‌گذاری">↑</span> را در نوار مرورگر بزن.</p><p><span>۲</span> گزینهٔ «افزودن به صفحهٔ اصلی» را انتخاب کن.</p><p><span>۳</span> روی «افزودن» بزن تا آیکون دیلو به صفحه‌ات اضافه شود.</p></div>
        <button className="button button-secondary dialog-close" onClick={() => setShowIOSGuide(false)}><X size={17} /> فهمیدم</button>
      </Dialog>
    </div>
  )
}
