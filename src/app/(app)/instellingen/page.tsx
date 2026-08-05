import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'

import { aiEnabled } from '@/app/actions/ai'
import { InvitePanel } from '@/components/settings/InvitePanel'
import { MembersPanel } from '@/components/settings/MembersPanel'
import { SystemPanel } from '@/components/settings/SystemPanel'
import { getViewer } from '@/lib/auth'
import { whenLabel } from '@/lib/design'
import { getMembers, getSourceStats } from '@/lib/queries'

export const metadata: Metadata = {
  title: 'Instellingen',
}

export default async function InstellingenPage() {
  const viewer = await getViewer()
  if (!viewer) redirect('/inloggen')

  const [members, sources, ai] = await Promise.all([
    getMembers(viewer.household.id),
    getSourceStats(viewer.household.id),
    aiEnabled(),
  ])

  // Only presence, never a value.
  const mail = Boolean(process.env.RESEND_API_KEY)
  const worker = Boolean(process.env.WORKER_URL?.trim()) || sources.lastRunAt !== null

  const unlinked = members
    .filter((member) => !member.hasLogin)
    .map((member) => ({ id: member.personId, name: member.name, color: member.color }))

  return (
    <main style={{ maxWidth: 1000, margin: '0 auto', padding: '64px 44px 120px' }}>
      <header>
        <div
          className="font-mono uppercase text-amber"
          style={{ fontSize: 11, letterSpacing: '0.14em', lineHeight: 1 }}
        >
          Instellingen
        </div>

        <h1
          className="m-0 mt-[16px] font-display text-ink"
          style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-0.035em', lineHeight: 1.05 }}
        >
          Wie werkt er mee
        </h1>

        <p
          className="m-0 mt-[14px] text-mute"
          style={{ fontSize: 14.5, lineHeight: 1.6, maxWidth: 560 }}
        >
          Hier staan de mensen die aan dit plan werken, de uitnodigingen die je verstuurt en wat er
          aan techniek aan staat.
        </p>
      </header>

      <div className="mt-[48px] flex flex-col" style={{ gap: 48 }}>
        <Section title="Personen">
          <MembersPanel members={members} />
        </Section>

        <Section title="Iemand uitnodigen">
          <InvitePanel people={unlinked} />
        </Section>

        <Section title="Wat er aan staat">
          <SystemPanel
            ai={ai}
            mail={mail}
            worker={worker}
            lastRunLabel={sources.lastRunAt ? whenLabel(sources.lastRunAt) : null}
          />
        </Section>
      </div>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2
        className="m-0 font-mono uppercase"
        style={{ fontSize: 10.5, letterSpacing: '0.14em', lineHeight: 1, color: '#6f7276' }}
      >
        {title}
      </h2>
      <div className="mt-[18px]">{children}</div>
    </section>
  )
}
