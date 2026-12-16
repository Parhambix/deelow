import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ProfileShowcase } from '../features/profile/ProfileShowcase'

afterEach(cleanup)

it('places additional photos between sections without gallery controls', () => {
  const photos = [1, 2, 3, 4, 5, 6].map((slot) => ({ id: String(slot), slot, image_url: '/photo/' + slot }))
  render(<ProfileShowcase photos={photos} getPhotoUrl={(photo) => photo.image_url} profile={{
    display_name: 'آوا', age: 26, city: 'تهران', bio: 'درباره من',
    gender: 'female', match_preferences: ['male'], relationship_intents: ['friendship'],
    interests: [], languages: ['fa'],
  }} />)
  const goals = screen.getByRole('heading', { name: 'اهداف رابطه' })
  const second = screen.getByRole('img', { name: 'عکس پروفایل ۲' })
  const bio = screen.getByRole('heading', { name: 'درباره من' })
  expect(goals.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(second.compareDocumentPosition(bio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole('img')).toHaveLength(6)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
