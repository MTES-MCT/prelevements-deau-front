'use client'

import {useEffect} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {CircularProgress} from '@mui/material'
import {useRouter} from 'next/navigation'

import PointReconciliationPanel from '@/components/declarations/point-reconciliation-panel.js'
import SourceDataDetails from '@/components/declarations/source-data-details.js'
import {getDeclarationProcessingStatus, isDeclarationTreatmentPending, isEmptyDnDeclaration, isPointReconciliationRelevant, sourceStateLabels} from '@/lib/declaration.js'
import {isMeasurementFile} from '@/lib/file-measurements.js'

const REFRESH_INTERVAL = 3000

const ProcessingState = ({status}) => {
  const statusLabel = sourceStateLabels[status] ?? sourceStateLabels.PROCESSING
  const hasFailed = status === 'FAILED'

  return (
    <div className='fr-mt-3w fr-mb-6w'>
      <Alert
        severity={statusLabel.severity}
        title={statusLabel.label}
        description={(
          <div className='flex flex-col gap-2'>
            <span>
              {hasFailed
                ? 'Le traitement automatique n’a pas abouti. Les fichiers déposés restent disponibles.'
                : 'Le retraitement de la déclaration est en cours. Les données seront réaffichées dès que l’orchestrateur aura terminé.'}
            </span>
            {!hasFailed && (
              <div className='flex items-center gap-2'>
                <CircularProgress aria-label='Traitement en cours' size={20} />
                <span>Actualisation automatique de la page.</span>
              </div>
            )}
          </div>
        )}
      />
    </div>
  )
}

const DeclarationDetails = ({
  availablePoints = [],
  canReconcile,
  currentRole = null,
  declaration,
  isInstructor,
  onDeclarationChange,
  preferUsageName = false,
  source
}) => {
  const router = useRouter()
  const showReconciliation = isPointReconciliationRelevant(declaration, source)
  const processingStatus = getDeclarationProcessingStatus(declaration, source)
  const isPending = isDeclarationTreatmentPending(declaration, source)
  const hasFailed = processingStatus === 'FAILED'
  const unverified = isInstructor && ['NON_VERIFIE', 'A_CLARIFIER'].includes(declaration?.verificationStatus)
  const canReconcilePoints = typeof canReconcile === 'boolean'
    ? canReconcile
    : !isInstructor

  useEffect(() => {
    if (!isPending) {
      return undefined
    }

    const interval = setInterval(() => {
      router.refresh()
    }, REFRESH_INTERVAL)

    return () => {
      clearInterval(interval)
    }
  }, [isPending, router, source?.id, source?.status])

  let content = (
    <SourceDataDetails
      currentRole={currentRole}
      declaration={declaration}
      preferUsageName={preferUsageName}
      source={source}
    />
  )

  if (isPending || hasFailed) {
    content = <ProcessingState status={processingStatus} />
  } else if (isEmptyDnDeclaration(declaration, source)) {
    return <Alert className='fr-mb-4w' severity='info' title='Aucune mesure exploitable' />
  } else if (showReconciliation) {
    content = (
      <PointReconciliationPanel
        availablePoints={availablePoints}
        canReconcile={canReconcilePoints}
        declaration={declaration}
        source={source}
        onDeclarationChange={onDeclarationChange}
      />
    )
  }

  return (
    <div className='fr-mb-4w'>
      {unverified && !isPending && !hasFailed && (
        <p className='fr-text--sm fr-mb-2w'>
          {declaration.verificationStatus === 'A_CLARIFIER' ? 'Données à clarifier' : 'Données non vérifiées'}
        </p>
      )}
      {content}
      {showReconciliation && !isPending && !hasFailed && isMeasurementFile(declaration, source) && source?.chunks?.length > 0 && (
        <SourceDataDetails currentRole={currentRole} declaration={declaration} preferUsageName={preferUsageName} source={source} />
      )}
    </div>
  )
}

export default DeclarationDetails
