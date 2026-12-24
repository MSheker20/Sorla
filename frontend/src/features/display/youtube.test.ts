import { describe, expect, it } from 'vitest'

import { parsePlayerMessage } from './youtube'

describe('parsePlayerMessage', () => {
  it('olay adını ve oynatıcı durumunu çözer', () => {
    expect(parsePlayerMessage('{"event":"onReady"}')).toEqual({ event: 'onReady' })
    expect(parsePlayerMessage('{"event":"infoDelivery","info":{"playerState":1,"currentTime":3,"duration":212.5}}')).toEqual({ event: 'infoDelivery', state: 1, time: 3, duration: 212.5 })
    expect(parsePlayerMessage('{"event":"initialDelivery","info":{"videoData":{}}}')).toEqual({ event: 'initialDelivery' })
  })
  it('çözülemeyen mesajı yok sayar', () => {
    expect(parsePlayerMessage('not json')).toBeNull()
    expect(parsePlayerMessage({ event: 'x' })).toBeNull()
    expect(parsePlayerMessage('{"info":{}}')).toBeNull()
  })
})
