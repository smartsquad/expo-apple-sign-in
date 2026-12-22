import vm from 'node:vm'

import { EWebRedirectStorage as EKeys } from '../../server'

export function runBridge(html: string, storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  const json = html.match(/id="expo-apple-sign-in-post">(.*?)<\/script>/s)![1]
  const scripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)]
  expect(html.match(/<\/script>/g)).toHaveLength(2)
  expect(json).not.toMatch(/[<\u2028\u2029]/)
  const setItem = jest.fn(storage?.setItem)
  const replace = jest.fn()
  vm.runInNewContext(scripts[0][1], {
    sessionStorage: storage && { setItem, getItem: storage.getItem },
    document: {
      getElementById: (id: string) =>
        id === 'expo-apple-sign-in-post' ? { textContent: json } : null,
    },
    location: { replace },
  })
  expect(replace).toHaveBeenCalledTimes(1)
  expect(setItem.mock.calls).toEqual(storage ? [[EKeys.result, json]] : [])

  return { posted: JSON.parse(json), destination: replace.mock.calls[0][0] }
}
