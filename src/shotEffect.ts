export async function playShot(
  host: HTMLElement,
  target: { x: number; y: number },
  hasImpact: boolean,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const bullet = document.createElement('span')
  const impact = document.createElement('span')
  bullet.className = 'shot-bullet'
  impact.className = 'shot-impact'
  const start = { x: host.clientWidth * 0.5, y: host.clientHeight - 24 }
  const angle = Math.atan2(target.y - start.y, target.x - start.x) * 180 / Math.PI
  const transform = (point: { x: number; y: number }, scale: number) =>
    `translate(${point.x}px, ${point.y}px) rotate(${angle}deg) scaleX(${scale})`
  let animation: Animation | undefined
  const cancel = () => animation?.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    host.append(bullet)
    animation = bullet.animate([
      { transform: transform(start, 1.5), opacity: 1 },
      { transform: transform(target, 0.35), opacity: 1 },
    ], { duration: 180, easing: 'ease-in', fill: 'forwards' })
    await animation.finished
    signal.throwIfAborted()
    bullet.remove()
    if (hasImpact) {
      impact.style.left = `${target.x}px`
      impact.style.top = `${target.y}px`
      host.append(impact)
      animation = impact.animate([
        { transform: 'scale(0.3)', opacity: 1 },
        { transform: 'scale(1.4)', opacity: 0 },
      ], { duration: 160, easing: 'ease-out', fill: 'forwards' })
      await animation.finished
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    bullet.remove()
    impact.remove()
  }
}
