'use client'

import {useId, useMemo, useRef, useState} from 'react'
import {useRouter} from 'next/navigation'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {useModalTriggerReady} from '@/hook/use-modal-trigger-ready.js'
import {createModal} from '@codegouvfr/react-dsfr/Modal'
import {DeclarationReviewDialog, DeclarationReviewSeries} from './quick-declaration-review.js'
import {formatReviewPeriod, formatReviewVolume} from '@/lib/quick-declaration-review.js'
import {previewDeclarationWithdrawalAction, withdrawDeclarationAction} from '@/server/actions/declarations.js'

function WithdrawalImpact({preview}) {
  const {changes = [], files, measurements, series = []} = preview
  return <>
    {files?.length > 0 && <>
      <h3 className='fr-h6'>Fichiers qui seront supprimés</h3>
      <ul>{files.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </>}
    {measurements != null && <p>{measurements === 0 ? 'Aucune valeur issue du fichier à retirer.' : `${measurements} valeur${measurements > 1 ? 's' : ''} issue${measurements > 1 ? 's' : ''} du fichier à retirer.`}</p>}
    {series.length > 0 && <DeclarationReviewSeries series={series} originalDates={{}} />}
    {!files && !series.length && <p>Cette déclaration ne contient plus de mesure active.</p>}
    {changes.length > 0 && <details className='fr-mb-2w' open={!series.length}>
      <summary>Volumes concernés par la suppression</summary>
      <ul>{changes.map((change, i) => <li key={i}>
        {change.pointName && <strong>{change.pointName} · </strong>}
        {formatReviewPeriod(change.periodStartDate, change.periodEndDate)} · Avant : {formatReviewVolume(change.before)} · Après : {formatReviewVolume(change.after)}
      </li>)}</ul>
    </details>}
  </>
}

export default function DeclarationWithdrawal({declaration, onWithdrawn}) {
  const id = useId().replaceAll(':', '')
  const modal = useMemo(() => createModal({id: `withdraw-declaration-${id}`, isOpenedByDefault: false}), [id])
  const ready = useModalTriggerReady(modal)
  const router = useRouter()
  const [preview, setPreview] = useState(null)
  const [checking, setChecking] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)
  const lock = useRef(false)
  const request = useRef(0)

  function archive(data) {
    modal.close()
    onWithdrawn({...declaration, withdrawnAt: data.withdrawnAt, processingStatus: 'WITHDRAWN', files: [],
      processingEvents: [{status: 'WITHDRAWN', metadata: {files: preview?.files ?? []}}]})
    router.refresh()
  }

  async function check(message = null) {
    const current = ++request.current
    setChecking(true)
    setPreview(null)
    setError(message)
    try {
      const result = await previewDeclarationWithdrawalAction(declaration.id)
      if (request.current !== current) return
      const data = result?.data?.data
      if (result?.success && data?.withdrawnAt) archive(data)
      else if (result?.success && data?.previewToken) setPreview(data)
      else setError(result?.error || 'Impossible de vérifier les conséquences de la suppression.')
    } catch {
      if (request.current === current) setError('Impossible de vérifier les conséquences de la suppression.')
    } finally {
      if (request.current === current) setChecking(false)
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
    <Button disabled={!ready} size='small' priority='tertiary' iconId='fr-icon-delete-line' nativeButtonProps={modal.buttonProps} onClick={() => check()}>
      Supprimer ma déclaration
    </Button>
    <DeclarationReviewDialog modal={modal} action='delete' onConfirm={remove} pending={pending}
      disabled={!preview || checking} error={error} subtitle={declaration.code && `Déclaration n°${declaration.code}`}>
      {checking && <p role='status'>Vérification des conséquences de la suppression…</p>}
      {preview && <WithdrawalImpact preview={preview} />}
      {!checking && !preview && error && <Button priority='secondary' onClick={() => check()}>Réessayer la vérification</Button>}
    </DeclarationReviewDialog>
  </>
}
