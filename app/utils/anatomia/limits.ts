import type { Vec3 } from './types'

/** How far the point being looked at may travel, in metres, so the body is never lost. */
export const TARGET_LIMITS = {
  min: [-0.5, -0.02, -0.3] as Vec3,
  max: [0.5, 1.76, 0.3] as Vec3,
}

export function clampTarget([x, y, z]: Vec3): Vec3 {
  const { min, max } = TARGET_LIMITS
  return [
    Math.min(max[0], Math.max(min[0], x)),
    Math.min(max[1], Math.max(min[1], y)),
    Math.min(max[2], Math.max(min[2], z)),
  ]
}
