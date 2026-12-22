export function aimDirection(
  camera: { heading: number; tilt: number; fov: number },
  movementX: number,
  movementY: number,
  viewportDiagonal: number,
) {
  if (!Number.isFinite(viewportDiagonal) || viewportDiagonal <= 0) {
    throw new Error('The sight viewport has no usable size.')
  }

  const sensitivity = 360 * Math.tan(camera.fov * Math.PI / 360) / (Math.PI * viewportDiagonal)
  return {
    heading: ((camera.heading + movementX * sensitivity) % 360 + 360) % 360,
    tilt: Math.max(1, Math.min(179, camera.tilt - movementY * sensitivity)),
  }
}

export function zoomFieldOfView(fov: number, wheelDelta: number, normalFov: number) {
  const scale = Math.exp(Math.max(-1, Math.min(1, wheelDelta * 0.0015)))
  return Math.max(1, Math.min(normalFov, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * scale) * 180 / Math.PI))
}
