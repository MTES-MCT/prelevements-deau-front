'use client'

import {useId, useMemo, useRef, useState} from 'react'
import {useRouter} from 'next/navigation'
import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {useModalTriggerReady} from '@/hook/use-modal-trigger-ready.js'
import {createModal} from '@codegouvfr/react-dsfr/Modal'
import {DeclarationReviewDialog} from './quick-declaration-review.js'
import {WithdrawalSeries} from './declaration-review-series.js'
import {WITHDRAWAL_PREVIEW_TIMEOUT_MS} from '@/lib/declaration.js'
import {describeQuickWithdrawal, formatReviewPeriod, formatReviewVolume} from '@/lib/quick-declaration-review.js'
import {previewDeclarationWithdrawalAction, withdrawDeclarationAction} from '@/server/actions/declarations.js'

function FileWithdrawalImpact({preview}) {
  const {changes = [], files, measurements} = preview
  return <>
    {files?.length > 0 && <>
      <h3 className='fr-h6'>Fichiers qui seront supprimés</h3>
      <ul>{files.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </>}
    {measurements != null && <p>{measurements === 0 ? 'Aucune valeur issue du fichier à retirer.' : `${measurements} valeur${measurements > 1 ? 's' : ''} issue${measurements > 1 ? 's' : ''} du fichier à retirer.`}</p>}
    {changes.length > 0 && <details className='fr-mb-2w' open>
      <summary>Volumes concernés par la suppression</summary>
      <ul>{changes.map((change, i) => <li key={i}>
        {change.pointName && <strong>{change.pointName} · </strong>}
        {formatReviewPeriod(change.periodStartDate, change.periodEndDate)} · Avant : {formatReviewVolume(change.before)} · Après : {formatReviewVolume(change.after)}
      </li>)}</ul>
    </details>}
  </>
}

export default function DeclarationWithdrawal({declaration, onWithdrawn, returnHref}) {
  const id = useId().replaceAll(':', '')
  const modal = useMemo(() => createModal({id: `withdraw-declaration-${id}`, isOpenedByDefault: false}), [id])
  const ready = useModalTriggerReady(modal)
  const router = useRouter()
  const [preview, setPreview] = useState(null)
  const [checking, setChecking] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)
  const lock = useRef(false)
  const checkInFlight = useRef(false)
  const quick = preview && !preview.files ? describeQuickWithdrawal(preview.series ?? []) : null

  function archive(data) {
    modal.close()
    if (returnHref) {
      window.location.replace(returnHref)
      return
    }
    onWithdrawn({...declaration, withdrawnAt: data.withdrawnAt, processingStatus: 'WITHDRAWN', files: [],
      processingEvents: [{status: 'WITHDRAWN', metadata: {files: preview?.files ?? []}}]})
    router.refresh()
  }

  async function check(message = null) {
    if (checkInFlight.current) return
    checkInFlight.current = true
    let timer
    setChecking(true)
    setPreview(null)
    setError(message)
    try {
      const result = await Promise.race([
        previewDeclarationWithdrawalAction(declaration.id),
        // Allow the API deadline to reach the page, including on a slow connection.
        new Promise(resolve => { timer = setTimeout(() => resolve({code: 504}), WITHDRAWAL_PREVIEW_TIMEOUT_MS + 5_000) })
      ])
      const data = result?.data?.data
      if (result?.success && data?.withdrawnAt) archive(data)
      else if (result?.success && data?.previewToken) setPreview(data)
      else if ([408, 504].includes(Number(result?.code))) setError('La vérification prend trop de temps. Vous pouvez la relancer.')
      else setError(result?.error || 'Impossible de vérifier les conséquences de la suppression.')
    } catch {
      setError('Impossible de vérifier les conséquences de la suppression.')
    } finally {
      clearTimeout(timer)
      checkInFlight.current = false
      setChecking(false)
    }
  }

  async function remove() {
    if (!preview?.previewToken || lock.current || checking) return
    lock.current = true
    setPending(true)
    setError(null)
    try {
      const result = await withdrawDeclarationAction(declaration.id, preview.previewToken)
      if (result.success && result.data?.data?.withdrawnAt) archive(result.data.data)
      else if (Number(result.code) === 409) {
        await check('Les données ont changé. Vérifiez le nouvel aperçu avant de confirmer la suppression.')
      } else setError(result.error || 'La suppression n’a pas pu être confirmée.')
    } catch {
      setError('La suppression n’a pas pu être confirmée. Rechargez la déclaration pour vérifier son état.')
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return <>
    {returnHref ? (
      <div className='fr-mt-3w'>
        <p role='status'>Toutes les valeurs ont été effacées. Si vous confirmez, la déclaration sera supprimée.</p>
        <div className='flex flex-wrap items-center gap-3'>
          <Button disabled={!ready} iconId='fr-icon-delete-line' nativeButtonProps={modal.buttonProps} onClick={() => check()}>
            Supprimer la déclaration
          </Button>
          <Button priority='secondary' linkProps={{href: returnHref}}>Annuler</Button>
        </div>
      </div>
    ) : (
      <Button disabled={!ready} size='small' priority='tertiary' iconId='fr-icon-delete-line' nativeButtonProps={modal.buttonProps} onClick={() => check()}>
        Supprimer ma déclaration
      </Button>
    )}
    <DeclarationReviewDialog modal={modal} action='delete' onConfirm={remove} pending={pending}
      disabled={!preview || checking} error={preview ? error : null}
      subtitle={quick ? <strong>{quick.title}</strong> : declaration.code && `Déclaration n°${declaration.code}`}>
      {checking && <p role='status'>Vérification des conséquences de la suppression…</p>}
      {preview?.files && <FileWithdrawalImpact preview={preview} />}
      {quick && (quick.rows.length > 0
        ? <WithdrawalSeries rows={quick.rows} showDates={quick.showDates} />
        : <p>Cette déclaration ne contient plus de mesure active.</p>)}
      {!checking && !preview && error && <>
        <Alert className='fr-mb-2w' severity='error' title='Vérification impossible' description={error} />
        <Button priority='secondary' onClick={() => check()}>Réessayer la vérification</Button>
      </>}
    </DeclarationReviewDialog>
  </>
}
