import { useEffect, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import type Point from '@arcgis/core/geometry/Point.js'

type Props = { sceneRef: RefObject<HTMLArcgisSceneElement | null>; ready: boolean }

export function SightView({ sceneRef, ready }: Props) {
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !ready) return
    let savedView: { fov: number; position: Point } | null = null
    let sightFov: number | null = null
    setEnabled(false)
    const cameraWatch = reactiveUtils.watch(() => scene.camera.fov, fov => {
      if (sightFov !== null && Math.abs(fov - sightFov) > 0.000001) {
        savedView = null
        sightFov = null
        setEnabled(false)
      }
    })

    const keydown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || event.repeat || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (event.composedPath().some(target => target instanceof HTMLElement &&
        (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"]')))) return
      event.preventDefault()
      event.stopPropagation()
      try {
        const camera = scene.camera.clone()
        const entry = { fov: camera.fov, position: camera.position.clone() }
        const entering = savedView === null
        const normalFov = savedView?.fov ?? camera.fov
        camera.fov = entering
          ? Math.max(1, 2 * Math.atan(Math.tan(normalFov * Math.PI / 360) / 4) * 180 / Math.PI)
          : normalFov
        if (savedView) camera.position = savedView.position.clone()
        scene.camera = camera
        savedView = entering ? entry : null
        sightFov = entering ? camera.fov : null
        setEnabled(entering)
        setError('')
      } catch (cause) {
        setError(`Sight unavailable: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
    }

    // Intercept the shortcut before the scene's keyboard navigation controller.
    window.addEventListener('keydown', keydown, true)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      cameraWatch.remove()
      if (savedView !== null && sceneRef.current === scene) {
        const camera = scene.camera.clone()
        camera.fov = savedView.fov
        camera.position = savedView.position.clone()
        scene.camera = camera
      }
    }
  }, [sceneRef, ready])

  return (
    <>
      {enabled && (
        <>
          <div className="sight-overlay" aria-hidden="true">
            <div className="sight-lens"><span className="sight-dot" /></div>
          </div>
          <div className="sight-status" role="status">4x sight · Z to exit</div>
        </>
      )}
      {error && <div className="sight-status sight-error" role="alert">{error}</div>}
    </>
  )
}
