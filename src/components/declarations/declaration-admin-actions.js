'use client'

import {useId, useMemo, useRef, useState} from 'react'
import {useRouter} from '@bprogress/next/app'
import {useModalTriggerReady} from '@/hook/use-modal-trigger-ready.js'
import {createModal} from '@codegouvfr/react-dsfr/Modal'
import {replayDeclarationAction} from '@/server/actions/declarations.js'

export default function DeclarationAdminActions({declarationCode, declarationId, onSuccess, sourceId}) {
  const router = useRouter()
  const id = useId().replaceAll(':', '')
  const modal = useMemo(() => createModal({id: `replay-declaration-${id}`, isOpenedByDefault: false}), [id])
  const ready = useModalTriggerReady(modal)
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState(null)
  const [replayed, setReplayed] = useState(false)

  async function replay() {
    if (lock.current) return
    lock.current = true
    setPending(true)
    setError(null)
    try {
      const result = await replayDeclarationAction({declarationId, sourceId})
      if (!result.success) {
        setError(result.error || 'La déclaration n’a pas pu être rejouée.')
        return
      }
      modal.close()
      setReplayed(true)
      onSuccess?.()
      router.refresh({showProgress: false})
    } catch {
      setError('Le rejeu n’a pas pu être confirmé. Vérifiez le statut de la déclaration.')
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return <>
    <button disabled={!ready} type='button' className='fr-btn fr-btn--sm fr-btn--secondary fr-icon-refresh-line fr-btn--icon-left' {...modal.buttonProps}>Rejouer</button>
    {replayed && <p role='status' className='fr-text--xs'>Retraitement demandé à l’orchestrateur.</p>}
    <modal.Component title='Rejouer par l’orchestrateur' buttons={[
      {children: 'Annuler', priority: 'secondary', disabled: pending},
      {children: pending ? 'Rejeu…' : 'Rejouer la déclaration', disabled: pending, doClosesModal: false, onClick: replay}
    ]}>
      <p>Les données du précédent traitement de la déclaration {declarationCode && `n°${declarationCode} `}seront remplacées à la fin du retraitement.</p>
      {error && <p role='alert'>{error}</p>}
    </modal.Component>
  </>
}
