'use client'

/**
 * The building blocks of the timeline scene. Every piece owns its own damping,
 * so a selection change or a hover eases instead of snapping.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { extend, useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * React 19 hands `<line>` to SVG, so THREE.Line cannot use its own name. It is
 * registered here under ThreeLine and used as `<threeLine>`. Without this the
 * renderer throws the moment it meets the rail.
 */
extend({ ThreeLine: THREE.Line })

import {
  BEAM_GLOW_WIDTH,
  BEAM_HEIGHT,
  BEAM_PICK_WIDTH,
  BEAM_WIDTH,
  LATTICE_DEPTH,
  NOW_HEIGHT,
  NOW_WIDTH,
  RAIL_Y,
  SCENE_COLORS,
  latticeMonths,
  monthToX,
  type PlacedGoal,
  type PlacedItem,
} from './layout'
import type { TimelineItem } from './types'

/* ------------------------------------------------------------- utilities -- */

/** Roughly 350ms to settle, and it does not care about the frame rate. */
export const EASE_LAMBDA = 8.5
/** A little snappier, for hover. */
export const HOVER_LAMBDA = 12

const { damp } = THREE.MathUtils

/** Module flag so a hidden tab costs nothing. One listener for the whole scene. */
let tabHidden = false

export function sceneAwake(): boolean {
  return !tabHidden
}

export function useVisibilityGate(): void {
  useEffect(() => {
    const read = () => {
      tabHidden = document.hidden
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => {
      tabHidden = false
      document.removeEventListener('visibilitychange', read)
    }
  }, [])
}

/** Labels are drawn once the webfonts land, otherwise they bake the fallback. */
let fontsSettled = false

export function useFontsReady(): boolean {
  const [ready, setReady] = useState(fontsSettled)
  useEffect(() => {
    if (fontsSettled) return
    let live = true
    const done = () => {
      fontsSettled = true
      if (live) setReady(true)
    }
    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.ready.then(done)
    } else {
      done()
    }
    return () => {
      live = false
    }
  }, [])
  return ready
}

function fontStack(sans: boolean): string {
  const fallback = sans ? 'system-ui, sans-serif' : 'ui-monospace, monospace'
  if (typeof window === 'undefined') return fallback
  const token = sans ? '--font-schibsted' : '--font-jetbrains'
  const name = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  return name ? `${name}, ${fallback}` : fallback
}

/* ---------------------------------------------------------------- assets -- */

export type SceneAssets = {
  /** Unit sphere, scaled per orb. */
  orb: THREE.SphereGeometry
  /** Low poly unit sphere for wireframe shells and pick targets. */
  orbLow: THREE.SphereGeometry
  ring: THREE.RingGeometry
  plane: THREE.PlaneGeometry
  /** A line from the origin straight up one unit. */
  stem: THREE.BufferGeometry
  glow: THREE.Texture | null
}

const AssetsContext = createContext<SceneAssets | null>(null)

export function useSceneAssets(): SceneAssets {
  const assets = useContext(AssetsContext)
  if (!assets) throw new Error('Scene primitives need a SceneAssetsProvider above them.')
  return assets
}

function makeGlowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.26, 'rgba(255,255,255,0.4)')
  g.addColorStop(0.6, 'rgba(255,255,255,0.09)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  return texture
}

export function SceneAssetsProvider({ children }: { children: ReactNode }) {
  const assets = useMemo<SceneAssets>(() => {
    const stem = new THREE.BufferGeometry()
    stem.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3),
    )
    return {
      orb: new THREE.SphereGeometry(1, 28, 20),
      orbLow: new THREE.SphereGeometry(1, 12, 8),
      ring: new THREE.RingGeometry(0.34, 0.5, 36),
      plane: new THREE.PlaneGeometry(1, 1),
      stem,
      glow: makeGlowTexture(),
    }
  }, [])

  useEffect(() => {
    return () => {
      assets.orb.dispose()
      assets.orbLow.dispose()
      assets.ring.dispose()
      assets.plane.dispose()
      assets.stem.dispose()
      assets.glow?.dispose()
    }
  }, [assets])

  return <AssetsContext.Provider value={assets}>{children}</AssetsContext.Provider>
}

/* ----------------------------------------------------------- mono labels -- */

/** Drawn at twice the size, shown at logical size, so the texture stays sharp. */
const SUPERSAMPLE = 2
/** Logical canvas pixels per world unit, straight from the hand-written scene. */
const PIXELS_PER_UNIT = 34

type LabelTexture = { texture: THREE.CanvasTexture; width: number; height: number }

