export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg className={`brand-mark ${className}`} viewBox="0 0 52 32" role="img" aria-label="نشان اتصال دیلو">
      <path d="M25.9 16.1c-2.7-4-5.8-7-9.5-7-4.1 0-7 3-7 7s2.9 7 7 7c3.7 0 6.8-3 9.5-7Zm0 0c2.7 4 5.8 7 9.5 7 4.1 0 7-3 7-7s-2.9-7-7-7c-3.7 0-6.8 3-9.5 7Z" fill="none" stroke="currentColor" strokeWidth="5.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.3 16h27.4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
