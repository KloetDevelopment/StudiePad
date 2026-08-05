'use client'

/**
 * Everything that lives inside the WebGL canvas. Fixed camera on a rail,
 * scroll or drag to travel through time, click a beam to pick a goal.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber'
import { AdaptiveDpr, Html } from '@react-three/drei'
import * as THREE from 'three'

import {
  DIMMED,
  SCENE_COLORS,
  TICK_Y,
  TICK_Z,
  buildLayout,
  clampScroll,
  monthToX,
  scrollForMonth,
  type Layout,
  type PlacedItem,
} from './layout'
import {
  Lattice,
  Milestone,
  MonoLabel,
  NowMarker,
  Orb,
  Rail,
  SceneAssetsProvider,
  sceneAwake,
  useVisibilityGate,
} from './primitives'
import type { TimelineItem, TimelineProps } from './types'

const { damp } = THREE.MathUtils

/** Matches the old scroll += (target - scroll) * 0.09 at 60fps, frame rate free. */
const SCROLL_LAMBDA = 5.7
const PARALLAX_LAMBDA = 4
const MAX_TILT = 0.02
/** A pointer that travelled further than this was a drag, so it eats the click. */
const DRAG_SLOP = 7

type ScrollState = {
  scroll: number
  target: number
  dragging: boolean
  startX: number
  startTarget: number
  travelled: number
  suppressClick: boolean
  /** True while something clickable is under the pointer, so the cursor recovers. */
  pointing: boolean
}

type HoverTarget = { kind: 'item' | 'goal'; id: string }

export type TimelineSceneProps = TimelineProps & {
  /** Called when the renderer refuses to start, so the caller can show plain text. */
  onError?: (error: unknown) => void
}

/* ------------------------------------------------------------------- rig -- */

/** Owns wheel, drag and the camera. Nothing here allocates per frame. */
function Rig({ state, span }: { state: React.RefObject<ScrollState>; span: number }) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const width = useThree((s) => s.size.width)

  const widthRef = useRef(width)
  widthRef.current = width

  useEffect(() => {
    const el = gl.domElement
    const s = state.current

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      s.target = clampScroll(s.target + (event.deltaY + event.deltaX) * 0.012, span)
    }

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      s.dragging = true
      s.startX = event.clientX
      s.startTarget = s.target
      s.travelled = 0
      s.suppressClick = false
      el.style.cursor = 'grabbing'
    }

    const onMove = (event: PointerEvent) => {
      if (!s.dragging) return
      const dx = event.clientX - s.startX
      s.travelled = Math.max(s.travelled, Math.abs(dx))
      if (s.travelled > DRAG_SLOP) s.suppressClick = true
      s.target = clampScroll(s.startTarget - dx * (span / (widthRef.current * 1.35)), span)
    }

    const onUp = () => {
      if (!s.dragging) return
      s.dragging = false
      el.style.cursor = s.pointing ? 'pointer' : 'grab'
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)

    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [gl, span, state])

  useFrame((_: RootState, delta: number) => {
    if (!sceneAwake()) return
    const s = state.current
    s.scroll = damp(s.scroll, s.target, SCROLL_LAMBDA, delta)
    const cx = monthToX(s.scroll, span) + 3.5
    camera.position.set(cx - 5.5, 10.5, 31)
    camera.lookAt(cx, 2.6, 0)
  })

  return null
}

/* -------------------------------------------------------------- parallax -- */

/**
 * Tilts the scene a hair toward the pointer. The pivot rides along with the
 * camera, otherwise a tiny angle would throw the far end of the rail around.
 */
function Parallax({
  state,
  span,
  children,
}: {
  state: React.RefObject<ScrollState>
  span: number
  children: React.ReactNode
}) {
  const outer = useRef<THREE.Group>(null)
  const inner = useRef<THREE.Group>(null)

  useFrame((s: RootState, delta: number) => {
    if (!sceneAwake() || !outer.current || !inner.current) return
    const cx = monthToX(state.current.scroll, span) + 3.5
    outer.current.position.x = cx
    inner.current.position.x = -cx
    outer.current.rotation.y = damp(
      outer.current.rotation.y,
      s.pointer.x * MAX_TILT,
      PARALLAX_LAMBDA,
      delta,
    )
    outer.current.rotation.x = damp(
      outer.current.rotation.x,
      -s.pointer.y * MAX_TILT * 0.6,
      PARALLAX_LAMBDA,
      delta,
    )
  })

  return (
    <group ref={outer}>
      <group ref={inner}>{children}</group>
    </group>
  )
}

