import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { CourseLibrary, type LibraryCourse } from '@/components/courses/CourseLibrary'
import { getViewer } from '@/lib/auth'
import { getPlan } from '@/lib/queries'

export const metadata: Metadata = {
  title: 'Cursussen',
  description: 'Alle cursussen in het plan, ook de cursussen waar geen eis meer aan hangt.',
}

export default async function CursussenPage() {
  const viewer = await getViewer()
  if (!viewer) redirect('/inloggen')

  const plan = await getPlan(viewer.household.id)

  // Een cursus die nergens harder staat dan "optie" telt niet mee in het bedrag.
  // Een cursus zonder enkele koppeling telt wel, want die kost geld zodra je hem
  // gebruikt.
  const asOption = new Set<string>()
  const asFirm = new Set<string>()
  for (const goal of plan.goals) {
    for (const requirement of goal.requirements) {
      for (const enrollment of requirement.enrollments) {
        if (enrollment.state === 'option') asOption.add(enrollment.course.id)
        else asFirm.add(enrollment.course.id)
      }
    }
  }

  const courses: LibraryCourse[] = plan.courses.map((course) => ({
    ...course,
    optionOnly: asOption.has(course.id) && !asFirm.has(course.id),
  }))

  return <CourseLibrary courses={courses} people={plan.people} />
}
