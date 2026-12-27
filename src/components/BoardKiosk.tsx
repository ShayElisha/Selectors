import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Ltr } from './ui'

export type BoardKioskHandle = {
  enter: () => Promise<void>
  exit: () => Promise<void>
  active: boolean
}

function formatKioskClock(date: Date): string {
  return date.toLocaleTimeString('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

async function requestElementFullscreen(el: HTMLElement) {
  const anyEl = el as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void
  }
  if (typeof el.requestFullscreen === 'function') {
    await el.requestFullscreen()
    return
  }
  if (typeof anyEl.webkitRequestFullscreen === 'function') {
    await anyEl.webkitRequestFullscreen()
  }
}

async function exitDocumentFullscreen() {
  const doc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void
    webkitFullscreenElement?: Element | null
  }
  if (document.fullscreenElement && document.exitFullscreen) {
    await document.exitFullscreen()
    return
  }
  if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
    await doc.webkitExitFullscreen()
  }
}

export const BoardKiosk = forwardRef<
  BoardKioskHandle,
  {
    title: string
    subtitle?: ReactNode
    /** Normal page content (table / cards). Hidden while kiosk is active if `canvas` is set. */
    children: ReactNode
    /** Kiosk-only gate board. When set, replaces children in immersive mode. */
    canvas?: ReactNode
    className?: string
  }
>(function BoardKiosk(
  { title, subtitle, children, canvas, className = '' },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  const [clock, setClock] = useState(() => formatKioskClock(new Date()))

  const enter = useCallback(async () => {
    // The active overlay is portaled to <body> (see render below), so the
    // fullscreen request runs in the active effect once that node exists.
    setActive(true)
  }, [])

  const exit = useCallback(async () => {
    setActive(false)
    try {
      await exitDocumentFullscreen()
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const tick = () => setClock(formatKioskClock(new Date()))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [active])

  useEffect(() => {
    if (!active) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.classList.add('kiosk-immersive')
    const root = rootRef.current
    if (root) {
      // Best-effort: many phones block Fullscreen API; immersive CSS still works.
      requestElementFullscreen(root).catch(() => {
        /* overlay mode is enough on mobile */
      })
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void exit()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.documentElement.classList.remove('kiosk-immersive')
      window.removeEventListener('keydown', onKey)
    }
  }, [active, exit])

  useImperativeHandle(
    ref,
    () => ({
      enter,
      exit,
      active,
    }),
    [active, enter, exit],
  )

  const content = (
    <div
      ref={rootRef}
      className={`board-kiosk ${active ? 'board-kiosk--active' : ''} ${
        canvas ? 'board-kiosk--has-canvas' : ''
      } ${className}`.trim()}
      aria-modal={active || undefined}
      role={active ? 'dialog' : undefined}
      aria-label={active ? 'מסך קיוסק' : undefined}
    >
      <div className="board-kiosk__chrome">
        <div className="min-w-0">
          <p className="board-kiosk__eyebrow">לוח שער חי</p>
          <h2 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {title}
          </h2>
          {subtitle ? (
            <div className="mt-1 text-base text-ink-soft sm:text-lg">{subtitle}</div>
          ) : null}
        </div>
        <p className="board-kiosk__clock font-display text-3xl font-bold tabular-nums text-brand sm:text-4xl">
          <Ltr>{clock}</Ltr>
        </p>
        <button
          type="button"
          onClick={() => void exit()}
          className="board-kiosk__exit ui-btn ui-btn-secondary gap-2"
        >
          <Minimize2 className="size-4" aria-hidden />
          יציאה
        </button>
      </div>

      <div className="board-kiosk__body board-kiosk__desktop">{children}</div>
      {canvas ? <div className="board-kiosk__canvas">{canvas}</div> : null}
    </div>
  )

  // While active, render at <body> level: a fixed overlay nested inside the
  // scrolled page can end up offset under the sticky navbar / bottom nav on
  // mobile Safari, with the top cut off and no way to scroll the cards.
  return active ? createPortal(content, document.body) : content
})

export function BoardKioskEnterButton({
  onClick,
  disabled,
}: {
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="ui-btn ui-btn-secondary gap-2 no-print disabled:opacity-40"
      title="הצגת הלוח במסך מלא לקיוסק, טלוויזיה או טלפון ברוחב"
    >
      <Maximize2 className="size-4" aria-hidden />
      מסך קיוסק
    </button>
  )
}
