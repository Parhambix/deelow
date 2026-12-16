import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhotoPicker } from '../features/auth/PhotoPicker'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../services/auth', () => ({ authRequest: request, authApiUrl: (path: string) => path }))
vi.mock('../services/profilePhoto', () => ({
  prepareProfilePhoto: async (file: File) => file,
  profilePhotoFilename: (_file: Blob, slot: number) => 'photo-' + slot + '.jpg',
}))

beforeEach(() => { request.mockReset() })
afterEach(cleanup)

describe('photo picker', () => {
  it('uploads multiple initial photos into separate slots', async () => {
    request.mockResolvedValueOnce({ photos: [] })
    request.mockImplementation(async (path: string) => {
      const slot = Number(new URLSearchParams(path.split('?')[1]).get('slot'))
      return { id: String(slot), slot, image_url: '/photo/' + slot }
    })
    const primary = vi.fn()
    const { container } = render(<PhotoPicker onPrimaryChange={primary} onBusyChange={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'افزودن عکس اصلی' })).toBeEnabled())
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!
    fireEvent.change(input, { target: { files: [
      new File(['first'], 'first.jpg', { type: 'image/jpeg' }),
      new File(['second'], 'second.jpg', { type: 'image/jpeg' }),
    ] } })
    await waitFor(() => expect(request).toHaveBeenCalledWith('/profile-photos?slot=2', expect.objectContaining({ method: 'POST' })))
    expect(request).toHaveBeenCalledWith('/profile-photos?slot=1', expect.objectContaining({ method: 'POST' }))
    expect(primary).toHaveBeenCalledWith(true)
  })

  it('uses the reorder API to change the primary photo', async () => {
    const photos = [
      { id: 'a', slot: 1, image_url: '/a' },
      { id: 'b', slot: 2, image_url: '/b' },
    ]
    request.mockResolvedValueOnce({ photos }).mockResolvedValueOnce({
      photos: [{ ...photos[1], slot: 1 }, { ...photos[0], slot: 2 }],
    })
    render(<PhotoPicker onPrimaryChange={vi.fn()} onBusyChange={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'تغییر عکس ۱' })).toBeEnabled())
    fireEvent.click(screen.getByText('مرتب‌سازی با دکمه‌ها'))
    fireEvent.change(screen.getByLabelText('به جایگاه'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'جابه‌جایی' }))
    await waitFor(() => expect(request).toHaveBeenCalledWith('/profile-photos/reorder', {
      method: 'POST', body: JSON.stringify({ from_slot: 1, to_slot: 2 }),
    }))
  })
})
