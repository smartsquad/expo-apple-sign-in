import * as fc from 'fast-check'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Platform, Pressable } from 'react-native'

import { AppleLogo } from '../apple-logo'
import { APPLE_MARK_PATH, APPLE_MARK_VIEW_BOX, APPLE_MARK_PNG_DATA_URI } from '../apple-mark'

it('applies the web button and label styles before the browser hydrates', () => {
  // Platform.select runs when the button module loads.
  Platform.OS = 'web'
  const { AppleButton }: typeof import('../apple-button') = require('../apple-button')
  renderToStaticMarkup(createElement(AppleButton))
  const { style, children } = jest.mocked(Pressable).mock.calls[0][0]
  if (typeof style !== 'function') {
    throw new Error('Expected the pressable style callback.')
  }
  expect(style({ pressed: false })).toContainEqual(
    expect.objectContaining({ cursor: 'pointer', userSelect: 'none' })
  )
  expect(children).toMatchObject({
    props: {
      children: [
        expect.anything(),
        { props: { style: expect.arrayContaining([expect.objectContaining({ wordSpacing: 1 })]) } },
      ],
    },
  })
})

describe('apple mark', () => {
  it('uses a 24x24 view box so the bitten apple is not clipped', () => {
    Platform.OS = 'web'
    expect(AppleLogo({ color: '#000000' }).props).toMatchObject({ width: 18, height: 18 })
    expect(APPLE_MARK_VIEW_BOX).toBe('0 0 24 24')
    expect(APPLE_MARK_PATH.startsWith('M18.71 19.5')).toBe(true)
    expect(APPLE_MARK_PATH.includes('M13 3.5')).toBe(true)
  })

  it.each(['web', 'ios', 'android'] as const)(
    'renders the requested fill and size on %s',
    async (os) => {
      Platform.OS = os
      await fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 256 }),
          fc.integer({ min: 0, max: 0xffffff }),
          (size, rgb) => {
            const color = '#' + rgb.toString(16).padStart(6, '0')
            const mark = AppleLogo({ color, size })
            if (os === 'web') {
              expect(mark.props).toMatchObject({
                viewBox: APPLE_MARK_VIEW_BOX,
                width: size,
                height: size,
                children: { type: 'path', props: { d: APPLE_MARK_PATH, fill: color } },
              })
            } else {
              expect(mark.props).toMatchObject({
                tintColor: color,
                source: { uri: APPLE_MARK_PNG_DATA_URI },
                style: [{ width: size, height: size }, undefined],
              })
            }
          }
        )
      )
    }
  )

  it('is the mark imported by the docs playground', () => {
    const vue = readFileSync(
      join(__dirname, '../../docs/.vitepress/theme/components/AppleButtonPlayground.vue'),
      'utf8'
    )
    expect(vue).toContain("from '../../../../src/apple-mark'")
    expect(vue).toContain('APPLE_MARK_PATH')
    expect(vue).toContain('APPLE_MARK_VIEW_BOX')
  })
})
