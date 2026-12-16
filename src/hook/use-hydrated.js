import {useSyncExternalStore} from 'react'

const subscribe = () => () => {}
const onClient = () => true
const onServer = () => false

export function useHydrated() {
  return useSyncExternalStore(subscribe, onClient, onServer)
}
