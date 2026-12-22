import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { isNavigationAbort } from './navigation'

test('recognizes interrupted navigation without hiding other errors', () => {
  assert.equal(isNavigationAbort({ name: 'AbortError', message: 'Aborted' }), true)
  assert.equal(isNavigationAbort(new DOMException('Aborted', 'AbortError')), true)
  assert.equal(isNavigationAbort(new Error('Navigation failed')), false)
  assert.equal(isNavigationAbort(null), false)
})
