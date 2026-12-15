import { Languages, MapPin, Sparkles, Target, UserRound } from 'lucide-react'
import { labelForInterest } from '../auth/interestCatalog'
import './profile-organizer.css'
import './profile-gallery.css'

type ShowcasePhoto = { id: string; slot: number; image_url: string }
export type ShowcaseProfile = { id?: string; display_name: string | null; age: number; city: string | null; bio: string | null; gender: string | null; role?: 'user' | 'admin' | undefined; match_preferences: string[]; relationship_intents: string[]; interests: string[]; languages: string[] }

const genderLabel: Record<string, string> = { female: 'دختر', male: 'پسر' }
const goalLabel: Record<string, string> = { serious_relationship: 'رابطه جدی', meet_people: 'آشنایی و ملاقات افراد جدید', friendship: 'دوستی', not_sure: 'هنوز مطمئن نیستم' }
const languageLabel: Record<string, string> = { fa: 'فارسی', en: 'انگلیسی', fr: 'فرانسوی', other: 'زبان دیگر' }

export function ProfileShowcase({ profile, photos, getPhotoUrl }: { profile: ShowcaseProfile; photos: ShowcasePhoto[]; getPhotoUrl: (photo: ShowcasePhoto) => string }) {
  const ordered = [...photos].sort((a, b) => a.slot - b.slot)
  const mainPhoto = ordered[0]
  const goals = profile.relationship_intents.length ? profile.relationship_intents : []
  const extraPhoto = (index: number) => ordered[index] ? <figure className="profile-inline-photo">
    <img src={getPhotoUrl(ordered[index])} alt={'عکس پروفایل ' + (index + 1)} loading="lazy" decoding="async" />
  </figure> : null
  return <div className="profile-showcase">
    <article className="profile-showcase-card">
      <div className="profile-showcase-hero">
        {mainPhoto ? <img className="profile-showcase-main-image" src={getPhotoUrl(mainPhoto)} alt={'عکس اصلی ' + (profile.display_name ?? '')} /> : <div className="profile-showcase-empty"><UserRound size={52} /><span>عکس تأییدشده‌ای برای نمایش نیست</span></div>}
        <div className="profile-showcase-overlay"><div className="profile-showcase-heading"><h2>{profile.display_name || 'بدون نام'}</h2><strong>{profile.age}</strong></div><div className="profile-showcase-subline"><span><MapPin size={14} />{profile.city || 'شهر ثبت نشده'}</span><span>{profile.gender ? (genderLabel[profile.gender] ?? profile.gender) : 'جنسیت ثبت نشده'}</span>{profile.role === 'admin' && <span className="profile-organizer-tag">برگزارکننده</span>}</div></div>
      </div>
      <div className="profile-showcase-content">
        <section className="profile-showcase-section profile-goals"><h3><Target size={16} />هدف رابطه</h3>{goals.length ? <div className="profile-showcase-chips">{goals.map((goal) => <span className="profile-goal-chip" key={goal}>{goalLabel[goal] ?? goal}</span>)}</div> : <p className="profile-showcase-muted">هنوز هدف رابطه‌ای انتخاب نشده است.</p>}</section>
        {extraPhoto(1)}
        <section className="profile-showcase-section profile-bio"><h3>درباره من</h3><p>{profile.bio || 'هنوز بیویی نوشته نشده است.'}</p></section>
        {extraPhoto(2)}
        <section className="profile-showcase-section"><h3><Sparkles size={16} />علایق من</h3>{profile.interests.length ? <div className="profile-showcase-chips">{profile.interests.map((interest) => <span className="profile-interest-chip" key={interest}>{labelForInterest(interest)}</span>)}</div> : <p className="profile-showcase-muted">هنوز علاقه‌ای ثبت نشده است.</p>}</section>
        {extraPhoto(3)}
        <section className="profile-showcase-section profile-facts"><h3>اطلاعات بیشتر</h3><div className="profile-facts-grid"><div><span>جنسیت</span><strong>{profile.gender ? (genderLabel[profile.gender] ?? profile.gender) : 'ثبت نشده'}</strong></div><div><span>شهر</span><strong>{profile.city || 'ثبت نشده'}</strong></div><div><span>آشنایی با</span><strong>{profile.match_preferences.length ? profile.match_preferences.map((gender) => genderLabel[gender] ?? gender).join('، ') : 'ثبت نشده'}</strong></div></div></section>
        <section className="profile-showcase-section"><h3><Languages size={16} />زبان‌هایی که می‌دانم</h3>{profile.languages.length ? <div className="profile-showcase-chips">{profile.languages.map((language) => <span className="profile-language-chip" key={language}>{languageLabel[language] ?? language}</span>)}</div> : <p className="profile-showcase-muted">هنوز زبانی ثبت نشده است.</p>}</section>
      </div>
    </article>
  </div>
}
