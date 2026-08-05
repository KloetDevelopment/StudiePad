import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { eq } from 'drizzle-orm'

import { acceptInviteAction } from '@/app/actions/auth'
import { Field, Input } from '@/components/ui/Field'
import { db } from '@/db'
import { households, invites, users } from '@/db/schema'
import { hashToken } from '@/lib/auth'
import { AuthForm } from '../../AuthForm'

export const metadata: Metadata = {
  title: 'Uitnodiging',
  description: 'Neem een uitnodiging voor een StudiePad aan.',
}

type Props = { params: Promise<{ token: string }> }

export default async function UitnodigingPage({ params }: Props) {
  const { token } = await params

  const [row] = await db
    .select({
      invite: invites,
      householdName: households.name,
      inviterName: users.name,
    })
    .from(invites)
    .innerJoin(households, eq(households.id, invites.householdId))
    .leftJoin(users, eq(users.id, invites.invitedByUserId))
    // Next has already decoded the segment, so this is the same string the
    // accept action receives from the hidden field.
    .where(eq(invites.tokenHash, hashToken(token)))
    .limit(1)

  if (!row) {
    return (
      <Notice title="Deze uitnodiging kennen we niet">
        De link klopt niet of hij is ingetrokken. Vraag om een nieuwe.
      </Notice>
    )
  }

  const { invite, householdName, inviterName } = row
  const inviter = inviterName ?? 'Iemand'

  if (invite.acceptedAt) {
    return (
      <Notice title="Deze uitnodiging is al gebruikt">
        Er staat al een account op {invite.email}. Log daarmee in.
      </Notice>
    )
  }

  if (invite.expiresAt.getTime() < Date.now()) {
    return (
      <Notice title="Deze uitnodiging is verlopen">Vraag om een nieuwe. Die werkt zeven dagen.</Notice>
    )
  }

  return (
    <AuthForm
      action={acceptInviteAction}
      title="Account aanmaken"
      description={`${inviter} nodigt je uit voor ${householdName}. Kies een naam en een wachtwoord.`}
      submitLabel="Account aanmaken"
      footer={
        <>
          Heb je al een account?{' '}
          <Link href="/inloggen" className="text-amber">
            Inloggen
          </Link>
          .
        </>
      }
    >
      <input type="hidden" name="token" value={token} />
      <Field label="E-mailadres" hint="Dit adres staat vast in de uitnodiging.">
        <Input
          name="email"
          type="email"
          defaultValue={invite.email}
          autoComplete="username"
          readOnly
        />
      </Field>
      <Field label="Je naam">
        <Input name="name" type="text" required autoComplete="name" placeholder="Ron" />
      </Field>
      <Field label="Wachtwoord" hint="Minstens tien tekens. Een korte zin werkt goed.">
        <Input name="password" type="password" required autoComplete="new-password" />
      </Field>
    </AuthForm>
  )
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border border-edge bg-panel">
      <div className="border-b border-edge px-6 py-5">
        <h1 className="font-display text-ink" style={{ fontSize: 19, letterSpacing: '-0.02em' }}>
          {title}
        </h1>
      </div>
      <div className="px-6 py-6 text-mute" style={{ fontSize: 13, lineHeight: 1.6 }}>
        {children}
      </div>
      <div className="border-t border-edge px-6 py-4" style={{ fontSize: 13 }}>
        <Link href="/inloggen" className="text-amber">
          Naar inloggen
        </Link>
      </div>
    </div>
  )
}
