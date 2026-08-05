import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { loginAction } from '@/app/actions/auth'
import { Field, Input } from '@/components/ui/Field'
import { getViewer } from '@/lib/auth'
import { safeNextPath } from '@/lib/validation/auth'
import { AuthForm } from '../AuthForm'

export const metadata: Metadata = {
  title: 'Inloggen',
  description: 'Log in op je StudiePad.',
}

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function InloggenPage({ searchParams }: Props) {
  // Checked here rather than in middleware, because only this side can tell a
  // live session from a cookie whose row is long gone.
  if (await getViewer()) redirect('/')

  const sp = await searchParams
  const raw = Array.isArray(sp.next) ? sp.next[0] : sp.next
  // The value comes straight from the URL, so it is checked before it is put in
  // a hidden field. The action checks it a second time.
  const next = safeNextPath(raw)
  const signupOpen = (process.env.ALLOW_SIGNUP ?? 'true') !== 'false'

  return (
    <AuthForm
      action={loginAction}
      title="Inloggen"
      description="Vul je e-mailadres en wachtwoord in."
      submitLabel="Inloggen"
      footer={
        signupOpen ? (
          <>
            Nog geen account?{' '}
            <Link href="/registreren" className="text-amber">
              Maak er een aan
            </Link>
            .
          </>
        ) : (
          <>Nog geen account? Vraag de eigenaar van het plan om een uitnodiging.</>
        )
      }
    >
      <input type="hidden" name="next" value={next} />
      <Field label="E-mailadres">
        <Input
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="jij@voorbeeld.nl"
        />
      </Field>
      <Field label="Wachtwoord">
        <Input name="password" type="password" required autoComplete="current-password" />
      </Field>
    </AuthForm>
  )
}
