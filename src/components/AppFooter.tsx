import { Link } from 'react-router-dom'

import { BrandMark } from './BrandMark'
import { useApp } from '../context/AppContext'

const YEAR = new Date().getFullYear()

const FOOTER_LINKS = [
  { to: '/privacy', label: 'מדיניות שימוש ופרטיות' },
  { to: '/help', label: 'עזרה' },
  { to: '/report', label: 'דיווח תקלה' },
] as const

export function AppFooter({ className = '' }: { className?: string }) {
  const { user } = useApp()
  const area =
    user?.module === 'inspectors'
      ? 'עמדות בודקים'
      : user?.module === 'selectors'
        ? 'עמדות סלקטורים'
        : user?.module === 'security'
          ? 'עמדות מאבטחים'
          : 'שיבוץ'
  return (
    <footer
      className={`relative z-10 mt-auto border-t border-line/70 py-4 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-soft">
        <div className="flex items-center gap-2">
          <BrandMark className="size-5" />
          <span className="font-medium text-ink-soft">
            שיבוצון · {area} · {YEAR}
          </span>
        </div>
        <nav className="flex flex-wrap items-center gap-3" aria-label="קישורים">
          {FOOTER_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="text-xs font-medium text-ink-soft transition hover:text-brand"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}
