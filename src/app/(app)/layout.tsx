import { redirect } from 'next/navigation'

import { Header } from '@/components/chrome/Header'
import { LogoutButton } from '@/components/chrome/LogoutButton'
import { getViewer } from '@/lib/auth'
import { getPlan, getSourceStats, planStats } from '@/lib/queries'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer()
  if (!viewer) redirect('/inloggen')

  const [plan, sources] = await Promise.all([
    getPlan(viewer.household.id),
    getSourceStats(viewer.household.id),
  ])
  const stats = planStats(plan)

  const meta = [
    `${stats.goalCount} ${stats.goalCount === 1 ? 'DOEL' : 'DOELEN'}`,
    `${stats.requirementCount} ${stats.requirementCount === 1 ? 'EIS' : 'EISEN'}`,
    `${stats.peopleCount} ${stats.peopleCount === 1 ? 'PERSOON' : 'PERSONEN'}`,
  ].join(' · ')

  return (
    <div className="min-h-screen">
      <Header
        householdName={viewer.household.name}
        meta={meta}
        openAlerts={sources.openAlerts}
        userName={viewer.user.name}
      >
        <LogoutButton />
      </Header>
      {children}
    </div>
  )
}
