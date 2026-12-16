'use client'

import {useRef, useState} from 'react'
import {useRouter} from 'next/navigation'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {Input} from '@codegouvfr/react-dsfr/Input'

import {useHydrated} from '@/hook/use-hydrated.js'
import {getErrorMessage} from '@/lib/action-errors.js'
import {formatVerificationDate, verificationEventLabel} from '@/lib/declaration-verification.js'
import {verifyDeclarationAction} from '@/server/actions/declarations.js'

function EventDetails({event, reunion}) {
  const date = formatVerificationDate(event.occurredAt, reunion)
  const recordedAt = formatVerificationDate(event.createdAt, reunion)
  return (
    <span className='break-words'>
      <strong>{verificationEventLabel(event)}</strong>
      {event.author && event.action !== 'IMPORT' && <> par {event.author}</>}
      {event.author && event.action === 'IMPORT' && <> · {event.author}</>}
      {!date && recordedAt && <> · Import enregistré le <time dateTime={event.createdAt}>{recordedAt}</time> (heure de {reunion ? 'La Réunion' : 'Paris'})</>}
      {date && <> le <time dateTime={event.occurredAt}>{date}</time> (heure de {reunion ? 'La Réunion' : 'Paris'})</>}
    </span>
  )
}

export default function VerificationPanel({declaration, sourceId, reunion}) {
  const router = useRouter()
  const hydrated = useHydrated()
  const lock = useRef(false)
  const [pending, setPending] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const {canVerify, verificationEvents: events = [], verificationRevision, verificationStatus} = declaration
  const latest = events.find(event => event.action !== 'NOTE')
  const editable = canVerify === true && Number.isInteger(verificationRevision)
  if (!editable && !events.length) return null

  async function record(action) {
    if (lock.current) return
    lock.current = true
    setPending(true)
    setSaved(false)
    setError(null)
    try {
      const result = await verifyDeclarationAction({
        declarationId: declaration.id, sourceId, action, revision: verificationRevision, note
      })
      if (!result.success) {
        if (result.code === 409) {
          setError('La vérification a changé. Consultez le dernier statut avant de réessayer.')
          router.refresh()
        } else {
          setError(getErrorMessage(result))
        }
        return
      }
      setNote('')
      setSaved(true)
    } catch (error) {
      setError(getErrorMessage(error))
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return (
    <section inert={!hydrated} aria-label='Vérification de la déclaration' className='border-t border-gray-200 pt-4'>
      {latest && (latest.status !== 'NON_VERIFIE' || ['UNDO', 'RESET'].includes(latest.action)) && (
        <p className='fr-text--sm fr-mb-1w'><EventDetails event={latest} reunion={reunion} /></p>
      )}
      {editable && (
        <fieldset className='m-0 min-w-0 border-0 p-0' disabled={!hydrated || pending}>
          <legend className='sr-only'>Vérification de la déclaration</legend>
          <div className='flex flex-wrap gap-2'>
            {verificationStatus !== 'VERIFIE' && (
              <Button size='small' type='button' iconId='fr-icon-check-line' onClick={() => record('VERIFY')}>
                Vérifier la déclaration
              </Button>
            )}
            {verificationStatus !== 'A_CLARIFIER' && (
              <Button size='small' type='button' priority='secondary' onClick={() => record('CLARIFY')}>
                Marquer à clarifier
              </Button>
            )}
            {verificationStatus === 'VERIFIE' && (
              <Button size='small' type='button' priority='tertiary' onClick={() => record('UNDO')}>
                Annuler la vérification
              </Button>
            )}
          </div>
          <details className='mt-3'>
            <summary className='fr-text--sm fr-mb-0 cursor-pointer text-[#000091]'>Ajouter une note interne</summary>
            <Input
              textArea
              className='fr-mt-1w fr-mb-1w'
              label='Note interne'
              hintText='Facultative, invisible pour le déclarant. Elle sera enregistrée avec le changement de statut ou séparément.'
              nativeTextAreaProps={{maxLength: 4000, rows: 3, value: note, onChange: event => {
                setNote(event.target.value)
                setSaved(false)
              }}}
            />
            <Button type='button' priority='secondary' size='small' disabled={!note.trim()} onClick={() => record('NOTE')}>
              Enregistrer la note seule
            </Button>
          </details>
        </fieldset>
      )}
      <div role='status' className='fr-text--sm fr-mb-0'>
        {pending ? 'Enregistrement en cours…' : saved && 'Modification enregistrée.'}
      </div>
      {error && <p role='alert' className='fr-error-text'>{error}</p>}
      {events.length > 0 && (
        <details className='mt-2'>
          <summary className='fr-text--sm fr-mb-0 cursor-pointer text-[#000091]'>Historique des vérifications et des notes ({events.length})</summary>
          <ol className='fr-raw-list mt-2 divide-y divide-gray-200'>
            {events.map(event => (
              <li key={event.id} className='fr-text--sm fr-mb-0 py-2'>
                <EventDetails event={event} reunion={reunion} />
                {event.note && <p className='fr-text--sm fr-mb-0 whitespace-pre-wrap break-words'>{event.note}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}