function makeLabelTexture(
  text: string,
  size: number,
  color: string,
  weight: number,
  tracking: number,
  sans: boolean,
): LabelTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const px = size * SUPERSAMPLE
  const font = `${weight} ${px}px ${fontStack(sans)}`
  const gap = tracking * px
  const pad = 10 * SUPERSAMPLE

  ctx.font = font
  let run = 0
  for (const ch of text) run += ctx.measureText(ch).width + gap

  canvas.width = Math.max(2, Math.ceil(run - gap + pad * 2))
  canvas.height = Math.max(2, Math.ceil(px * 1.5))

  // Resizing wipes the context state, so set everything again.
  ctx.font = font
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color

  let x = pad
  const y = canvas.height / 2
  for (const ch of text) {
    ctx.fillText(ch, x, y)
    x += ctx.measureText(ch).width + gap
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false

  return {
    texture,
    width: canvas.width / SUPERSAMPLE / PIXELS_PER_UNIT,
    height: canvas.height / SUPERSAMPLE / PIXELS_PER_UNIT,
  }
}

export type MonoLabelProps = {
  text: string
  position: [number, number, number]
  color?: string
  /** Logical font size in canvas pixels. */
  size?: number
  /** Opacity when nothing is dimmed. */
  opacity?: number
  /** Target multiplier, damped over roughly 350ms. */
  dim?: number
  weight?: number
  /** Letter spacing as a fraction of the font size. */
  tracking?: number
  sans?: boolean
  renderOrder?: number
}

/** A canvas sprite. Cheap, always faces the camera, dies with its texture. */
export function MonoLabel({
  text,
  position,
  color = SCENE_COLORS.label,
  size = 26,
  opacity = 0.85,
  dim = 1,
  weight = 600,
  tracking = 0.14,
  sans = false,
  renderOrder = 4,
}: MonoLabelProps) {
  const fontsReady = useFontsReady()
  const label = useMemo(
    () => makeLabelTexture(text, size, color, weight, tracking, sans),
    // fontsReady only forces one rebuild once the webfonts have landed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, size, color, weight, tracking, sans, fontsReady],
  )

  useEffect(() => {
    return () => {
      label?.texture.dispose()
    }
  }, [label])

  const material = useRef<THREE.SpriteMaterial>(null)
  const level = useRef(0)

  useFrame((_, delta) => {
    if (!sceneAwake() || !material.current) return
    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    material.current.opacity = opacity * level.current
  })

  if (!label) return null

  return (
    <sprite position={position} scale={[label.width, label.height, 1]} renderOrder={renderOrder}>
      <spriteMaterial
        ref={material}
        map={label.texture}
        transparent
        opacity={0}
        depthWrite={false}
        depthTest={false}
        toneMapped={false}
      />
    </sprite>
  )
}

/* ----------------------------------------------------------------- rail -- */

export type RailProps = { minX: number; maxX: number; dim?: number }

const RAIL_LINES: { z: number; opacity: number }[] = [
  { z: -0.14, opacity: 0.2 },
  { z: 0, opacity: 0.75 },
  { z: 0.14, opacity: 0.2 },
]

/** Three additive lines reading as one lit rail. */
export function Rail({ minX, maxX, dim = 1 }: RailProps) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([minX, RAIL_Y, 0, maxX, RAIL_Y, 0], 3),
    )
    return g
  }, [minX, maxX])

  useEffect(() => () => geometry.dispose(), [geometry])

  const materials = useRef<(THREE.LineBasicMaterial | null)[]>([null, null, null])
  const level = useRef(0)

  useFrame((_, delta) => {
    if (!sceneAwake()) return
    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    for (let i = 0; i < RAIL_LINES.length; i++) {
      const mat = materials.current[i]
      if (mat) mat.opacity = RAIL_LINES[i].opacity * level.current
    }
  })

  return (
    <>
      {RAIL_LINES.map((line, i) => (
        <threeLine key={line.z} geometry={geometry} position={[0, 0, line.z]}>
          <lineBasicMaterial
            ref={(mat: THREE.LineBasicMaterial | null) => {
              materials.current[i] = mat
            }}
            color={SCENE_COLORS.rail}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </threeLine>
      ))}
    </>
  )
}

/* -------------------------------------------------------------- lattice -- */

export type LatticeProps = { span: number; minX: number; maxX: number; dim?: number }

function latticeGeometry(points: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return g
}