/* ---------------------------------------------------------------- cursor -- */

function Cursor({ pointing }: { pointing: boolean }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const el = gl.domElement
    el.style.cursor = pointing ? 'pointer' : 'grab'
    return () => {
      el.style.cursor = ''
    }
  }, [gl, pointing])
  return null
}

/* --------------------------------------------------------------- tooltip -- */

const TOOLTIP_STYLE: React.CSSProperties = {
  pointerEvents: 'none',
  transform: 'translateY(-6px)',
  minWidth: 132,
  maxWidth: 260,
  padding: '7px 9px 8px',
  background: 'rgba(8,12,14,0.92)',
  border: '1px solid rgba(127,201,196,0.45)',
  borderRadius: 0,
  backdropFilter: 'blur(6px)',
  WebkitBackdropFilter: 'blur(6px)',
  boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
}

const TOOLTIP_TITLE: React.CSSProperties = {
  fontFamily: 'var(--font-schibsted, system-ui), system-ui, sans-serif',
  fontSize: 12,
  lineHeight: 1.25,
  color: '#e8e6e3',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const TOOLTIP_SUB: React.CSSProperties = {
  marginTop: 3,
  fontFamily: 'var(--font-jetbrains, ui-monospace), ui-monospace, monospace',
  fontSize: 10.5,
  lineHeight: 1.3,
  letterSpacing: '0.04em',
  color: '#8fa3a5',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

function Tooltip({ placed }: { placed: PlacedItem }) {
  const { item } = placed
  const sub = [item.personName, item.dateLabel, item.priceLabel].filter(Boolean).join(' · ')
  return (
    <Html
      position={[placed.x, placed.y + placed.radius + 0.5, 0]}
      center
      pointerEvents="none"
      zIndexRange={[30, 10]}
      style={TOOLTIP_STYLE}
    >
      <div style={TOOLTIP_TITLE}>{item.title}</div>
      {sub && <div style={TOOLTIP_SUB}>{sub}</div>}
    </Html>
  )
}

/* ----------------------------------------------------------------- world -- */

type WorldProps = {
  layout: Layout
  selectedGoalId: string | null
  hover: HoverTarget | null
  onHoverItem: (id: string | null) => void
  onHoverGoal: (id: string | null) => void
  onPickItem: (item: TimelineItem) => void
  onPickGoal: (goalId: string) => void
  scroll: React.RefObject<ScrollState>
}

function World({
  layout,
  selectedGoalId,
  hover,
  onHoverItem,
  onHoverGoal,
  onPickItem,
  onPickGoal,
  scroll,
}: WorldProps) {
  useVisibilityGate()

  const dimFor = (goalId: string) =>
    selectedGoalId === null || selectedGoalId === goalId ? 1 : DIMMED

  const hoveredItem =
    hover?.kind === 'item' ? layout.items.find((p) => p.item.id === hover.id) : undefined

  return (
    <>
      <color attach="background" args={[SCENE_COLORS.background]} />
      <fogExp2 attach="fog" args={[SCENE_COLORS.fog, 0.016]} />

      <Rig state={scroll} span={layout.span} />
      <AdaptiveDpr />

      <Parallax state={scroll} span={layout.span}>
        <Lattice span={layout.span} minX={layout.minX} maxX={layout.maxX} />
        <Rail minX={layout.minX} maxX={layout.maxX} />

        {layout.ticks.map((tick) => (
          <MonoLabel
            key={`${tick.label}-${tick.x}`}
            text={tick.label}
            position={[tick.x, TICK_Y, TICK_Z]}
            color={SCENE_COLORS.label}
            size={18}
            opacity={0.45}
          />
        ))}

        <NowMarker x={layout.nowX} />

        {layout.goals.map((placed) => (
          <Milestone
            key={placed.goal.id}
            placed={placed}
            dim={dimFor(placed.goal.id)}
            onSelect={onPickGoal}
            onHover={onHoverGoal}
          />
        ))}

        {layout.items.map((placed) => (
          <Orb
            key={placed.item.id}
            placed={placed}
            dim={dimFor(placed.item.goalId)}
            active={selectedGoalId !== null && selectedGoalId === placed.item.goalId}
            hovered={hover?.kind === 'item' && hover.id === placed.item.id}
            onHover={onHoverItem}
            onPick={onPickItem}
          />
        ))}

        {layout.items.length === 0 && (
          <MonoLabel
            text="NOG NIETS OP DE TIJDLIJN"
            position={[layout.centerX, 2.6, 0]}
            color={SCENE_COLORS.label}
            size={22}
            opacity={0.5}
          />
        )}

        {hoveredItem && <Tooltip placed={hoveredItem} />}
      </Parallax>

      <Cursor pointing={hover !== null} />
    </>
  )
}

/* ----------------------------------------------------------------- entry -- */

export default function TimelineScene({
  data,
  selectedGoalId,
  onSelectGoal,
  onSelectItem,
  onError,
}: TimelineSceneProps) {
  const layout = useMemo(() => buildLayout(data), [data])

  const scroll = useRef<ScrollState>({
    scroll: clampScroll(data.nowMonth - 2, data.span),
    target: clampScroll(data.nowMonth - 2, data.span),
    dragging: false,
    startX: 0,
    startTarget: 0,
    travelled: 0,
    suppressClick: false,
    pointing: false,
  })

  const [hover, setHover] = useState<HoverTarget | null>(null)

  useEffect(() => {
    scroll.current.pointing = hover !== null
  }, [hover])

  const layoutRef = useRef(layout)
  layoutRef.current = layout

  // Travel to a freshly picked goal. Only on a real change, so a re-render of
  // the page never yanks the view back from where the user scrolled it.
  const lastSelection = useRef<string | null>(selectedGoalId)
  useEffect(() => {
    if (selectedGoalId === lastSelection.current) return
    lastSelection.current = selectedGoalId
    if (!selectedGoalId) return
    const goal = layoutRef.current.goals.find((g) => g.goal.id === selectedGoalId)
    if (!goal) return
    scroll.current.target = scrollForMonth(goal.goal.month, layoutRef.current.span)
  }, [selectedGoalId])

  const onHoverItem = useCallback((id: string | null) => {
    setHover((current) => {
      if (id === null) return current?.kind === 'item' ? null : current
      return { kind: 'item', id }
    })
  }, [])

  const onHoverGoal = useCallback((id: string | null) => {
    setHover((current) => {
      if (id === null) return current?.kind === 'goal' ? null : current
      return { kind: 'goal', id }
    })
  }, [])

  const onPickGoal = useCallback(
    (goalId: string) => {
      if (scroll.current.suppressClick) return
      onSelectGoal(goalId)
    },
    [onSelectGoal],
  )

  const onPickItem = useCallback(
    (item: TimelineItem) => {
      if (scroll.current.suppressClick) return
      if (onSelectItem) onSelectItem(item.id)
      else onSelectGoal(item.goalId)
    },
    [onSelectGoal, onSelectItem],
  )

  return (
    <Canvas
      flat
      dpr={[1, 2]}
      frameloop="always"
      performance={{ min: 0.5 }}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      camera={{ fov: 34, near: 0.1, far: 220, position: [0, 10.5, 31] }}
      onCreated={(state: RootState) => {
        try {
          state.gl.setClearColor(SCENE_COLORS.background, 1)
        } catch (error) {
          onError?.(error)
        }
      }}
      style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
    >
      <SceneAssetsProvider>
        <World
          layout={layout}
          selectedGoalId={selectedGoalId}
          hover={hover}
          onHoverItem={onHoverItem}
          onHoverGoal={onHoverGoal}
          onPickItem={onPickItem}
          onPickGoal={onPickGoal}
          scroll={scroll}
        />
      </SceneAssetsProvider>
    </Canvas>
  )
}
