'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion } from 'motion/react'

import { PersonModal } from '@/components/modals/PersonModal'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { PALETTE } from '@/lib/design'

/** Mirrors `Member` from the query layer, kept local so this file stays client side. */
export type MemberRow = {
  personId: string
  name: string
  color: string
  email: string | null
  isOwner: boolean
  hasLogin: boolean
}

export type MembersPanelProps = {
  members: MemberRow[]
}

type Editing = { id: string; name: string; color: string } | null

const SPRING = { type: 'spring', stiffness: 380, damping: 32 } as const

/**
 * The people in this household. Adding and editing both run through
 * PersonModal, deleting lives in that modal too.
 */
export function MembersPanel({ members }: MembersPanelProps) {
  const router = useRouter()
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)

  function openFor(member: MemberRow) {
    setEditing({ id: member.personId, name: member.name, color: member.color })
    setOpen(true)
  }

  function openNew() {
    setEditing(null)
    setOpen(true)
  }

  return (
    <div>
      {members.length === 0 ? (
        <p className="m-0 border border-edge bg-panel px-[18px] py-[16px] text-[13px] leading-[1.55] text-mute-3">
          Er staat nog niemand in dit plan.
        </p>
      ) : (
        <ul className="m-0 list-none border border-edge bg-panel p-0">
          {members.map((member, index) => (
            <motion.li
              key={member.personId}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...SPRING, delay: index * 0.025 }}
              className="flex items-center gap-[14px] border-b border-edge px-[18px] py-[14px] last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="block shrink-0"
                style={{ width: 10, height: 10, background: member.color }}
              />

              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold leading-[1.3] text-ink">
                  {member.name}
                </span>
                <span className="mt-[3px] block truncate font-mono text-[11px] leading-[1.4] text-mute-3">
                  {member.hasLogin && member.email ? member.email : 'geen login'}
                </span>
              </span>

              {member.isOwner ? (
                <Chip color={PALETTE.amber} tone="outline">
                  EIGENAAR
                </Chip>
              ) : null}

              <Button
                variant="ghost"
                size="sm"
                aria-label={`${member.name} bewerken`}
                onClick={() => openFor(member)}
              >
                Bewerken
              </Button>
            </motion.li>
          ))}
        </ul>
      )}

      <div className="mt-[16px]">
        <Button variant="primary" size="md" onClick={openNew}>
          Persoon toevoegen
        </Button>
      </div>

      <PersonModal
        open={open}
        onOpenChange={setOpen}
        person={editing}
        onSaved={() => {
          setOpen(false)
          router.refresh()
        }}
      />
    </div>
  )
}

export default MembersPanel
