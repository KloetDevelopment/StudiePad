'use client'

/**
 * The React entry point for the cockpit timeline. Safe to render from a server
 * page: the canvas only ever loads in the browser, and a missing WebGL context
 * degrades to a line of text instead of a blank screen.
 */

import dynamic from 'next/dynamic'
import { Component, useEffect, useState, type ReactNode } from 'react'

import type { TimelineProps } from './types'

const SCENE_BG = '#0b0d0e'

const MONO: React.CSSProperties = {
  fontFamily: 'var(--font-jetbrains, ui-monospace), ui-monospace, monospace',
  fontSize: 10,
  letterSpacing: '0.18em',
  textTransform: 'uppercase',
}

/* -------------------------------------------------------------- fallback -- */

function Placeholder({ text }: { text: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: SCENE_BG,
        color: '#5d6165',
        ...MONO,
      }}
    >
      {text}
    </div>
  )
}

const TimelineScene = dynamic(() => import('./TimelineScene'), {
  ssr: false,
  loading: () => <Placeholder text="Scene laden" />,
})

/* -------------------------------------------------------------- boundary -- */

type BoundaryProps = { fallback: ReactNode; children: ReactNode }
type BoundaryState = { failed: boolean }

/** A renderer that will not start throws during render, so it needs a boundary. */
class SceneBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/* ------------------------------------------------------------------ webgl -- */

function canDrawWebGL(): boolean {
  try {
    const probe = document.createElement('canvas')
    const ctx =
      probe.getContext('webgl2') ??
      (probe.getContext('webgl') as WebGLRenderingContext | null)
    if (!ctx) return false
    ctx.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ chrome -- */

const OVERLAY: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  borderRadius: 0,
}

function Chrome() {
  return (
    <div style={OVERLAY} aria-hidden>
      <div style={{ position: 'absolute', top: 12, left: 14, color: '#6f7276', ...MONO }}>
        Tijdlijn
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: 12,
          left: 14,
          right: 14,
          color: '#4f5356',
          ...MONO,
          fontSize: 9.5,
        }}
      >
        Scroll of sleep om door de tijd te bewegen · Hover voor details · Klik om te kiezen
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------- main -- */

type Status = 'boot' | 'ready' | 'blocked'

export function Timeline({
  data,
  selectedGoalId,
  onSelectGoal,
  onSelectItem,
  className,
}: TimelineProps) {
  const [status, setStatus] = useState<Status>('boot')

  useEffect(() => {
    setStatus(canDrawWebGL() ? 'ready' : 'blocked')
  }, [])

  const blocked = <Placeholder text="Deze browser tekent geen 3D" />

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: SCENE_BG,
        overflow: 'hidden',
        borderRadius: 0,
        touchAction: 'none',
      }}
    >
      {status === 'boot' && <Placeholder text="Scene laden" />}
      {status === 'blocked' && blocked}
      {status === 'ready' && (
        <SceneBoundary fallback={blocked}>
          <TimelineScene
            data={data}
            selectedGoalId={selectedGoalId}
            onSelectGoal={onSelectGoal}
            onSelectItem={onSelectItem}
            onError={() => setStatus('blocked')}
          />
        </SceneBoundary>
      )}
      {status === 'ready' && <Chrome />}
    </div>
  )
}

export default Timeline
