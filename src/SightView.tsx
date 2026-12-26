import { useEffect, useRef, useState, type RefObject } from 'react'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils.js'
import type Point from '@arcgis/core/geometry/Point.js'
import type { NavigationActionMapProperties } from '@arcgis/core/views/navigation/NavigationActionMap.js'
import { aimDirection, zoomFieldOfView } from './sightAim'

type Props = {
  sceneRef: RefObject<HTMLArcgisSceneElement | null>
  ready: boolean
  onEnabledChange: (enabled: boolean) => void
}

export function SightView({ sceneRef, ready, onEnabledChange }: Props) {
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState('')
  const [magnification, setMagnification] = useState(4)
  const [touchMode, setTouchMode] = useState(false)
  const toggleSight = useRef<() => void>(() => {})
  const changeZoom = useRef<(delta: number) => void>(() => {})

  useEffect(() => {
    const element = sceneRef.current
    if (!element || !ready) return
    const scene = element
    let active = true
    let revision = 0
    let pending = false
    let frame: number | undefined
    let movementX = 0
    let movementY = 0
    let savedView: {
      fov: number; position: Point; gamepad: boolean; momentum: boolean; actions: NavigationActionMapProperties
    } | null = null
    let sightFov: number | null = null
    let unlocked = false
    let pointer: { id: number; x: number; y: number; startX: number; startY: number; dragged: boolean } | null = null
    setEnabled(false)
    onEnabledChange(false)

    function exit(restore = true) {
      revision++
      pending = false
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      movementX = movementY = 0
      const saved = savedView
      savedView = null
      sightFov = null
      pointer = null
      if (saved && sceneRef.current === scene) {
        scene.navigation.gamepad.enabled = saved.gamepad
        scene.navigation.momentumEnabled = saved.momentum
        scene.navigation.actionMap = saved.actions
        if (restore) {
          const camera = scene.camera.clone()
          camera.fov = saved.fov
          camera.position = saved.position.clone()
          scene.camera = camera
        }
      }
      if (document.pointerLockElement === scene) document.exitPointerLock()
      if (active) {
        setEnabled(false)
        setTouchMode(false)
        onEnabledChange(false)
      }
    }

    function fail(cause: unknown) {
      exit()
      if (active) setError(`Sight unavailable: ${cause instanceof Error ? cause.message : String(cause)}`)
    }

    async function enter(lockPointer = true) {
      const request = ++revision
      pending = true
      try {
        if (!scene.view.ready || !scene.camera) throw new Error('The scene is not ready for sight mode.')
        scene.view.animation?.stop()
        const camera = scene.camera.clone()
        const actions = scene.navigation.actionMap
        const entry = {
          fov: camera.fov, position: camera.position.clone(),
          gamepad: scene.navigation.gamepad.enabled, momentum: scene.navigation.momentumEnabled,
          actions: {
            dragPrimary: actions.dragPrimary, dragSecondary: actions.dragSecondary,
            dragTertiary: actions.dragTertiary, mouseWheel: actions.mouseWheel,
          },
        }
        unlocked = !lockPointer
        if (lockPointer) await scene.requestPointerLock()
        if (!active || request !== revision) {
          if (document.pointerLockElement === scene) document.exitPointerLock()
          return
        }
        savedView = entry
        sightFov = Math.max(1, 2 * Math.atan(Math.tan(entry.fov * Math.PI / 360) / 4) * 180 / Math.PI)
        scene.navigation.gamepad.enabled = false
        scene.navigation.momentumEnabled = false
        scene.navigation.actionMap = { dragPrimary: 'none', dragSecondary: 'none', dragTertiary: 'none', mouseWheel: 'none' }
        camera.fov = sightFov
        scene.camera = camera
        setMagnification(Math.tan(entry.fov * Math.PI / 360) / Math.tan(sightFov * Math.PI / 360))
        setEnabled(true)
        setTouchMode(!lockPointer)
        onEnabledChange(true)
        setError('')
      } catch (cause) {
        if (active && request === revision) fail(cause)
      } finally {
        if (request === revision) pending = false
      }
    }

    toggleSight.current = () => {
      if (savedView || pending) exit()
      else void enter(false)
    }

    const cameraWatch = reactiveUtils.watch(() => scene.camera?.fov, fov => {
      if (sightFov !== null && fov != null && Math.abs(fov - sightFov) > 0.000001) {
        exit(false)
      }
    })

    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return
      if (event.composedPath().some(target => target instanceof HTMLElement &&
        (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"]')))) return
      const key = event.key.toLowerCase()
      if (key !== 'z') {
        if (savedView && (key === 'escape' || key === 'tab')) exit()
        if (savedView && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright',
          'w', 'a', 's', 'd', 'j', 'u', 'p', 'n', 'b', '+', '-', '='].includes(key)) {
          event.preventDefault()
          event.stopPropagation()
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (savedView || pending) exit()
      else void enter()
    }

    function aim() {
      frame = undefined
      if (!savedView || sightFov === null) return
      try {
        const camera = scene.camera.clone()
        const direction = aimDirection(camera, movementX, movementY, Math.hypot(scene.clientWidth, scene.clientHeight))
        movementX = movementY = 0
        camera.position = savedView.position.clone()
        camera.heading = direction.heading
        camera.tilt = direction.tilt
        scene.camera = camera
      } catch (cause) {
        fail(cause)
      }
    }
    const move = (event: MouseEvent) => {
      if (!savedView || document.pointerLockElement !== scene) return
      movementX += event.movementX
      movementY += event.movementY
      if (frame === undefined && (movementX || movementY)) frame = requestAnimationFrame(aim)
    }
    function adjustZoom(delta: number) {
      if (!savedView || sightFov === null) return
      try {
        const camera = scene.camera.clone()
        sightFov = zoomFieldOfView(sightFov, delta, savedView.fov)
        camera.fov = sightFov
        camera.position = savedView.position.clone()
        scene.camera = camera
        setMagnification(Math.tan(savedView.fov * Math.PI / 360) / Math.tan(sightFov * Math.PI / 360))
      } catch (cause) {
        fail(cause)
      }
    }
    changeZoom.current = adjustZoom
    const zoom = (event: WheelEvent) => {
      if (!savedView || (!unlocked && document.pointerLockElement !== scene)) return
      event.preventDefault()
      event.stopPropagation()
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scene.clientHeight : 1
      adjustZoom(event.deltaY * unit)
    }
    const pointerStart = (event: PointerEvent) => {
      if (!savedView || !unlocked || event.button !== 0 || pointer ||
          !(event.target instanceof Element) || !scene.parentElement?.contains(event.target) ||
          event.composedPath().some(target => target instanceof Element && target.matches('button')) ||
          event.target.closest('.scene-readout-selected')) return
      event.preventDefault()
      pointer = {
        id: event.pointerId, x: event.clientX, y: event.clientY,
        startX: event.clientX, startY: event.clientY, dragged: false,
      }
    }
    const pointerMove = (event: PointerEvent) => {
      if (!pointer || pointer.id !== event.pointerId) return
      event.preventDefault()
      movementX += event.clientX - pointer.x
      movementY += event.clientY - pointer.y
      pointer = {
        ...pointer, x: event.clientX, y: event.clientY,
        dragged: pointer.dragged || Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 6,
      }
      if (frame === undefined && (movementX || movementY)) frame = requestAnimationFrame(aim)
    }
    const pointerEnd = (event: PointerEvent) => {
      if (pointer?.id !== event.pointerId) return
      const pressed = pointer
      pointer = null
      if (event.type === 'pointercancel' || pressed.dragged ||
          Math.hypot(event.clientX - pressed.startX, event.clientY - pressed.startY) > 6) return
      const bounds = scene.getBoundingClientRect()
      const radius = Math.min(scene.clientWidth, scene.clientHeight) * 0.41
      const withinScope = (x: number, y: number) =>
        Math.hypot(x - bounds.left - scene.clientWidth / 2, y - bounds.top - scene.clientHeight / 2) <= radius
      if (withinScope(pressed.startX, pressed.startY) && withinScope(event.clientX, event.clientY)) {
        scene.dispatchEvent(new Event('sight-fire'))
      }
    }
    const blockNavigation = (event: Event) => {
      if (!savedView || (!unlocked && document.pointerLockElement !== scene)) return
      if (unlocked && (!(event.target instanceof Element) || !scene.parentElement?.contains(event.target) ||
          event.target.closest('button, .scene-readout-selected'))) return
      event.preventDefault()
      event.stopPropagation()
    }
    const blockGesture = (event: CustomEvent<{ stopPropagation(): void }>) => {
      if (savedView) event.detail.stopPropagation()
    }
    const lockChanged = () => {
      if (!unlocked && document.pointerLockElement !== scene && (savedView || pending)) exit()
    }
    const blur = () => { if (savedView) exit() }
    const blockedEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'] as const
    const blockedGestures = ['arcgisViewDrag', 'arcgisViewMouseWheel', 'arcgisViewDoubleClick', 'arcgisViewKeyDown'] as const

    // Intercept the shortcut before the scene's keyboard navigation controller.
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('blur', blur)
    document.addEventListener('mousemove', move)
    document.addEventListener('wheel', zoom, { capture: true, passive: false })
    document.addEventListener('pointerlockchange', lockChanged)
    document.addEventListener('pointerdown', pointerStart, { capture: true, passive: false })
    document.addEventListener('pointermove', pointerMove, { capture: true, passive: false })
    document.addEventListener('pointerup', pointerEnd, true)
    document.addEventListener('pointercancel', pointerEnd, true)
    for (const type of blockedEvents) document.addEventListener(type, blockNavigation, { capture: true, passive: false })
    for (const type of blockedGestures) scene.addEventListener(type, blockGesture)
    return () => {
      active = false
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('blur', blur)
      document.removeEventListener('mousemove', move)
      document.removeEventListener('wheel', zoom, true)
      document.removeEventListener('pointerlockchange', lockChanged)
      document.removeEventListener('pointerdown', pointerStart, true)
      document.removeEventListener('pointermove', pointerMove, true)
      document.removeEventListener('pointerup', pointerEnd, true)
      document.removeEventListener('pointercancel', pointerEnd, true)
      toggleSight.current = () => {}
      changeZoom.current = () => {}
      for (const type of blockedEvents) document.removeEventListener(type, blockNavigation, true)
      for (const type of blockedGestures) scene.removeEventListener(type, blockGesture)
      cameraWatch.remove()
      exit()
    }
  }, [sceneRef, sceneRef.current, ready, onEnabledChange])

  return (
    <>
      {enabled && (
        <>
          <div className="sight-overlay" aria-hidden="true">
            <div className="sight-lens">
              <span className="sight-dot" />
              <span className="sight-magnification">{magnification.toFixed(1)}x</span>
            </div>
          </div>
          {touchMode ? (
            <div className="sight-mobile-tools">
              <div className="sight-controls" aria-label="Sight zoom">
                <button type="button" aria-label="Zoom sight in" onClick={() => changeZoom.current(-150)}>+</button>
                <button type="button" aria-label="Close sight mode" onClick={() => toggleSight.current()}>×</button>
                <button type="button" aria-label="Zoom sight out" onClick={() => changeZoom.current(150)}>−</button>
              </div>
              <div className="sight-status" role="status">
                {magnification.toFixed(1)}x · Drag to aim · Tap scope to select · + / − to zoom
              </div>
            </div>
          ) : (
            <div className="sight-status" role="status">
              {magnification.toFixed(1)}x · Mouse to aim · Wheel to zoom · Z / Esc to exit
            </div>
          )}
        </>
      )}
      {error && <div className="sight-status sight-error" role="alert">{error}</div>}
      <button
        type="button"
        className="hud-crosshair"
        aria-label={enabled ? 'Exit sight mode' : 'Enter sight mode'}
        aria-pressed={enabled}
        disabled={!ready}
        onClick={() => toggleSight.current()}
      >
        <span className="crosshair-center" aria-hidden="true">⊕</span>
      </button>
    </>
  )
}