/** The ground grid. Two draw calls: everything faint, everything on the quarter. */
export function Lattice({ span, minX, maxX, dim = 1 }: LatticeProps) {
  const { minor, major } = useMemo(() => {
    const faint: number[] = []
    const bright: number[] = []

    for (let z = -LATTICE_DEPTH; z <= LATTICE_DEPTH; z++) {
      faint.push(minX, 0, z, maxX, 0, z)
    }

    for (const { month, major: isMajor } of latticeMonths(span)) {
      const x = monthToX(month, span)
      if (x < minX || x > maxX) continue
      const target = isMajor ? bright : faint
      target.push(x, 0, -LATTICE_DEPTH, x, 0, LATTICE_DEPTH)
      if (isMajor) bright.push(x, 0, 0, x, 0.55, 0)
    }

    return { minor: latticeGeometry(faint), major: latticeGeometry(bright) }
  }, [span, minX, maxX])

  useEffect(() => {
    return () => {
      minor.dispose()
      major.dispose()
    }
  }, [minor, major])

  const minorMat = useRef<THREE.LineBasicMaterial>(null)
  const majorMat = useRef<THREE.LineBasicMaterial>(null)
  const level = useRef(0)

  useFrame((_, delta) => {
    if (!sceneAwake()) return
    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    if (minorMat.current) minorMat.current.opacity = 0.07 * level.current
    if (majorMat.current) majorMat.current.opacity = 0.28 * level.current
  })

  return (
    <>
      <lineSegments geometry={minor}>
        <lineBasicMaterial
          ref={minorMat}
          color={SCENE_COLORS.grid}
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
      <lineSegments geometry={major}>
        <lineBasicMaterial
          ref={majorMat}
          color={SCENE_COLORS.grid}
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
    </>
  )
}

/* ----------------------------------------------------------------- beam -- */

export type BeamProps = {
  x: number
  width: number
  height: number
  color: string
  opacity: number
  /** Width of the soft halo around the beam. Zero leaves it out. */
  glowWidth?: number
  glowOpacity?: number
  dim?: number
  /** Amplitude of the breathing, in opacity. */
  pulse?: number
  pulseSpeed?: number
  renderOrder?: number
}

