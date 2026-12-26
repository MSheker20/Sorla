import { expect, it, vi } from 'vitest'

import { installSelectEscape } from './keyboard'

it('seçim listesindeki Esc arkadaki pencereye gitmez, başka tuş ve başka öğe gider', () => {
  installSelectEscape()
  document.body.innerHTML = '<div><select><option>a</option></select><button></button></div>'
  const behind = vi.fn()
  document.querySelector('div')?.addEventListener('keydown', behind)
  const press = (selector: string, key: string): void => {
    document.querySelector(selector)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }
  press('option', 'Escape')
  expect(behind).not.toHaveBeenCalled()
  press('option', 'ArrowDown')
  press('button', 'Escape')
  expect(behind).toHaveBeenCalledTimes(2)
})
