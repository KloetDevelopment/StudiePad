import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { registerAction } from '@/app/actions/auth'
import { Field, Input } from '@/components/ui/Field'
import { getViewer } from '@/lib/auth'
import { AuthForm } from '../AuthForm'

export const metadata: Metadata = {
  title: 'Account aanmaken',
  description: 'Begin een nieuw plan op StudiePad.',
}

export default async function RegistrerenPage() {
  if (await getViewer()) redirect('/')

  // Deze app draait voor een huishouden. Staat de vlag op false, dan komt
  // niemand er nog bij zonder uitnodiging.
  const signupOpen = (process.env.ALLOW_SIGNUP ?? 'true') !== 'false'

  if (!signupOpen) {
    return (
      <div className="border border-edge bg-panel">
        <div className="border-b border-edge px-6 py-5">
          <h1 className="font-display text-ink" style={{ fontSize: 19, letterSpacing: '-0.02em' }}>
            Aanmelden staat uit
          </h1>
        </div>
        <div className="px-6 py-6 text-mute" style={{ fontSize: 13, lineHeight: 1.6 }}>
          <p>
            Nieuwe accounts staan uit. Vraag om een uitnodiging bij degene die het plan beheert. Je
            krijgt dan een link waarmee je zelf een wachtwoord kiest.
          </p>
        </div>
        <div className="border-t border-edge px-6 py-4" style={{ fontSize: 13 }}>
          <Link href="/inloggen" className="text-amber">
            Terug naar inloggen
          </Link>
        </div>
      </div>
    )
  }

  return (
    <AuthForm
      action={registerAction}
      title="Account aanmaken"
      description="Je begint met een leeg plan. Anderen nodig je later uit."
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
      <Field label="Je naam">
        <Input name="name" type="text" required autoComplete="name" placeholder="Ron" />
      </Field>
      <Field label="E-mailadres">
        <Input
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="jij@voorbeeld.nl"
        />
      </Field>
      <Field label="Wachtwoord" hint="Minstens tien tekens. Een korte zin werkt goed.">
        <Input name="password" type="password" required autoComplete="new-password" />
      </Field>
      <Field label="Hoe noem je dit plan?" hint="Je kunt dit later nog veranderen.">
        <Input
          name="householdName"
          type="text"
          required
          autoComplete="off"
          placeholder="Bouwplan"
        />
      </Field>
    </AuthForm>
  )
}
