import { NextResponse, type NextRequest } from 'next/server'

/**
 * The cookie name is repeated here on purpose. Middleware runs on the edge
 * runtime and @/lib/auth pulls in node:crypto plus the database client, so it
 * cannot be imported. Keep this in sync with SESSION_COOKIE.
 */
const SESSION_COOKIE = 'sp_session'

/** Reachable without a session. */
const AUTH_PAGES = new Set(['/inloggen', '/registreren'])
const PUBLIC_PREFIXES = ['/uitnodiging', '/api/auth', '/api/health']

export function middleware(req: NextRequest): NextResponse {
  const { pathname, search } = req.nextUrl

  // Presence only. Whether the session is real is decided by getViewer on the
  // server, where the database is available.
  const hasCookie = req.cookies.has(SESSION_COOKIE)

  const isAuthPage = AUTH_PAGES.has(pathname)
  const isPublic = isAuthPage || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  // A visitor who already has a session is sent away from the login and signup
  // pages by those pages themselves, not here. Middleware cannot reach the
  // database, so it cannot tell a live cookie from a dead one, and bouncing on
  // presence alone locks anyone with a stale cookie out of logging back in.

  if (!hasCookie && !isPublic) {
    const url = new URL('/inloggen', req.url)
    url.searchParams.set('next', `${pathname}${search}`)
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

export const config = {
  // Everything except the Next internals, the icon and anything with a file
  // extension.
  matcher: ['/((?!_next|favicon\\.ico|.*\\.[^/]+$).*)'],
}
