import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { aiEnabled } from '@/app/actions/ai'
import { SourcesView } from '@/components/bronnen/SourcesView'
import { getViewer } from '@/lib/auth'
import { getAlerts, getMonitors, getPlan, getSourceStats } from '@/lib/queries'

export const metadata: Metadata = {
  title: 'Bronnen',
  description: 'De pagina’s die worden gelezen, wat eruit kwam en wat er veranderde.',
}

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function BronnenPage({ searchParams }: PageProps) {
  const viewer = await getViewer()
  if (!viewer) redirect('/inloggen')

  const [params, monitors, alerts, stats, plan, ai] = await Promise.all([
    searchParams,
    getMonitors(viewer.household.id),
    getAlerts(viewer.household.id),
    getSourceStats(viewer.household.id),
    getPlan(viewer.household.id),
    aiEnabled(),
  ])

  // Zo kan de cockpit hierheen linken met een zoekterm al ingevuld.
  const raw = params.q
  const initialQuery = typeof raw === 'string' ? raw.slice(0, 300) : ''

  return (
    <SourcesView
      monitors={monitors}
      alerts={alerts}
      stats={stats}
      plan={plan}
      aiOn={ai}
      personId={viewer.personId}
      initialQuery={initialQuery}
    />
  )
}
