import { NextResponse } from 'next/server'

import { sql } from '@/db'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Railway hits this after every deploy. Keep it cheap and honest. */
export async function GET() {
  try {
    await sql`select 1`
    return NextResponse.json({ ok: true, db: true })
  } catch (err) {
    console.error('[health] database niet bereikbaar:', err)
    return NextResponse.json({ ok: false, db: false }, { status: 503 })
  }
}
