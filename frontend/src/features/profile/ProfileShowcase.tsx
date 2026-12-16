import { Languages, MapPin, Sparkles, Target, UserRound } from 'lucide-react'
import { labelForInterest } from '../auth/interestCatalog'
import './profile-organizer.css'
import './profile-gallery.css'

type ShowcasePhoto = { id: string; slot: number; image_url: string }
export type ShowcaseProfile = {
  id?: string
  display_name: string | null
  age: number
  city: string | null
  bio: string | null
  gender: string | null
  role?: 'user' | 'admin' | undefined
  match_preferences: string[]
  relationship_intents: string[]
  interests: string[]
  languages: string[]
}

const genderLabel: Record<string, string> = { female: 'دختر', male: 'پسر' }
const goalLabel: Record<string, string> = {
  serious_relationship: 'رابطه جدی', meet_people: 'آشنایی و ملاقات با افراد جدید',
  friendship: 'دوستی', not_sure: 'هنوز مطمئن نیستم',
}
const languageLabel: Record<string, string> = { fa: 'فارسی', en: 'انگلیسی', fr: 'فرانسوی', other: 'زبان دیگر' }

export function ProfileShowcase({ profile, photos, getPhotoUrl }: {
  profile: ShowcaseProfile
  photos: ShowcasePhoto[]
  getPhotoUrl: (photo: ShowcasePhoto) => string
}) {
  const ordered = [...photos].sort((a, b) => a.slot - b.slot)
  const mainPhoto = ordered.find((photo) => photo.slot === 1)
  const extraPhotos = ordered.filter((photo) => photo.slot !== 1)
  const extraPhoto = (index: number) => {
    const photo = extraPhotos[index]
    return photo ? <figure className="profile-inline-photo" key={photo.id}>
      <img src={getPhotoUrl(photo)} alt={'عکس پروفایل ' + photo.slot.toLocaleString('fa-IR')} loading="lazy" decoding="async" />
    </figure> : null
  }
  return <div className="profile-showcase">
    <article className="profile-showcase-card">
      <div className="profile-showcase-hero">
        {mainPhoto ? <img className="profile-showcase-main-image" src={getPhotoUrl(mainPhoto)} alt={'عکس اصلی ' + (profile.display_name ?? '')} />
          : <div className="profile-showcase-empty"><UserRound size={52} /><span>عکس اصلی در دسترس نیست</span></div>}
        <div className="profile-showcase-overlay">
          <div className="profile-showcase-heading"><h2>{profile.display_name || 'کاربر دیلو'}</h2><strong>{profile.age}</strong></div>
          <div className="profile-showcase-subline">
            <span><MapPin size={14} />{profile.city || 'شهر ثبت نشده'}</span>
            <span>{profile.gender ? (genderLabel[profile.gender] ?? profile.gender) : 'جنسیت ثبت نشده'}</span>
            {profile.role === 'admin' && <span className="profile-organizer-tag">برگزار کننده</span>}
          </div>
        </div>
      </div>
      <div className="profile-showcase-content">
        <section className="profile-showcase-section profile-goals">
          <h3><Target size={16} />اهداف رابطه</h3>
          {profile.relationship_intents.length ? <div className="profile-showcase-chips">
            {profile.relationship_intents.map((goal) => <span className="profile-goal-chip" key={goal}>{goalLabel[goal] ?? goal}</span>)}
          </div> : <p className="profile-showcase-muted">هدف رابطه ثبت نشده است.</p>}
        </section>
        {extraPhoto(0)}
        <section className="profile-showcase-section profile-bio">
          <h3>درباره من</h3><p>{profile.bio || 'بیوگرافی هنوز ثبت نشده است.'}</p>
        </section>
        {extraPhoto(1)}
        <section className="profile-showcase-section">
          <h3><Sparkles size={16} />علایق من</h3>
          {profile.interests.length ? <div className="profile-showcase-chips">
            {profile.interests.map((interest) => <span className="profile-interest-chip" key={interest}>{labelForInterest(interest)}</span>)}
          </div> : <p className="profile-showcase-muted">علاقه‌ای هنوز ثبت نشده است.</p>}
        </section>
        {extraPhoto(2)}
        <section className="profile-showcase-section profile-facts">
          <h3>مشخصات کلی</h3>
          <div className="profile-facts-grid">
            <div><span>جنسیت</span><strong>{profile.gender ? (genderLabel[profile.gender] ?? profile.gender) : 'ثبت نشده'}</strong></div>
            <div><span>شهر</span><strong>{profile.city || 'ثبت نشده'}</strong></div>
          </div>
        </section>
        {extraPhoto(3)}
        <section className="profile-showcase-section">
          <h3><Languages size={16} />زبان‌هایی که صحبت می‌کنم</h3>
          {profile.languages.length ? <div className="profile-showcase-chips">
            {profile.languages.map((language) => <span className="profile-language-chip" key={language}>{languageLabel[language] ?? language}</span>)}
          </div> : <p className="profile-showcase-muted">زبانی هنوز ثبت نشده است.</p>}
        </section>
        {extraPhoto(4)}
        <section className="profile-showcase-section">
          <h3>ترجیح آشنایی</h3>
          <p className="profile-showcase-muted">{profile.match_preferences.length
            ? profile.match_preferences.map((gender) => genderLabel[gender] ?? gender).join('، ') : 'ثبت نشده'}</p>
        </section>
      </div>
    </article>
  </div>
}
