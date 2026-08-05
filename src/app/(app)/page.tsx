import { redirect } from 'next/navigation'

import { Cockpit } from '@/components/cockpit/Cockpit'
import { aiEnabled } from '@/app/actions/ai'
import { getViewer } from '@/lib/auth'
import { buildTimeline, getPlan, planStats } from '@/lib/queries'

export default async function CockpitPage() {
  const viewer = await getViewer()
  if (!viewer) redirect('/inloggen')

  const plan = await getPlan(viewer.household.id)
  const stats = planStats(plan)
  const timeline = buildTimeline(plan)
  const ai = await aiEnabled()

  return (
    <Cockpit
      plan={plan}
      stats={stats}
      timeline={timeline}
      aiEnabled={ai}
      viewerPersonId={viewer.personId}
    />
  )
}
