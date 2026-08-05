'use client'

import { useTransition } from 'react'

import { logoutAction } from '@/app/actions/auth'

export function LogoutButton() {
  const [pending, start] = useTransition()

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => void logoutAction())}
      className="px-3 py-2 font-mono text-[11px] tracking-[0.08em] text-mute-3 transition-colors duration-200 hover:text-ink disabled:opacity-50"
    >
      {pending ? 'BEZIG' : 'UITLOGGEN'}
    </button>
  )
}
