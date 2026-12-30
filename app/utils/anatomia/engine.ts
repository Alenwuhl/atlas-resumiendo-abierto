import {
  BufferAttribute,
  BufferGeometry,
  Data3DTexture,
  DataTexture,
  DoubleSide,
  FloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  NormalBlending,
  PerspectiveCamera,
  RedFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Spherical,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { bestPoint } from './anchor'
import type { SystemGeometry } from './binary'
import { distanceField } from './field'
import { clampTarget } from './limits'
import {
  AWAY_MOST,
  FRAGMENT,
  PICK_FRAGMENT,
  STATE_LAYERS,
  STATE_ROWS,
  STATE_WIDTH,
  VERTEX,
} from './shaders'
import type { Shape } from './shape'
import type { Bounds, ModelEntry, ModelSystem, Vec3 } from './types'
import { HIDDEN, type PieceState, SOLID } from './view'

/**
 * The 3D engine. Knows nothing about Vue, systems' names or undo: it is told how
 * each piece looks and where to look from.
 *
 * Each body system is one buffer drawn at most four times (right and mirrored
 * left, solid and ghost). What each piece looks like lives in a small texture,
 * so hiding or highlighting one is writing a texel, not touching geometry.
 */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface PiecePaint {
  state: PieceState
  /** 0 none, 0.3 in its colour but never faded, 0.5 hover, 1 selected. */
  highlight: number
  /** Instead of the tissue's own colour. */
  color?: string | null
  /** Darker than that, for telling neighbours apart: 1 as it is, 0 black. */
  shade?: number
}

/** A cut across the body. What lies past `at`, along `normal`, isn't drawn. */
export interface CutPlane {
  normal: Vec3
  at: number
}

export interface ScreenPoint {
  x: number
  y: number
}

/**
 * Where a label can point to: a spot of the structure that shows. `cut` when all
 * of it is past the cut, `covered` when others hide it from here, and `away` when
 * it is out of the picture.
 */
export type Anchor = ({ is: 'seen' } & ScreenPoint) | { is: 'cut' | 'covered' | 'away' }

/** How much of something is in the picture: CSS pixels, and the share others leave uncovered. */
export interface Showing {
  px: number
  share: number
}

/** Movement across the screen, in view heights, and zoom: 1 closer, -1 farther. */
export interface Motion {
  right?: number
  up?: number
  zoom?: number
}

interface SystemMesh {
  mesh: Mesh<BufferGeometry, ShaderMaterial>
  draw: ShaderMaterial
  pick: ShaderMaterial | null
  ghost: boolean
  /** Piece ids this mesh can draw. */
  from: number
  to: number
}

type SpreadOf = (entry: ModelEntry, bounds: Bounds) => Vec3

/** A system in the scene, with the geometry it came with. */
interface Loaded {
  system: ModelSystem
  spread: SpreadOf | undefined
  base: Shape
  position: BufferAttribute
  normal: BufferAttribute
  /** As downloaded: of each piece, from its first vertex. */
  indices: Uint16Array
  lift: { value: number }
}

const FOV = 24
const HALF_FOV = Math.tan(((FOV / 2) * Math.PI) / 180)
const UP = new Vector3(0, 1, 0)
/** The source packs positions into 0..1 of a 1.75 m cube. */
const SCALE = 1.75
const ORIGIN: Vec3 = [0.875, 0.02, 0.875]
const PROBE_SIZE = 72
/** The longest side of the picture where a label looks for its structure, in pixels. */
const ANCHOR_SIZE = 640
/** The longest side of the picture used to try a framing before going there, in pixels. */
const TRIAL_SIZE = 480
/** While the camera moves, a label looks again this often, in ms. */
const ANCHOR_EVERY = 120
/** View heights per second while a button is held, and for one short press. */
const HOLD_SPEED = 0.9
const PRESS_STEP = 0.14
/** A spot lies this close under the surface at most, in metres. */
const SPOT_DEPTH = 0.006
const START = new Vector3(0, 0.868, 0)

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linearRgb = (hex: string): Vec3 => [
  toLinear(Number.parseInt(hex.slice(1, 3), 16) / 255),
  toLinear(Number.parseInt(hex.slice(3, 5), 16) / 255),
  toLinear(Number.parseInt(hex.slice(5, 7), 16) / 255),
]

const colorCache = new Map<string, Vec3>()
function cachedRgb(hex: string): Vec3 {
  let rgb = colorCache.get(hex)
  if (!rgb) {
    rgb = linearRgb(hex)
    colorCache.set(hex, rgb)
  }
  return rgb
}

/** Horizontal direction `degrees` away from the anterior view, slightly from above. */
export function direction(degrees: number, rise = 0.04): Vector3 {
  const a = (degrees * Math.PI) / 180
  return new Vector3(Math.sin(a), rise, Math.cos(a))
}

/** Candidate directions to look at a piece from, with a mild preference for the usual ones. */
const PROBES = [
  { turn: 0, weight: 1 },
  { turn: 180, weight: 0.96 },
  { turn: 90, weight: 0.92 },
  { turn: 270, weight: 0.92 },
  { turn: 40, weight: 0.98 },
  { turn: 320, weight: 0.98 },
  { turn: 140, weight: 0.92 },
  { turn: 220, weight: 0.92 },
].map((p) => ({ ...p, dir: direction(p.turn, 0.12).normalize() }))

/** For what only shows from above or below, like a mark under the clavicle. */
const TILTED = [0, 180].flatMap((turn) =>
  [1.2, -1.2].map((rise) => ({ turn, weight: 0.75, dir: direction(turn, rise).normalize() })),
)

const FLIGHT_MS = 750
const ease = (t: number) => 1 - (1 - t) ** 3

/** A named point on the surface of a piece, and which way it faces. */
export interface Spot {
  id: number
  at: Vec3
  normal: Vec3
}

/** A place to look from. */
export interface Pose {
  target: Vector3
  /** From the target to the camera. */
  offset: Vector3
  framed: { height: number; width: number }
  /** How far, against what fits: there may be more or less room by the time they are back. */
  far: number
}

function awayTexture(bytes: Uint8Array<ArrayBuffer>, x: number, y: number, z: number) {
  const texture = new Data3DTexture(bytes, x, y, z)
  texture.format = RedFormat
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

export class AnatomyEngine {
  /** Called after every frame, for overlays that follow the model. */
  onDraw: () => void = () => {}
  /** The reader moved the model by hand. */
  onGrab: () => void = () => {}
  onContextLost: () => void = () => {}

  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 30)
  /** The other half of the double view: the same camera, turned half a circle. */
  private readonly mirror = new PerspectiveCamera(FOV, 1, 0.05, 30)
  private readonly probe = new PerspectiveCamera(FOV, 1, 0.02, 20)
  private readonly controls: OrbitControls
  private readonly state = new Float32Array(STATE_WIDTH * STATE_ROWS * STATE_LAYERS * 4)
  private readonly stateTexture: DataTexture
  private readonly shared: Record<string, { value: unknown }>
  private readonly eye = new Vector3()
  private readonly key = new Vector3()
  private readonly fill = new Vector3()
  private readonly cut = new Vector4()
  private readonly meshes: SystemMesh[] = []
  private readonly systems = new Map<string, Loaded>()
  private readonly colors = new Map<number, string>()
  private readonly bounds = new Map<number, Bounds>()
  /** Where each piece goes when the body is spread apart. */
  private readonly homes = new Map<number, Vec3>()
  /** Up to how far from what is isolated each piece shows, in metres. Without one, all of it. */
  private reaches: ReadonlyMap<number, number> = new Map()
  private away: Data3DTexture
  /** Where they go instead, while only some of them are looked at. */
  private arranged: ((id: number) => Vec3) | null = null
  private readonly pickTarget = new WebGLRenderTarget(1, 1)
  private readonly anchorTarget = new WebGLRenderTarget(1, 1)
  private readonly probeTarget = new WebGLRenderTarget(PROBE_SIZE, PROBE_SIZE)
  private readonly resizeObserver: ResizeObserver
  private readonly reducedMotion: MediaQueryList
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  /** The ones drawn with, on their way to `insets` after a panel opened or closed. */
  private shown: Insets = this.insets
  private glide: { from: Insets; start: number } | null = null
  /** Size of what was framed last, in metres: how near the reader is, is measured against it. */
  private framed = { height: 1.8, width: 0.7 }
  /** Its width, following the camera there. */
  private wide = this.framed.width
  private width = 1
  private height = 1
  private double = false
  private dirty = true
  private frame = 0
  private disposed = false
  private held: Motion | null = null
  private spread = 0
  private spreadGoal = 0
  /** Goes up whenever what is drawn changes, whatever the camera does. */
  private revision = 0
  private anchored: {
    key: string
    pose: string
    at: number
    is: Anchor['is']
    point: Vector3 | null
  } | null = null
  private spotted: { key: string; pose: string; at: number; seen: boolean } | null = null
  private anchorTimer: ReturnType<typeof setTimeout> | undefined
  private lastTick = 0
  private flight: {
    fromTarget: Vector3
    toTarget: Vector3
    from: Spherical
    to: Spherical
    turn: number
    start: number
    ms: number
    wide: number
  } | null = null

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.autoClear = false
    this.renderer.setClearColor(0, 0)

    this.stateTexture = new DataTexture(
      this.state,
      STATE_WIDTH,
      STATE_ROWS * STATE_LAYERS,
      RGBAFormat,
      FloatType,
    )
    this.stateTexture.minFilter = NearestFilter
    this.stateTexture.magFilter = NearestFilter
    this.away = awayTexture(new Uint8Array(1), 1, 1, 1)
    this.shared = {
      uTrim: { value: 0 },
      uAway: { value: this.away },
      uAwayFrom: { value: new Vector3() },
      uAwaySize: { value: new Vector3(1, 1, 1) },
      uState: { value: this.stateTexture },
      uFocus: { value: 0 },
      uOcclusion: { value: 1 },
      uBehind: { value: 0 },
      uSwell: { value: 0 },
      uEye: { value: this.eye },
      uKey: { value: this.key },
      uFill: { value: this.fill },
      uSpread: { value: 0 },
      uCut: { value: this.cut },
      uCutOn: { value: 0 },
    }

    this.camera.position.set(0, 0.95, 5.6)
    // Before OrbitControls adds its own, so Shift + wheel can move instead of zooming.
    canvas.addEventListener('wheel', this.wheel, { passive: false })
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.minDistance = 0.12
    this.controls.maxDistance = 16
    this.controls.rotateSpeed = 0.75
    this.controls.zoomSpeed = 0.9
    this.controls.target.copy(START)
    this.controls.update()
    this.controls.addEventListener('start', this.grab)
    this.controls.addEventListener('change', this.invalidate)
    canvas.addEventListener('webglcontextlost', this.contextLost)

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    this.resizeObserver = new ResizeObserver(this.measure)
    this.resizeObserver.observe(canvas)
    this.measure()
    this.frame = requestAnimationFrame(this.tick)
  }

  /* ---------- model ---------- */

  /** `dry` surfaces, like bone, shine less. */
  addSystem(
    system: ModelSystem,
    geometry: SystemGeometry,
    { dry = false, spread, lift = 0 }: { dry?: boolean; spread?: SpreadOf; lift?: number } = {},
  ) {
    const { entries, base } = system
    const { positions, normals, extras, indices } = geometry
    const count = entries.length
    const ids = new Uint16Array(positions.length / 3)
    const index = new Uint32Array(indices.length)
    // Pairs go first, so the mirrored mesh is simply the start of the same buffer.
    const order = entries
      .map((_, i) => i)
      .sort((a, b) => Number(entries[b]?.side === 'pair') - Number(entries[a]?.side === 'pair'))
    let at = 0
    let pairedIndices = 0
    for (const i of order) {
      const entry = entries[i]
      if (!entry) continue
      const [firstVertex, vertexCount] = entry.vertices
      const [firstIndex, indexCount] = entry.indices
      ids.fill(i, firstVertex, firstVertex + vertexCount)
      for (let j = 0; j < indexCount; j++) {
        index[at + j] = (indices[firstIndex + j] ?? 0) + firstVertex
      }
      at += indexCount
      this.writeLook(base + i, entry, dry, false)
      if (entry.side === 'pair') {
        pairedIndices = at
        this.writeLook(base + count + i, entry, dry, true)
      }
    }

    const position = new BufferAttribute(positions, 3, true)
    const normal = new BufferAttribute(normals, 3, true)
    const extra = new BufferAttribute(extras, 2, true)
    const loaded = {
      system,
      spread,
      base: { positions, normals },
      position,
      normal,
      indices,
      lift: { value: lift },
    }
    this.systems.set(system.file, loaded)
    this.place(loaded, positions)
    const id = new BufferAttribute(ids, 1, false)
    const indexAttribute = new BufferAttribute(index, 1)
    const add = (length: number, offset: number, mirrored: boolean) => {
      const g = new BufferGeometry()
      g.setAttribute('position', position)
      g.setAttribute('normal', normal)
      g.setAttribute('aExtra', extra)
      g.setAttribute('aId', id)
      g.setIndex(indexAttribute)
      g.setDrawRange(0, length)
      for (const ghost of [false, true]) {
        const draw = this.material(FRAGMENT, offset, ghost ? 1 : 0, loaded.lift)
        const mesh = new Mesh(g, draw)
        mesh.frustumCulled = false
        mesh.renderOrder = ghost ? 5 : 1
        mesh.visible = false
        if (mirrored) mesh.scale.x = -1
        this.scene.add(mesh)
        this.meshes.push({
          mesh,
          draw,
          pick: ghost ? null : this.material(PICK_FRAGMENT, offset, -1, loaded.lift),
          ghost,
          from: offset,
          to: offset + count,
        })
      }
    }
    add(at, base, false)
    if (pairedIndices) add(pairedIndices, base + count, true)
    this.invalidate()
  }

  /** Note where each piece is, and where it goes when spread apart. */
  private place({ system, spread }: Loaded, positions: Uint16Array) {
    const { entries, base } = system
    entries.forEach((entry, i) => {
      const box = boundsOf(positions, ...entry.vertices)
      this.bounds.set(base + i, box)
      const [dx, dy, dz] = spread?.(entry, box) ?? [0, 0, 0]
      this.homes.set(base + i, [dx, dy, dz])
      this.settlePiece(base + i)
      if (entry.side !== 'pair') return
      const twin = base + entries.length + i
      this.bounds.set(twin, {
        min: [-box.max[0], box.min[1], box.min[2]],
        max: [-box.min[0], box.max[1], box.max[2]],
      })
      this.homes.set(twin, [-dx, dy, dz])
      this.settlePiece(twin)
    })
  }

  private settlePiece(id: number) {
    const to = this.arranged?.(id) ?? this.homes.get(id) ?? [0, 0, 0]
    this.state.set([...to, this.reaches.get(id) ?? 0], this.texel(id, 3))
  }

  /** Spread the pieces apart some other way, or back to the usual one with null. */
  arrange(to: ((id: number) => Vec3) | null) {
    this.arranged = to
    for (const id of this.homes.keys()) this.settlePiece(id)
    this.revision++
    this.stateTexture.needsUpdate = true
    this.invalidate()
  }

  /**
   * Of these pieces, show only what is this near to `from`: a long vessel fades out past the
   * organ it goes to. Nothing in `reaches`, and all of them show whole again.
   */
  trim(from: number[], reaches: ReadonlyMap<number, number>) {
    const long = new Map([...reaches].filter(([, reach]) => reach > 0))
    if (!long.size && !this.reaches.size) return
    if (long.size) this.measureFrom(from, Math.max(...long.values()))
    this.reaches = long
    for (const id of this.homes.keys()) this.settlePiece(id)
    this.stateChanged()
  }

  /** Whether the long ones fade out. Pictures and practices show them whole. */
  setTrimmed(on: boolean) {
    this.setUniform('uTrim', on ? 1 : 0)
  }

  /** How far everything around some pieces is from them, for the shaders. */
  private measureFrom(ids: number[], reach: number) {
    const box = this.boxAround(ids)
    if (!box) return
    const { from, step, size, away } = distanceField(
      box,
      (add) => {
        for (const id of ids) this.eachTriangle(id, add)
      },
      { margin: reach + 0.01, cubes: 90_000, finest: 0.002 },
    )
    const bytes = new Uint8Array(away.length)
    // The surface runs somewhere in its cube, not through its middle.
    for (let i = 0; i < away.length; i++)
      bytes[i] = Math.min(255, (Math.max(0, (away[i] ?? 0) - step / 2) / AWAY_MOST) * 255)
    this.away.dispose()
    this.away = awayTexture(bytes, ...size)
    const { uAway, uAwayFrom, uAwaySize } = this.shared
    if (uAway) uAway.value = this.away
    if (uAwayFrom) uAwayFrom.value = new Vector3(...from).subScalar(step / 2)
    if (uAwaySize) uAwaySize.value = new Vector3(...size).multiplyScalar(step)
  }

  /** The triangles of a piece, in its place on the body on show. */
  private eachTriangle(id: number, run: (a: Vec3, b: Vec3, c: Vec3) => void) {
    for (const { system, position, indices } of this.systems.values()) {
      const { base, entries } = system
      const count = entries.length
      if (id < base || id >= base + count * 2) continue
      const entry = entries[(id - base) % count]
      const mirrored = id >= base + count
      if (!entry || (mirrored && entry.side !== 'pair')) continue
      const { array } = position
      const corner = (i: number): Vec3 => {
        const at = ((indices[i] ?? 0) + entry.vertices[0]) * 3
        const x = ((array[at] ?? 0) / 65535) * SCALE - ORIGIN[0]
        return [
          mirrored ? -x : x,
          ((array[at + 1] ?? 0) / 65535) * SCALE - ORIGIN[1],
          ((array[at + 2] ?? 0) / 65535) * SCALE - ORIGIN[2],
        ]
      }
      const [first, length] = entry.indices
      for (let i = first; i < first + length; i += 3) run(corner(i), corner(i + 1), corner(i + 2))
      return
    }
  }

  /** The box of each piece in its place, whatever they are spread. */
  boundsOf(id: number): Bounds | undefined {
    return this.bounds.get(id)
  }

  /** The box around some pieces, all in their place. */
  boxAround(ids: number[]): Bounds | null {
    const boxes = ids.map((id) => this.bounds.get(id)).filter((b): b is Bounds => b !== undefined)
    const [first] = boxes
    if (!first) return null
    const min: Vec3 = [...first.min]
    const max: Vec3 = [...first.max]
    for (const box of boxes)
      for (const i of [0, 1, 2] as const) {
        min[i] = Math.min(min[i], box.min[i])
        max[i] = Math.max(max[i], box.max[i])
      }
    return { min, max }
  }

  /**
   * Give a system the proportions of the other body, or its own back with null.
   * The buffer in the GPU is written over, so there is never a second one.
   */
  reshape(file: string, shape: Shape | null) {
    const loaded = this.systems.get(file)
    if (!loaded) return
    const { positions, normals } = shape ?? loaded.base
    loaded.position.array = positions
    loaded.normal.array = normals
    loaded.position.needsUpdate = true
    loaded.normal.needsUpdate = true
    this.place(loaded, positions)
    this.revision++
    this.stateTexture.needsUpdate = true
    this.invalidate()
  }

  /** How far a layer wins over what is behind it, in metres. Negative gives way. */
  setLift(file: string, metres: number) {
    const loaded = this.systems.get(file)
    if (!loaded || loaded.lift.value === metres) return
    loaded.lift.value = metres
    this.invalidate()
  }

  private writeLook(id: number, entry: ModelEntry, dry: boolean, mirrored: boolean) {
    this.colors.set(id, entry.color)
    this.state.set(linearRgb(entry.color), this.texel(id, 0))
    this.state.set(linearRgb(entry.tint), this.texel(id, 1))
    const [x, y, z] = entry.fibre ?? [0, 1, 0]
    const strength = entry.fibre ? 1 : dry ? -0.0001 : 0
    this.state.set([mirrored ? -x : x, y, z, strength], this.texel(id, 2))
  }

  private texel(id: number, layer: number) {
    return (id + layer * STATE_WIDTH * STATE_ROWS) * 4
  }

  private material(fragmentShader: string, offset: number, pass: number, lift: { value: number }) {
    const ghost = pass > 0.5
    return new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      side: DoubleSide,
      blending: ghost ? NormalBlending : NoBlending,
      transparent: ghost,
      depthWrite: !ghost,
      uniforms: { ...this.shared, uOffset: { value: offset }, uPass: { value: pass }, uLift: lift },
    })
  }

  /** Whether a file of the model is in. */
  holds(file: string) {
    return this.systems.has(file)
  }

  has(id: number) {
    return this.bounds.has(id)
  }

  /**
   * Repaint every loaded piece. `focus` fades what isn't highlighted, and `behind` keeps the
   * ghosts from drawing over what is solid. `swell` draws what is marked that many pixels thicker.
   */
  paint(
    look: (id: number) => PiecePaint,
    { focus = false, occlusion = 1, behind = false, swell = 0 } = {},
  ) {
    for (const id of this.bounds.keys()) {
      const { state, highlight, color, shade = 1 } = look(id)
      const rgb = cachedRgb(color ?? this.colors.get(id) ?? '#cfc4b6')
      this.state.set(shade === 1 ? rgb : rgb.map((c) => c * shade), this.texel(id, 0))
      this.state[this.texel(id, 0) + 3] = state
      this.state[this.texel(id, 1) + 3] = highlight
    }
    this.setUniform('uFocus', focus ? 1 : 0)
    this.setUniform('uOcclusion', occlusion)
    this.setUniform('uBehind', behind ? 1 : 0)
    const pixel = (2 * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, this.height)
    this.setUniform('uSwell', swell * pixel)
    this.stateChanged()
  }

  private setUniform(name: string, value: number) {
    const uniform = this.shared[name]
    if (uniform) uniform.value = value
  }

  /** Pull the pieces apart: 0 in place, 1 as far as they go. */
  setSpread(amount: number, { glide = false } = {}) {
    this.spreadGoal = Math.min(1, Math.max(0, amount))
    if (!glide || this.reducedMotion.matches) {
      this.spread = this.spreadGoal
      this.setUniform('uSpread', this.spread)
    }
    this.invalidate()
  }

  private stepSpread(seconds: number) {
    if (this.spread === this.spreadGoal) return
    const gap = this.spreadGoal - this.spread
    this.spread =
      Math.abs(gap) < 0.004 ? this.spreadGoal : this.spread + gap * Math.min(1, seconds * 7)
    this.setUniform('uSpread', this.spread)
    this.revision++
    this.invalidate()
  }

  setCut(plane: CutPlane | null) {
    this.revision++
    if (plane) this.cut.set(...plane.normal, plane.at)
    this.setUniform('uCutOn', plane ? 1 : 0)
    this.invalidate()
  }

  /** Upload the state texture and skip the meshes with nothing to draw. */
  private stateChanged() {
    this.revision++
    for (const m of this.meshes) {
      m.mesh.visible = false
      for (let id = m.from; id < m.to; id++) {
        const state = this.state[this.texel(id, 0) + 3] ?? HIDDEN
        // The end of a long solid one is drawn with the ghosts.
        const fades = m.ghost && (this.state[this.texel(id, 3) + 3] ?? 0) > 0
        if (state !== HIDDEN && (state > SOLID === m.ghost || fades)) {
          m.mesh.visible = true
          break
        }
      }
    }
    this.stateTexture.needsUpdate = true
    this.invalidate()
  }

  /* ---------- framing ---------- */

  setInsets(insets: Insets) {
    this.insets = insets
    this.shown = insets
    this.glide = null
    this.revision++
    this.invalidate()
  }

  /**
   * There is more or less room: what is on show takes it, from the same angle and as near
   * as the reader had it.
   */
  reframe(insets: Insets) {
    const { height, width } = this.framed
    const before = this.distanceFor(height, width)
    const from = this.shown
    this.setInsets(insets)
    if (!this.reducedMotion.matches) {
      this.shown = from
      this.glide = { from, start: performance.now() }
    }
    const offset = this.flight
      ? new Vector3().setFromSpherical(this.flight.to)
      : this.camera.position.clone().sub(this.controls.target)
    const target = this.flight?.toTarget ?? this.controls.target
    this.fly(target, offset, (offset.length() * this.distanceFor(height, width)) / before)
  }

  private stepGlide(now: number) {
    if (!this.glide) return
    const { from, start } = this.glide
    const t = Math.min(1, (now - start) / FLIGHT_MS)
    const at = (side: keyof Insets) => from[side] + (this.insets[side] - from[side]) * ease(t)
    this.shown = { top: at('top'), right: at('right'), bottom: at('bottom'), left: at('left') }
    if (t >= 1) this.glide = null
    this.revision++
    this.invalidate()
  }

  setDouble(double: boolean) {
    this.double = double
    this.revision++
    // Over the second body the cursor maps to the wrong point, so only the single view follows it.
    this.controls.zoomToCursor = !double
    this.invalidate()
  }

  private free({ left, right, top, bottom } = this.insets) {
    return {
      x: left,
      y: top,
      w: Math.max(80, this.width - left - right),
      h: Math.max(80, this.height - top - bottom),
    }
  }

  private panes() {
    const free = this.free(this.shown)
    if (!this.double)
      return [{ camera: this.camera, cx: free.x + free.w / 2, x0: 0, x1: this.width }]
    const middle = free.x + free.w / 2
    // Side by side, not each lost in its own half. Nearer, they need all the room there is.
    const distance = this.camera.position.distanceTo(this.controls.target)
    const px = (this.wide * this.height) / (2 * HALF_FOV * distance)
    const apart = Math.min(free.w * 0.23, px * 0.75)
    return [
      { camera: this.camera, cx: middle - apart, x0: 0, x1: middle },
      { camera: this.mirror, cx: middle + apart, x0: middle, x1: this.width },
    ]
  }

  /** Centre of each half of the double view, for its labels. */
  paneCenters(): number[] {
    return this.panes().map((p) => p.cx)
  }

  /** Degrees from the anterior view, -180 to 180. */
  turn(): number {
    const offset = this.camera.position.clone().sub(this.controls.target)
    return (Math.atan2(offset.x, offset.z) * 180) / Math.PI
  }

  private distanceFor(height: number, width: number) {
    const free = this.free()
    const paneWidth = free.w * (this.double ? 0.48 : 1)
    return (
      Math.max(
        ((height / 2 / HALF_FOV) * this.height) / free.h,
        ((width / 2 / HALF_FOV) * this.height) / paneWidth,
      ) * 1.06
    )
  }

  flyToBox(
    center: Vec3,
    height: number,
    width: number,
    turn: number,
    instant = false,
    rise?: number,
  ) {
    this.framed = { height, width }
    this.fly(
      new Vector3(...center),
      direction(turn, rise),
      this.distanceFor(height, width),
      instant,
    )
  }

  /** The box around some pieces, where they are now. */
  private boxOf(ids: Iterable<number>): { min: Vector3; max: Vector3 } | null {
    const min = new Vector3().setScalar(Number.POSITIVE_INFINITY)
    const max = new Vector3().setScalar(Number.NEGATIVE_INFINITY)
    for (const id of ids) {
      const box = this.bounds.get(id)
      if (!box) continue
      const at = this.texel(id, 3)
      const moved = new Vector3().fromArray(this.state, at).multiplyScalar(this.spreadGoal)
      min.min(new Vector3(...box.min).add(moved))
      max.max(new Vector3(...box.max).add(moved))
    }
    return min.x === Number.POSITIVE_INFINITY ? null : { min, max }
  }

  /**
   * Look at some pieces, from `turn` or from wherever they show best. Returns the
   * share of them that isn't covered by others from there, 1 when all of it shows: with a
   * `turn`, only if it is to be `measured`.
   * With `ownSide`, from the side of the body they are nearest to, rather than its opposite:
   * for when nothing around stays solid, and they would show as well from both.
   */
  flyToPieces(
    ids: number[],
    turn?: number,
    rise?: number,
    { ownSide = false, measured = false } = {},
  ): number {
    const box = this.boxOf(ids)
    if (!box) return 1
    const center = box.min.clone().add(box.max).multiplyScalar(0.5)
    const size = box.max.clone().sub(box.min)
    let dir = turn === undefined ? null : direction(turn, rise)
    let share = 1
    const wanted = new Set(ids)
    const radius = Math.max(0.05, size.length() / 2)
    /** What shows from there of what there is to see. */
    const shareOf = (seen: number, from: Vector3) => {
      const alone = this.visiblePixels(wanted, center, radius, from, true)
      return alone ? seen / alone : 1
    }
    if (dir) {
      if (measured) share = shareOf(this.visiblePixels(wanted, center, radius, dir), dir)
    } else {
      const seen = PROBES.map((p) => this.visiblePixels(wanted, center, radius, p.dir))
      const back = ownSide && this.isBehind(ids, box)
      const score = (i: number) => {
        const { turn: from = 0, weight = 1 } = PROBES[i] ?? {}
        const facing = Math.cos((from * Math.PI) / 180) * (back ? -1 : 1)
        return (seen[i] ?? 0) * (!ownSide ? weight : facing < -0.1 ? 0.75 : facing > 0.9 ? 1 : 0.92)
      }
      const best = PROBES.reduce((top, _, i) => (score(i) > score(top) ? i : top), 0)
      dir = (PROBES[best]?.dir ?? direction(0)).clone()
      share = shareOf(seen[best] ?? 0, dir)
    }
    const extent = Math.max(this.arranged ? 0.05 : 0.1, size.y, Math.hypot(size.x, size.z))
    // Alone on the sheet it needs no room to know what is around it.
    this.framed = this.arranged
      ? { height: extent * 1.15 + 0.02, width: extent * 1.05 + 0.02 }
      : { height: extent * 1.4 + 0.09, width: extent + 0.08 }
    this.fly(center, dir, this.distanceFor(this.framed.height, this.framed.width))
    return share
  }

  /** Nearer to the back than to the front of the body, at their height. */
  private isBehind(ids: number[], { min, max }: { min: Vector3; max: Vector3 }): boolean {
    const own = new Set(ids)
    const y = (min.y + max.y) / 2
    let [back, front] = [min.z, max.z]
    for (const [id, box] of this.bounds) {
      if (own.has(id) || this.state[this.texel(id, 0) + 3] === HIDDEN) continue
      if (box.min[1] > y || box.max[1] < y || box.min[0] > max.x || box.max[0] < min.x) continue
      back = Math.min(back, box.min[2])
      front = Math.max(front, box.max[2])
    }
    // What is in the middle is looked at from the front.
    return (min.z + max.z) / 2 < back + (front - back) * 0.33
  }

  /**
   * Frame `around` closely, from wherever the worst seen of `groups` shows best, and tell
   * how that one will look on arrival. A few candidate framings are drawn as they would be.
   */
  present(around: number[], groups: number[][], turn?: number): Showing {
    const box = this.boxOf(around)
    if (!box) return { px: 0, share: 1 }
    const center = box.min.clone().add(box.max).multiplyScalar(0.5)
    const size = box.max.clone().sub(box.min)
    const extent = Math.max(0.01, size.y, Math.hypot(size.x, size.z))
    // Around a small one there has to be something to place it by. A long one, or several
    // together, already say where they are, and need every pixel.
    const room = extent > 0.3 || around.length > groups.flat().length ? 1.08 : 1.35
    this.framed = { height: extent * room + 0.05, width: extent * 1.05 + 0.05 }
    const distance = this.distanceFor(this.framed.height, this.framed.width)
    // It is judged as it will look, not halfway to it.
    this.setInsets(this.insets)
    const tries =
      turn === undefined ? [...PROBES, ...TILTED] : [{ turn, weight: 1, dir: direction(turn) }]
    const wanted = groups.map((ids) => new Set(ids))
    const views = tries.map((t) => {
      const px = this.countFrom(center, t.dir, distance, wanted)
      return { ...t, px, least: Math.min(...px) }
    })
    // From most of what shows best on, the usual views come first.
    const enough = Math.max(...views.map((v) => v.least)) * 0.7
    const score = (v: { least: number; weight: number }) => Math.min(v.least, enough) * v.weight
    const best = views.reduce((a, b) => (score(b) > score(a) ? b : a))
    const seen = best.px
    const dir = best.dir.clone()
    const least = seen.indexOf(Math.min(...seen))
    const shares = wanted.map((group, i) => {
      const [bare = 0] = this.alone(group, () => this.countFrom(center, dir, distance, [group]))
      return bare ? Math.min(1, (seen[i] ?? 0) / bare) : 0
    })
    this.fly(center, dir, distance)
    return { px: seen[least] ?? 0, share: Math.min(...shares) }
  }

  /** Run something with the camera there, and bring it back. */
  private from<T>(target: Vector3, dir: Vector3, distance: number, run: () => T): T {
    const { position, quaternion } = this.camera
    const from = { position: position.clone(), quaternion: quaternion.clone() }
    const reach = Math.max(this.controls.minDistance, distance)
    position.copy(target).addScaledVector(dir.clone().normalize(), reach)
    this.camera.lookAt(target)
    this.aim(this.camera, this.panes()[0]?.cx ?? this.width / 2)
    try {
      return run()
    } finally {
      position.copy(from.position)
      quaternion.copy(from.quaternion)
      this.camera.updateMatrixWorld()
    }
  }

  /** CSS pixels each group would fill with the camera there, away from the panels. */
  private countFrom(target: Vector3, dir: Vector3, distance: number, groups: Set<number>[]) {
    const { pixels, w, h, scale } = this.from(target, dir, distance, () => this.numbers(TRIAL_SIZE))
    const free = this.free()
    const count = groups.map(() => 0)
    for (let y = 0; y < h; y++) {
      if (h - y < free.y * scale || h - y > (free.y + free.h) * scale) continue
      for (let x = Math.ceil(free.x * scale); x < Math.min(w, (free.x + free.w) * scale); x++) {
        const i = (y * w + x) * 4
        const id = (pixels[i] ?? 0) + (pixels[i + 1] ?? 0) * 256 - 1
        if (id < 0) continue
        groups.forEach((g, n) => {
          if (g.has(id)) count[n] = (count[n] ?? 0) + 1
        })
      }
    }
    return count.map((n) => n / scale ** 2)
  }

  /** The longest way across these pieces, in metres. */
  extentOf(ids: number[]): number {
    const box = this.boxOf(ids)
    return box ? box.max.distanceTo(box.min) : 0
  }

  centerOf(ids: number[]): Vec3 | null {
    const box = this.boxOf(ids)
    return box ? (box.min.add(box.max).multiplyScalar(0.5).toArray() as Vec3) : null
  }

  private fly(target: Vector3, dir: Vector3, distance: number, instant = false) {
    const from = new Spherical().setFromVector3(
      this.camera.position.clone().sub(this.controls.target),
    )
    const to = new Spherical().setFromVector3(dir.clone().normalize().multiplyScalar(distance))
    to.phi = Math.min(2.9, Math.max(0.25, to.phi))
    to.radius = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, to.radius))
    const turn = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta))
    this.flight = {
      fromTarget: this.controls.target.clone(),
      toTarget: target.clone(),
      from,
      to,
      turn,
      start: performance.now(),
      ms: instant || this.reducedMotion.matches ? 0 : FLIGHT_MS,
      wide: this.wide,
    }
    if (this.flight.ms === 0) this.stepFlight(performance.now())
    this.invalidate()
  }

  private stepFlight(now: number) {
    const f = this.flight
    if (!f) return
    const t = f.ms === 0 ? 1 : Math.min(1, (now - f.start) / f.ms)
    const eased = ease(t)
    const at = new Spherical(
      f.from.radius * (f.to.radius / f.from.radius) ** eased,
      f.from.phi + (f.to.phi - f.from.phi) * eased,
      f.from.theta + f.turn * eased,
    )
    this.wide = f.wide + (this.framed.width - f.wide) * eased
    this.controls.target.lerpVectors(f.fromTarget, f.toTarget, eased)
    this.camera.position.setFromSpherical(at).add(this.controls.target)
    this.camera.lookAt(this.controls.target)
    this.invalidate()
    if (t >= 1) this.flight = null
  }

  /** Where they are looking from, or will be on arrival, in degrees from the front. */
  heading(): number {
    const { offset } = this.pose()
    return (Math.atan2(offset.x, offset.z) * 180) / Math.PI
  }

  get flying() {
    return this.flight !== null
  }

  /** Where the reader is, or is going to, to come back to it with `goBack`. */
  pose(): Pose {
    const { flight, camera, controls, framed } = this
    const offset = flight
      ? new Vector3().setFromSpherical(flight.to)
      : camera.position.clone().sub(controls.target)
    return {
      target: (flight?.toTarget ?? controls.target).clone(),
      offset,
      framed: { ...framed },
      far: offset.length() / this.distanceFor(framed.height, framed.width),
    }
  }
  goBack({ target, offset, framed, far }: Pose) {
    this.framed = { ...framed }
    this.fly(target, offset, far * this.distanceFor(framed.height, framed.width))
  }

  zoom(factor: number) {
    const offset = this.camera.position.clone().sub(this.controls.target)
    this.fly(this.controls.target, offset, offset.length() * factor)
  }

  /** Slide without turning. The step follows the distance, so it feels the same at any zoom. */
  private slide(right: number, up: number) {
    const offset = this.camera.position.clone().sub(this.controls.target)
    const size = 2 * offset.length() * HALF_FOV
    const across = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion)
    this.controls.target.addScaledVector(across, right * size).addScaledVector(UP, up * size)
    this.camera.position.copy(this.controls.target).add(offset)
    this.keepInReach()
    this.invalidate()
  }

  /** Bring the target back inside the limits, and the camera with it. */
  private keepInReach() {
    const { target } = this.controls
    const [x, y, z] = clampTarget([target.x, target.y, target.z])
    const fix = new Vector3(x, y, z).sub(target)
    if (fix.lengthSq() === 0) return
    target.add(fix)
    this.camera.position.add(fix)
  }

  /** One short press or key: a fixed step. */
  nudge({ right = 0, up = 0, zoom = 0 }: Motion) {
    this.grab()
    if (right || up) this.slide(right * PRESS_STEP, up * PRESS_STEP)
    if (zoom) this.zoom(zoom > 0 ? 0.78 : 1.28)
  }

  /** Keep moving until `release`. */
  hold(motion: Motion) {
    this.grab()
    this.held = motion
  }

  release() {
    this.held = null
  }

  private stepHold(seconds: number) {
    if (!this.held) return
    const { right = 0, up = 0, zoom = 0 } = this.held
    if (right || up) this.slide(right * HOLD_SPEED * seconds, up * HOLD_SPEED * seconds)
    if (zoom) {
      const offset = this.camera.position.clone().sub(this.controls.target)
      const length = Math.min(
        this.controls.maxDistance,
        Math.max(this.controls.minDistance, offset.length() * Math.exp(-zoom * 1.3 * seconds)),
      )
      this.camera.position.copy(this.controls.target).add(offset.setLength(length))
      this.invalidate()
    }
  }

  private readonly wheel = (event: WheelEvent) => {
    if (!event.shiftKey) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // macOS turns Shift + wheel into a horizontal scroll.
    const delta = event.deltaY || event.deltaX
    this.grab()
    this.slide(0, -Math.sign(delta) * Math.min(0.12, Math.abs(delta) / 900))
  }

  /** Where the camera looks and from how far. For tests and overlays. */
  viewpoint() {
    const { x, y, z } = this.controls.target
    return {
      target: [x, y, z] as Vec3,
      distance: this.camera.position.distanceTo(this.controls.target),
    }
  }

  /** Keyboard rotation, in radians. */
  rotate(around: number, tilt: number) {
    this.flight = null
    const at = new Spherical().setFromVector3(
      this.camera.position.clone().sub(this.controls.target),
    )
    at.theta += around
    at.phi = Math.min(2.9, Math.max(0.2, at.phi + tilt))
    this.camera.position.setFromSpherical(at).add(this.controls.target)
    this.onGrab()
    this.invalidate()
  }

  /* ---------- drawing ---------- */

  readonly invalidate = () => {
    this.dirty = true
  }

  private readonly grab = () => {
    this.flight = null
    this.onGrab()
  }

  private readonly contextLost = (event: Event) => {
    event.preventDefault()
    if (!this.disposed) this.onContextLost()
  }

  private readonly measure = () => {
    const box = this.canvas.getBoundingClientRect()
    this.width = Math.max(1, box.width)
    this.height = Math.max(1, box.height)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(this.width, this.height, false)
    this.revision++
    this.invalidate()
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick)
    const seconds = Math.min(0.25, (now - this.lastTick) / 1000)
    this.lastTick = now
    this.stepGlide(now)
    this.stepFlight(now)
    this.stepHold(seconds)
    this.stepSpread(seconds)
    if (!this.flight) {
      this.controls.update()
      this.keepInReach()
    }
    if (!this.dirty) return
    this.dirty = false
    this.draw()
  }

  /** Move the optical centre to (cx, middle of the free area), so panels don't cover the body. */
  private aim(
    camera: PerspectiveCamera,
    cx: number,
    x = 0,
    y = 0,
    w = this.width,
    h = this.height,
  ) {
    const free = this.free(this.shown)
    camera.aspect = this.width / this.height
    camera.setViewOffset(
      this.width,
      this.height,
      this.width / 2 - cx + x,
      this.height / 2 - (free.y + free.h / 2) + y,
      w,
      h,
    )
    camera.updateMatrixWorld()
  }

  private syncMirror() {
    if (!this.double) return
    const offset = this.camera.position.clone().sub(this.controls.target)
    this.mirror.position.copy(this.controls.target).add(offset.applyAxisAngle(UP, Math.PI))
    this.mirror.lookAt(this.controls.target)
  }

  private light(camera: PerspectiveCamera) {
    this.eye.copy(camera.position)
    this.key.set(-0.52, 0.62, 0.72).normalize().applyQuaternion(camera.quaternion)
    this.fill.set(0.85, -0.1, 0.25).normalize().applyQuaternion(camera.quaternion)
  }

  private draw() {
    this.syncMirror()
    this.renderer.setScissorTest(false)
    this.renderer.clear()
    for (const pane of this.panes()) {
      this.aim(pane.camera, pane.cx)
      this.light(pane.camera)
      this.renderer.setScissorTest(true)
      this.renderer.setScissor(pane.x0, 0, pane.x1 - pane.x0, this.height)
      this.renderer.render(this.scene, pane.camera)
    }
    this.renderer.setScissorTest(false)
    this.onDraw()
  }

  /** The cut leaves nothing of these pieces. Its planes follow the axes, so the box is exact. */
  isCutAway(ids: number[]): boolean {
    if (!this.shared.uCutOn?.value) return false
    const box = this.boxOf(ids)
    if (!box) return false
    const { x, y, z, w } = this.cut
    const nearest = (n: number, min: number, max: number) => n * (n > 0 ? min : max)
    return (
      nearest(x, box.min.x, box.max.x) +
        nearest(y, box.min.y, box.max.y) +
        nearest(z, box.min.z, box.max.z) >
      w
    )
  }

  /**
   * A spot of these pieces that shows on the main view, for a label to point to.
   * The spot stays on the body while the camera moves, and is looked for again
   * every little while and when it stops.
   */
  anchor(ids: number[]): Anchor | null {
    if (!ids.length) return null
    const key = `${this.revision}:${ids.join()}`
    const pose = [...this.camera.position.toArray(), ...this.camera.quaternion.toArray()].join()
    const now = performance.now()
    const last = this.anchored
    if (last?.key !== key || (last.pose !== pose && now - last.at > ANCHOR_EVERY)) {
      this.anchored = { key, pose, at: now, ...this.findAnchor(ids) }
    } else if (last.pose !== pose) {
      clearTimeout(this.anchorTimer)
      this.anchorTimer = setTimeout(this.invalidate, ANCHOR_EVERY + 10)
    }
    const { is, point } = this.anchored ?? { is: 'away' as const, point: null }
    if (is !== 'seen' || !point) return { is: is === 'seen' ? 'away' : is }
    const p = point.clone().project(this.camera)
    return { is, x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height }
  }

  private findAnchor(ids: number[]): { is: Anchor['is']; point: Vector3 | null } {
    if (this.isCutAway(ids)) return { is: 'cut', point: null }
    const wanted = new Set(ids)
    const states = ids.map((id) => this.state[this.texel(id, 0) + 3])
    if (states.every((s) => s === HIDDEN)) return { is: 'away', point: null }
    // A transparent one isn't solid for anybody, but it can still be pointed at.
    if (!states.includes(SOLID)) return this.alone(wanted, () => this.lookFor(wanted))
    const found = this.lookFor(wanted)
    if (found.is !== 'away') return found
    const bare = this.alone(wanted, () => this.lookFor(wanted))
    return { is: bare.is === 'seen' ? 'covered' : 'away', point: null }
  }

  /** The main view with the number of each piece instead of its colour, upside down. */
  private numbers(longest: number) {
    const scale = Math.min(1, longest / Math.max(this.width, this.height))
    const w = Math.max(1, Math.round(this.width * scale))
    const h = Math.max(1, Math.round(this.height * scale))
    this.anchorTarget.setSize(w, h)
    const pixels = new Uint8Array(w * h * 4)
    this.withPicking(() => {
      this.renderer.setRenderTarget(this.anchorTarget)
      this.renderer.clear()
      this.renderer.render(this.scene, this.camera)
      this.renderer.readRenderTargetPixels(this.anchorTarget, 0, 0, w, h, pixels)
    })
    return { pixels, w, h, scale }
  }

  /** Where a point of a piece is now, also when they are spread apart. */
  private placed({ id, at }: Spot): Vector3 {
    const moved = new Vector3().fromArray(this.state, this.texel(id, 3))
    return new Vector3(...at).addScaledVector(moved, this.spread)
  }

  /** Look at a spot of a piece from the side it faces. False when something is over it. */
  flyToSpot(spot: Spot): boolean {
    const box = this.boxOf([spot.id])
    if (!box) return true
    const target = this.placed(spot)
    const dir = new Vector3(...spot.normal)
    // Near enough to see the spot, with enough of its piece around to know where it is.
    const size = box.max.distanceTo(box.min)
    const extent = Math.min(0.34, Math.max(0.09, size * 0.62))
    this.framed = { height: extent, width: extent }
    const distance = this.distanceFor(extent, extent)
    const sees = () => this.from(target, dir, distance, () => this.clearTo(target))
    const seen = sees()
    this.fly(target, dir, distance)
    // What the piece itself covers can't be helped by taking others away.
    return seen || !this.alone(new Set([spot.id]), sees)
  }

  /** Nothing solid between the camera and a point. */
  private clearTo(point: Vector3): boolean {
    const p = point.clone().project(this.camera)
    const [x, y] = [((p.x + 1) / 2) * this.width, ((1 - p.y) / 2) * this.height]
    const pixel = this.pixelAt(this.camera, this.panes()[0]?.cx ?? this.width / 2, x, y)
    if (!(pixel[0] ?? 0) && !(pixel[1] ?? 0)) return true
    const depth = ((pixel[2] ?? 0) + (pixel[3] ?? 0) * 256) / 2048
    const ahead = this.camera.getWorldDirection(new Vector3())
    return depth > point.clone().sub(this.camera.position).dot(ahead) - SPOT_DEPTH
  }

  /** Where a spot is on the main view. Whether it shows is looked at every little while. */
  spot(spot: Spot): Anchor {
    if (this.state[this.texel(spot.id, 0) + 3] === HIDDEN) return { is: 'away' }
    const point = this.placed(spot)
    const { x, y, z, w } = this.cut
    if (this.shared.uCutOn?.value && x * point.x + y * point.y + z * point.z > w) {
      return { is: 'cut' }
    }
    const pose = [...this.camera.position.toArray(), ...this.camera.quaternion.toArray()].join()
    const key = `${this.revision}:${spot.id}:${spot.at.join()}`
    const now = performance.now()
    const last = this.spotted
    if (last?.key !== key || (last.pose !== pose && now - last.at > ANCHOR_EVERY)) {
      this.spotted = { key, pose, at: now, seen: this.clearTo(point) }
    } else if (last.pose !== pose) {
      clearTimeout(this.anchorTimer)
      this.anchorTimer = setTimeout(this.invalidate, ANCHOR_EVERY + 10)
    }
    if (!this.spotted?.seen) return { is: 'covered' }
    const p = point.project(this.camera)
    const at = { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height }
    const free = this.free()
    const inside =
      p.z < 1 && at.x > free.x && at.x < free.x + free.w && at.y > free.y && at.y < free.y + free.h
    return inside ? { is: 'seen', ...at } : { is: 'away' }
  }

  /** Look for these pieces in the main view, away from the panels over it. */
  private lookFor(wanted: Set<number>): { is: Anchor['is']; point: Vector3 | null } {
    const { pixels, w, h, scale } = this.numbers(ANCHOR_SIZE)
    const free = this.free()
    const x1 = Math.min(free.x + free.w, this.panes()[0]?.x1 ?? this.width) * scale
    const best = bestPoint(w, h, (x, y) => {
      // The picture comes upside down.
      if (x < free.x * scale || x > x1) return false
      if (h - y < free.y * scale || h - y > (free.y + free.h) * scale) return false
      const i = (y * w + x) * 4
      return wanted.has((pixels[i] ?? 0) + (pixels[i + 1] ?? 0) * 256 - 1)
    })
    if (!best) return { is: 'away', point: null }
    const i = (best.y * w + best.x) * 4
    const depth = ((pixels[i + 2] ?? 0) + (pixels[i + 3] ?? 0) * 256) / 2048
    const eye = this.camera.position
    const ray = new Vector3(((best.x + 0.5) / w) * 2 - 1, ((best.y + 0.5) / h) * 2 - 1, 0.5)
      .unproject(this.camera)
      .sub(eye)
      .normalize()
    const ahead = this.camera.getWorldDirection(new Vector3())
    return { is: 'seen', point: ray.multiplyScalar(depth / ray.dot(ahead)).add(eye) }
  }

  /** Run something as if these pieces were the only ones. */
  private alone<T>(wanted: Set<number>, run: () => T): T {
    const saved = this.state.slice(0, STATE_WIDTH * STATE_ROWS * 4)
    const shown = this.meshes.map((m) => m.mesh.visible)
    for (const id of this.bounds.keys()) {
      this.state[this.texel(id, 0) + 3] = wanted.has(id) ? SOLID : HIDDEN
    }
    // Pieces that aren't solid now live in meshes that were skipped.
    for (const m of this.meshes) m.mesh.visible = !m.ghost
    this.stateTexture.needsUpdate = true
    try {
      return run()
    } finally {
      this.state.set(saved)
      this.stateTexture.needsUpdate = true
      this.meshes.forEach((m, i) => {
        m.mesh.visible = shown[i] ?? false
      })
    }
  }

  /* ---------- picking ---------- */

  /** Draw piece numbers instead of colours while `run` reads them back. */
  private withPicking(run: () => void) {
    const shown = this.meshes.map((m) => m.mesh.visible)
    for (const m of this.meshes) {
      if (m.pick) m.mesh.material = m.pick
      else m.mesh.visible = false
    }
    try {
      run()
    } finally {
      this.meshes.forEach((m, i) => {
        m.mesh.material = m.draw
        m.mesh.visible = shown[i] ?? false
      })
      this.renderer.setRenderTarget(null)
    }
  }

  /** One pixel of a pane, as piece number and depth. */
  private pixelAt(camera: PerspectiveCamera, cx: number, x: number, y: number): Uint8Array {
    this.aim(camera, cx, x - 0.5, y - 0.5, 1, 1)
    const pixel = new Uint8Array(4)
    this.withPicking(() => {
      this.renderer.setRenderTarget(this.pickTarget)
      this.renderer.clear()
      this.renderer.render(this.scene, camera)
      this.renderer.readRenderTargetPixels(this.pickTarget, 0, 0, 1, 1, pixel)
    })
    this.aim(camera, cx)
    return pixel
  }

  /** The solid piece under a point of the canvas, in CSS pixels. */
  pick(x: number, y: number): number | null {
    const pane = this.panes().find((p) => x >= p.x0 && x <= p.x1)
    if (!pane) return null
    this.syncMirror()
    const pixel = this.pixelAt(pane.camera, pane.cx, x, y)
    const code = (pixel[0] ?? 0) + (pixel[1] ?? 0) * 256
    return code ? code - 1 : null
  }

  /** The piece in the middle of the view, for the keyboard. */
  pickCenter(): number | null {
    const free = this.free()
    return this.pick(this.panes()[0]?.cx ?? this.width / 2, free.y + free.h / 2)
  }

  /** Of the pieces that count, the one that shows closest to the middle of the view. */
  pickNearCenter(counts: (id: number) => boolean): number | null {
    const { pixels, w, h, scale } = this.numbers(TRIAL_SIZE)
    const free = this.free()
    const cx = (this.panes()[0]?.cx ?? this.width / 2) * scale
    const cy = h - (free.y + free.h / 2) * scale
    let best: number | null = null
    let nearest = Number.POSITIVE_INFINITY
    for (let y = 0; y < h; y++) {
      if (h - y < free.y * scale || h - y > (free.y + free.h) * scale) continue
      for (let x = Math.ceil(free.x * scale); x < Math.min(w, (free.x + free.w) * scale); x++) {
        const i = (y * w + x) * 4
        const id = (pixels[i] ?? 0) + (pixels[i + 1] ?? 0) * 256 - 1
        const away = (x - cx) ** 2 + (y - cy) ** 2
        if (id < 0 || away >= nearest || !counts(id)) continue
        best = id
        nearest = away
      }
    }
    return best
  }

  private visiblePixels(
    wanted: Set<number>,
    center: Vector3,
    radius: number,
    dir: Vector3,
    alone = false,
  ): number {
    if (alone) {
      return this.alone(wanted, () => this.visiblePixels(wanted, center, radius, dir))
    }
    const pixels = new Uint8Array(PROBE_SIZE * PROBE_SIZE * 4)
    this.placeProbe(center, dir, radius * 5.2)
    this.withPicking(() => {
      this.renderer.setRenderTarget(this.probeTarget)
      this.renderer.clear()
      this.renderer.render(this.scene, this.probe)
      this.renderer.readRenderTargetPixels(this.probeTarget, 0, 0, PROBE_SIZE, PROBE_SIZE, pixels)
    })
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (wanted.has((pixels[i] ?? 0) + (pixels[i + 1] ?? 0) * 256 - 1)) count++
    }
    return count
  }

  private placeProbe(center: Vector3, dir: Vector3, distance: number) {
    this.probe.position.copy(center).addScaledVector(dir, distance)
    this.probe.lookAt(center)
    this.probe.updateMatrixWorld()
  }

  /** A picture of whatever is painted now, drawn at twice the size and reduced. */
  thumbnail(center: Vec3, height: number, turn: number, size: number): string {
    const big = size * 2
    const target = new WebGLRenderTarget(big, big)
    const pixels = new Uint8Array(big * big * 4)
    this.placeProbe(new Vector3(...center), direction(turn).normalize(), height / 2 / HALF_FOV)
    this.light(this.probe)
    this.renderer.setRenderTarget(target)
    this.renderer.clear()
    this.renderer.render(this.scene, this.probe)
    this.renderer.readRenderTargetPixels(target, 0, 0, big, big, pixels)
    this.renderer.setRenderTarget(null)
    target.dispose()

    const full = document.createElement('canvas')
    full.width = full.height = big
    const image = new ImageData(big, big)
    const row = big * 4
    for (let y = 0; y < big; y++) {
      image.data.set(pixels.subarray(y * row, (y + 1) * row), (big - 1 - y) * row)
    }
    full.getContext('2d')?.putImageData(image, 0, 0)
    const small = document.createElement('canvas')
    small.width = small.height = size
    const context = small.getContext('2d')
    if (!context) return ''
    context.imageSmoothingQuality = 'high'
    context.drawImage(full, 0, 0, size, size)
    this.invalidate()
    return small.toDataURL('image/webp', 0.85)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.frame)
    clearTimeout(this.anchorTimer)
    this.resizeObserver.disconnect()
    this.canvas.removeEventListener('wheel', this.wheel)
    this.canvas.removeEventListener('webglcontextlost', this.contextLost)
    this.controls.removeEventListener('start', this.grab)
    this.controls.removeEventListener('change', this.invalidate)
    this.controls.dispose()
    for (const m of this.meshes) {
      this.scene.remove(m.mesh)
      m.mesh.geometry.dispose()
      m.draw.dispose()
      m.pick?.dispose()
    }
    this.meshes.length = 0
    this.systems.clear()
    this.bounds.clear()
    this.colors.clear()
    this.stateTexture.dispose()
    this.away.dispose()
    this.pickTarget.dispose()
    this.probeTarget.dispose()
    this.anchorTarget.dispose()
    this.renderer.dispose()
    // Browsers allow only a handful of live contexts: give this one back now.
    this.renderer.forceContextLoss()
  }
}

function boundsOf(positions: Uint16Array, first: number, count: number): Bounds {
  const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
  const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (let v = first; v < first + count; v++) {
    for (const axis of [0, 1, 2] as const) {
      const at = ((positions[v * 3 + axis] ?? 0) / 65535) * SCALE - ORIGIN[axis]
      if (at < min[axis]) min[axis] = at
      if (at > max[axis]) max[axis] = at
    }
  }
  return { min, max }
}
