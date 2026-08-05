'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'motion/react'

const TABS = [
  { href: '/', label: 'Cockpit' },
  { href: '/cursussen', label: 'Cursussen' },
  { href: '/bronnen', label: 'Bronnen' },
  { href: '/instellingen', label: 'Instellingen' },
] as const

export type HeaderProps = {
  householdName: string
  meta: string
  openAlerts: number
  userName: string
  children?: React.ReactNode
}

export function Header({ householdName, meta, openAlerts, userName, children }: HeaderProps) {
  const pathname = usePathname()

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-edge bg-[rgba(8,9,10,0.85)] px-6 backdrop-blur-xl md:px-11">
      <div className="flex min-w-0 items-center gap-4">
        <Link href="/" className="flex items-center gap-4 hover:!text-ink" aria-label="Naar de cockpit">
          <span
            className="h-5 w-5 flex-none bg-amber"
            style={{ boxShadow: '0 0 24px rgba(224,164,88,0.55)' }}
          />
          <span className="truncate text-sm font-semibold tracking-[-0.01em]">{householdName}</span>
        </Link>
        <span className="hidden font-mono text-[11px] tracking-[0.08em] text-mute-3 lg:inline">
          {meta}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <nav className="flex items-center gap-1.5">
          {TABS.map((tab) => {
            const active = tab.href === '/' ? pathname === '/' : pathname.startsWith(tab.href)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className="relative px-3 py-2 text-xs font-medium transition-colors duration-200 hover:!text-ink md:px-[15px]"
                style={{ color: active ? '#e8e6e3' : '#8b8f94' }}
              >
                {active && (
                  <motion.span
                    layoutId="tab-pill"
                    className="absolute inset-0 border border-edge-3 bg-chip"
                    transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.7 }}
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
                {tab.href === '/bronnen' && openAlerts > 0 && (
                  <span className="relative z-10 ml-2 inline-block h-1.5 w-1.5 bg-rust align-middle" />
                )}
              </Link>
            )
          })}
        </nav>
        <span className="mx-2 hidden h-5 w-px bg-edge-2 sm:block" />
        <span className="hidden font-mono text-[11px] tracking-[0.08em] text-mute-3 sm:inline">
          {userName.toUpperCase()}
        </span>
        {children}
      </div>
    </header>
  )
}
