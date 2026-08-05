import type { ReactNode } from 'react'

/**
 * The chrome around inloggen, registreren en uitnodiging. The root layout owns
 * html, body, fonts and providers, so this one only centres a column.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen w-full items-center justify-center px-5 py-14">
      <div className="w-full" style={{ maxWidth: 420 }}>
        <div className="mb-7 flex items-center gap-3">
          <span
            aria-hidden
            className="block bg-amber"
            style={{ width: 20, height: 20, boxShadow: '0 0 24px rgba(224,164,88,0.55)' }}
          />
          <span
            className="font-display text-ink"
            style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}
          >
            StudiePad
          </span>
        </div>

        {children}

        <p
          className="mt-7 font-mono uppercase"
          style={{ fontSize: 11, letterSpacing: '0.14em', color: '#6f7276' }}
        >
          Een plan per huishouden
        </p>
      </div>
    </div>
  )
}
