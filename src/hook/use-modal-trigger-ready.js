'use client'

import {useEffect, useState} from 'react'

// DSFR attaches its click handler after React hydration. A server-rendered
// trigger can otherwise look actionable and lose the user's first click.
export function useModalTriggerReady(modal) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const trigger = document.getElementById(modal.buttonProps.id)
    if (!trigger) return
    const attribute = 'data-fr-js-modal-button'
    const update = () => setReady(trigger.hasAttribute(attribute))
    const observer = new MutationObserver(update)
    observer.observe(trigger, {attributes: true, attributeFilter: [attribute]})
    update()
    return () => observer.disconnect()
  }, [modal])
  return ready
}
