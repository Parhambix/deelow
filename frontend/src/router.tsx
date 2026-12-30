import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AppShell } from './layouts/AppShell'
import { EventsPage } from './features/events/EventsPage'

function RouteLoading() {
  return <main className="main-content" role="status" dir="rtl">در حال باز کردن دیلو…</main>
}

function RouteError() {
  return <main className="main-content" dir="rtl"><div className="event-error" role="alert">صفحه بارگذاری نشد. اتصال را بررسی کن.</div><button className="button button-secondary" onClick={() => window.location.reload()}>تلاش دوباره</button></main>
}

export const router = createBrowserRouter([
  { path: '/admin', HydrateFallback: RouteLoading, ErrorBoundary: RouteError, lazy: async () => ({ Component: (await import('./features/admin/AdminPage')).AdminPage }) },
  { path: '/login', HydrateFallback: RouteLoading, ErrorBoundary: RouteError, lazy: async () => { const { AuthPage } = await import('./features/auth/AuthPage'); return { Component: () => <AuthPage mode="login" /> } } },
  { path: '/reset-password', HydrateFallback: RouteLoading, ErrorBoundary: RouteError, lazy: async () => ({ Component: (await import('./features/auth/ResetPasswordPage')).ResetPasswordPage }) },
  { path: '/register', HydrateFallback: RouteLoading, ErrorBoundary: RouteError, lazy: async () => { const { AuthPage } = await import('./features/auth/AuthPage'); return { Component: () => <AuthPage mode="register" /> } } },
  { path: '/onboarding', HydrateFallback: RouteLoading, ErrorBoundary: RouteError, lazy: async () => ({ Component: (await import('./features/auth/OnboardingPage')).OnboardingPage }) },
  { path: '/', element: <Navigate to="/app/events" replace /> },
  {
    path: '/app',
    element: <AppShell />,
    HydrateFallback: RouteLoading,
    ErrorBoundary: RouteError,
    children: [
      { index: true, element: <Navigate to="events" replace /> },
      { path: 'events', element: <EventsPage /> },
      { path: 'likes', lazy: async () => ({ Component: (await import('./features/likes/LikesPage')).LikesPage }) },
      { path: 'conversations', lazy: async () => ({ Component: (await import('./features/chat/ConversationsPage')).ConversationsPage }) },
      { path: 'me', lazy: async () => ({ Component: (await import('./features/profile/ProfilePage')).ProfilePage }) },
      { path: 'profiles/:userId', lazy: async () => ({ Component: (await import('./features/profile/PublicProfilePage')).PublicProfilePage }) },
    ],
  },
  { path: '*', element: <Navigate to="/app/events" replace /> },
])