/** A vertical shaft of light standing on the rail. */
export function Beam({
  x,
  width,
  height,
  color,
  opacity,
  glowWidth = 0,
  glowOpacity = 0.05,
  dim = 1,
  pulse = 0,
  pulseSpeed = 1.5,
  renderOrder = 2,
}: BeamProps) {
  const assets = useSceneAssets()
  const core = useRef<THREE.MeshBasicMaterial>(null)
  const halo = useRef<THREE.MeshBasicMaterial>(null)
  const level = useRef(0)

  useFrame((state, delta) => {
    if (!sceneAwake()) return
    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    const beat = pulse === 0 ? opacity : opacity + Math.sin(state.clock.elapsedTime * pulseSpeed) * pulse
    if (core.current) core.current.opacity = beat * level.current
    if (halo.current) halo.current.opacity = glowOpacity * level.current
  })

  return (
    <group position={[x, height / 2, 0]}>
      <mesh geometry={assets.plane} scale={[width, height, 1]} renderOrder={renderOrder}>
        <meshBasicMaterial
          ref={core}
          color={color}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      {glowWidth > 0 && (
        <mesh
          geometry={assets.plane}
          scale={[glowWidth, height, 1]}
          position={[0, 0, -0.02]}
          renderOrder={renderOrder - 1}
        >
          <meshBasicMaterial
            ref={halo}
            color={color}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  )
}

/* ------------------------------------------------------------ milestone -- */

export type MilestoneProps = {
  placed: PlacedGoal
  dim?: number
  onSelect: (goalId: string) => void
  onHover?: (goalId: string | null) => void
}

/** A goal: beam, ground ring, title and date. The whole column is clickable. */
export function Milestone({ placed, dim = 1, onSelect, onHover }: MilestoneProps) {
  const assets = useSceneAssets()
  const { goal, x, dated } = placed
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const level = useRef(0)

  useFrame((_, delta) => {
    if (!sceneAwake() || !ring.current) return
    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    ring.current.opacity = (dated ? 0.95 : 0.4) * level.current
  })

  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation()
    onHover?.(goal.id)
  }

  const handleOut = () => onHover?.(null)

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onSelect(goal.id)
  }

  return (
    <group>
      <Beam
        x={x}
        width={BEAM_WIDTH}
        height={BEAM_HEIGHT}
        color={goal.color}
        opacity={dated ? 0.42 : 0.18}
        glowWidth={BEAM_GLOW_WIDTH}
        glowOpacity={dated ? 0.05 : 0.02}
        dim={dim}
      />

      <mesh
        geometry={assets.ring}
        position={[x, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
      >
        <meshBasicMaterial
          ref={ring}
          color={goal.color}
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      <MonoLabel
        text={goal.title.toUpperCase()}
        position={[x, BEAM_HEIGHT + 0.5, 0]}
        color={goal.color}
        size={24}
        opacity={dated ? 0.95 : 0.55}
        dim={dim}
      />
      <MonoLabel
        text={goal.dateLabel.toUpperCase()}
        position={[x, BEAM_HEIGHT + 0.05, 0]}
        color={SCENE_COLORS.label}
        size={18}
        opacity={0.5}
        dim={dim}
      />

      <mesh
        geometry={assets.plane}
        position={[x, BEAM_HEIGHT / 2, 0]}
        scale={[BEAM_PICK_WIDTH, BEAM_HEIGHT, 1]}
        onPointerOver={handleOver}
        onPointerOut={handleOut}
        onClick={handleClick}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

/* ------------------------------------------------------------------ now -- */

export type NowMarkerProps = { x: number; dim?: number }

/** Today, breathing. */
export function NowMarker({ x, dim = 1 }: NowMarkerProps) {
  return (
    <group>
      <Beam
        x={x}
        width={NOW_WIDTH}
        height={NOW_HEIGHT}
        color={SCENE_COLORS.now}
        opacity={0.32}
        pulse={0.16}
        pulseSpeed={1.5}
        dim={dim}
        renderOrder={3}
      />
      <MonoLabel
        text="NU"
        position={[x, NOW_HEIGHT + 0.42, 0]}
        color={SCENE_COLORS.now}
        size={20}
        opacity={0.7}
        dim={dim}
      />
    </group>
  )
}

/* ------------------------------------------------------------------ orb -- */

export type OrbProps = {
  placed: PlacedItem
  /** Target opacity multiplier: 1 when lit, low when another goal has the floor. */
  dim?: number
  /** This orb hangs under the selected goal. */
  active?: boolean
  hovered?: boolean
  onHover: (itemId: string | null) => void
  onPick: (item: TimelineItem) => void
}

/** One course: a glowing core, a shell, and a stem tying it to the rail. */
export function Orb({
  placed,
  dim = 1,
  active = false,
  hovered = false,
  onHover,
  onPick,
}: OrbProps) {
  const assets = useSceneAssets()
  const { item, style, x, y, radius, stemTop, phase } = placed

  const group = useRef<THREE.Group>(null)
  const core = useRef<THREE.MeshBasicMaterial>(null)
  const shell = useRef<THREE.MeshBasicMaterial>(null)
  const glow = useRef<THREE.SpriteMaterial>(null)
  const stem = useRef<THREE.LineBasicMaterial>(null)

  const level = useRef(0)
  const lift = useRef(1)

  const coreOpacity = style.wire ? style.fill * 0.4 : Math.min(0.55, style.fill * 2.2)
  const stemLength = Math.max(0.05, stemTop - 0.02)

  useFrame((state, delta) => {
    if (!sceneAwake()) return
    const t = state.clock.elapsedTime

    level.current = damp(level.current, dim, EASE_LAMBDA, delta)
    lift.current = damp(lift.current, hovered ? 1.12 : 1, HOVER_LAMBDA, delta)

    if (group.current) {
      group.current.position.y = y + Math.sin(t * 1.05 + phase) * (active ? 0.07 : 0.02)
      group.current.scale.setScalar(lift.current)
    }

    // Still looking for a course, so the shell stutters once its goal is picked.
    const flicker =
      style.flicker && active ? 0.72 + Math.sin(t * 7.1 + phase) * 0.28 : 1
    const boost = hovered ? 1.35 : 1

    if (core.current) core.current.opacity = coreOpacity * level.current
    if (shell.current) shell.current.opacity = style.edge * level.current * flicker
    if (glow.current) glow.current.opacity = style.edge * 0.85 * level.current * flicker * boost
    if (stem.current) stem.current.opacity = style.edge * 0.4 * level.current
  })

  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation()
    onHover(item.id)
  }

  const handleOut = () => onHover(null)

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onPick(item)
  }

  return (
    <>
      <threeLine
        geometry={assets.stem}
        position={[x, 0.02, 0]}
        scale={[1, stemLength, 1]}
      >
        <lineBasicMaterial
          ref={stem}
          color={style.color}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </threeLine>

      <group ref={group} position={[x, y, 0]}>
        <mesh geometry={assets.orb} scale={radius} renderOrder={2}>
          <meshBasicMaterial
            ref={core}
            color={style.color}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>

        {style.wire ? (
          <mesh geometry={assets.orbLow} scale={radius * 1.06} renderOrder={2}>
            <meshBasicMaterial
              ref={shell}
              color={style.color}
              wireframe
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        ) : (
          assets.glow && (
            <sprite scale={[radius * 4.6, radius * 4.6, 1]} renderOrder={1}>
              <spriteMaterial
                ref={glow}
                map={assets.glow}
                color={style.color}
                transparent
                opacity={0}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
                toneMapped={false}
              />
            </sprite>
          )
        )}

        <mesh
          geometry={assets.orbLow}
          scale={radius * 1.6}
          onPointerOver={handleOver}
          onPointerOut={handleOut}
          onClick={handleClick}
        >
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
    </>
  )
}
