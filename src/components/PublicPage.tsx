import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { AppFooter } from './AppFooter'

export function PublicPage({
  children,
}: {
  children: React.ReactNode
  /** Kept so existing pages can keep passing the previous width flag. */
  wide?: boolean
}) {
  const { user } = useApp()
  const backTo = user?.role === 'super_admin' ? '/admin' : user ? '/' : '/login'

  return (
    <div
      className="flex min-h-dvh w-full flex-col px-4 py-8 sm:px-6 sm:py-10"
    >
      <Link
        to={backTo}
        className="mb-5 inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-deep"
      >
        <ArrowRight className="size-4" aria-hidden />
        חזרה
      </Link>
      <div className="flex-1">{children}</div>
      <AppFooter className="mt-10" />
    </div>
  )
}
