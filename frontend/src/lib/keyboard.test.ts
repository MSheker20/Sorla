import { expect, it, vi } from 'vitest'

import { installSelectEscape, optionTypes } from './keyboard'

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

it("Mac'te yazı alanındaki Option+harf/rakam yazıya sayılır; ok tuşu, düğme ve Windows sayılmaz", () => {
  const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)')
  document.body.innerHTML = '<div contenteditable="true"><b></b></div><input /><input type="radio" /><button></button>'
  const types = (selector: string, code: string): boolean => optionTypes({ altKey: true, code, target: document.querySelector(selector) })
  expect([types('b', 'Digit3'), types('input', 'KeyQ')]).toEqual([true, true])
  expect([types('input', 'ArrowUp'), types('[type=radio]', 'Digit3'), types('button', 'KeyQ')]).toEqual([false, false, false])
  ua.mockReturnValue('Mozilla/5.0 (Windows NT 10.0)')
  expect(types('input', 'KeyQ')).toBe(false)
  ua.mockRestore()
})
