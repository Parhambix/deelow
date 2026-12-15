import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AppShell } from './layouts/AppShell'
import { EventsPage } from './features/events/EventsPage'
import { LikesPage } from './features/likes/LikesPage'
import { ConversationsPage } from './features/chat/ConversationsPage'
import { ProfilePage } from './features/profile/ProfilePage'
import { PublicProfilePage } from './features/profile/PublicProfilePage'
import { AdminPage } from './features/admin/AdminPage'
import { AuthPage } from './features/auth/AuthPage'
import { OnboardingPage } from './features/auth/OnboardingPage'

export const router = createBrowserRouter([
  { path: '/admin', element: <AdminPage /> },
  { path: '/login', element: <AuthPage mode="login" /> },
  { path: '/register', element: <AuthPage mode="register" /> },
  { path: '/onboarding', element: <OnboardingPage /> },
  { path: '/', element: <Navigate to="/app/events" replace /> },
  {
    path: '/app',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="events" replace /> },
      { path: 'events', element: <EventsPage /> },
      { path: 'likes', element: <LikesPage /> },
      { path: 'conversations', element: <ConversationsPage /> },
      { path: 'me', element: <ProfilePage /> },
      { path: 'profiles/:userId', element: <PublicProfilePage /> },
    ],
  },
  { path: '*', element: <Navigate to="/app/events" replace /> },
])
