/* eslint-disable camelcase */

'use client'

import {
  useEffect, useMemo, useRef, useState
} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {format} from 'date-fns'
import {useRouter} from 'next/navigation'

import {displayPreleveur} from '../../utils/preleveurs.js'

import {uploadWithAntivirusRetry} from './upload-with-antivirus-retry.js'

import DocumentForm from '@/components/form/document-form.js'
import DividerSection from '@/components/ui/DividerSection/index.js'
import FileDropzone from '@/components/ui/FileDropzone/index.js'
import FormErrors from '@/components/ui/FormErrors/index.js'
import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import SimpleLoading from '@/components/ui/SimpleLoading/index.js'
import useFormSubmit from '@/hook/use-form-submit.js'
import {formatFullDateFr} from '@/lib/format-date.js'
import {createDocumentAction, updateExploitationAction} from '@/server/actions/index.js'
import {emptyStringToNull} from '@/utils/string.js'

// Build a map from exploitation ID to display label (point name only)
const buildExploitationLabelsMap = exploitations => {
  const map = {}
  for (const exploitation of exploitations) {
    const pointName = exploitation.point?.nom || exploitation.point?.id_point || 'Point inconnu'
    const usagesText = exploitation.usages?.join(', ') || 'Usage non renseigné'
    const preleveurName = displayPreleveur(exploitation.preleveur)
    map[exploitation._id] = `${exploitation.id_exploitation} - ${pointName} (${preleveurName}) - ${usagesText}`
  }

  return map
}

// Build reverse map from label to ID
const buildIdByLabelMap = labelsById => {
  const idByLabel = {}
  for (const [id, label] of Object.entries(labelsById)) {
    idByLabel[label] = id
  }

  return idByLabel
}

// Group exploitations by statut for the multiselect
const buildExploitationOptions = (exploitations, labelsById) => {
  const statutOrder = ['En activité', 'Terminée', 'Abandonnée', 'Non renseigné']
  const grouped = {}

  for (const exploitation of exploitations) {
    const statut = exploitation.statut || 'Non renseigné'
    grouped[statut] ||= []

    const label = labelsById[exploitation._id]
    const dateText = `Depuis le ${formatFullDateFr(exploitation.date_debut)}${exploitation.date_fin ? ` jusqu'au ${formatFullDateFr(exploitation.date_fin)}` : ''}`

    grouped[statut].push({
      value: label,
      content: label,
      title: label,
      tooltip: dateText,
      sortKey: exploitation.point?.nom || ''
    })
  }

  for (const options of Object.values(grouped)) {
    options.sort((a, b) =>
      a.sortKey.localeCompare(b.sortKey, 'fr', {sensitivity: 'base'})
    )
  }

  // Return groups in order, filtering out empty groups
  return statutOrder
    .filter(statut => grouped[statut]?.length > 0)
    .map(statut => ({
      label: statut,
      options: grouped[statut]
    }))
}

const DocumentUploadForm = ({preleveur, exploitations = []}) => {
  const router = useRouter()
  const {isSubmitting, error, validationErrors, resetErrors, withSubmit} = useFormSubmit()

  const [filesList, setFilesList] = useState(null)
  const [document, setDocument] = useState()
  const [waitingForAntivirus, setWaitingForAntivirus] = useState(false)
  const activeUpload = useRef(null)
  useEffect(() => () => activeUpload.current?.abort(), [])
  const [selectedExploitations, setSelectedExploitations] = useState([])
  const [assignmentWarning, setAssignmentWarning] = useState(null)

  // Build ID <-> label mappings
  const exploitationLabelsById = useMemo(
    () => buildExploitationLabelsMap(exploitations),
    [exploitations]
  )

  const idByLabel = useMemo(
    () => buildIdByLabelMap(exploitationLabelsById),
    [exploitationLabelsById]
  )

  const exploitationOptions = useMemo(
    () => buildExploitationOptions(exploitations, exploitationLabelsById),
    [exploitations, exploitationLabelsById]
  )

  // Convert selected IDs to display labels for the multiselect
  const selectedLabels = selectedExploitations
    .map(id => exploitationLabelsById[id])
    .filter(Boolean)

  // Handle selection change - convert labels back to IDs
  const handleExploitationsChange = newLabels => {
    const newIds = newLabels
      .map(label => idByLabel[label])
      .filter(Boolean)
    setSelectedExploitations(newIds)
  }

  const handleDocument = withSubmit(
    async () => {
      const cleanedDocument = emptyStringToNull(document)
      const file = filesList[0]
      const controller = new AbortController()
      activeUpload.current = controller
      let response
      try {
        response = await uploadWithAntivirusRetry(
          () => createDocumentAction(preleveur._id, cleanedDocument, file).catch(() => ({success: false})),
          {signal: controller.signal, onWaiting: () => setWaitingForAntivirus(true)}
        )
      } finally {
        activeUpload.current = null
        setWaitingForAntivirus(false)
      }

      if (!response.success) {
        if (response.code >= 400 && response.code < 500) {
          return {...response, message: response.data?.message}
        }

        throw new Error('Le dépôt n’a pas pu être confirmé. Vérifiez la liste des documents avant de réessayer.')
      }

      const createdDoc = response.data

      // If document created successfully and exploitations selected, assign them
      if (createdDoc._id && selectedExploitations.length > 0) {
        const assignmentPromises = selectedExploitations.map(async exploitationId => {
          const exploitation = exploitations.find(e => e._id === exploitationId)

          if (!exploitation) {
            throw new Error(`Exploitation ${exploitationLabelsById[exploitationId]} introuvable`)
          }

          const currentDocIds = exploitation.documents?.map(d => d._id || d) || []
          const updatedDocIds = [...currentDocIds, createdDoc._id]

          const updateResponse = await updateExploitationAction(exploitationId, {
            documents: updatedDocIds
          })

          if (!updateResponse.success) {
            throw new Error(`Échec de l'assignation à ${exploitationLabelsById[exploitationId]}: ${updateResponse.error || 'erreur inconnue'}`)
          }

          return exploitationId
        })

        const results = await Promise.allSettled(assignmentPromises)
        const assignmentErrors = results
          .filter(r => r.status === 'rejected')
          .map(r => r.reason?.message)

        if (assignmentErrors.length > 0) {
          setAssignmentWarning(
            `Le document a été créé mais n'a pas pu être assigné aux exploitations suivantes : ${assignmentErrors.join(', ')}`
          )
        }
      }

      return createdDoc
    },
    {
      successIndicator: '_id',
      onSuccess: () => router.push(`/preleveurs/${preleveur.id_preleveur}`)
    }
  )

  useEffect(() => {
    if (filesList && filesList.length > 0) {
      setDocument(prev => ({
        ...prev,
        nom_fichier: filesList[0].name,
        date_ajout: format(new Date(), 'yyyy-MM-dd')
      }))
    }
  }, [filesList])

  const isDisabled = !(document?.date_signature
    && document?.nature
    && filesList?.length > 0)

  return (
    <div>
      <div className='my-5'>
        {isSubmitting ? (
          <div className='flex p-5 justify-center'>
            <SimpleLoading />
          </div>
        ) : (
          <FileDropzone
            accept='.pdf,.doc,.docx,.xls,.xlsx,.odt,.ods'
            hint='Format PDF - Max 50MB'
            label='Glissez-déposez votre fichier ici *'
            value={filesList}
            onChange={setFilesList}
          />
        )}
      </div>
      {waitingForAntivirus && (
        <p role='status'>
          L’antivirus se prépare. Gardez cette page ouverte, le dépôt reprendra automatiquement.
        </p>
      )}
      <DocumentForm
        document={document}
        setDocument={setDocument}
      />

      {/* Exploitations selection */}
      {exploitations.length > 0 && (
        <DividerSection title='Exploitations associées'>
          <GroupedMultiselect
            searchable
            label='Associer à des exploitations'
            hint='Sélectionnez les exploitations auxquelles ce document est lié (optionnel)'
            placeholder='Sélectionner des exploitations'
            options={exploitationOptions}
            value={selectedLabels}
            onChange={handleExploitationsChange}
          />
        </DividerSection>
      )}

      <FormErrors
        error={error}
        validationErrors={validationErrors}
        onClose={resetErrors}
      />
      {assignmentWarning && (
        <Alert
          closable
          className='my-5'
          severity='warning'
          title='Assignation partielle'
          description={assignmentWarning}
          onClose={() => setAssignmentWarning(null)}
        />
      )}
      <div className='flex justify-end'>
        <Button
          className='my-5'
          disabled={isDisabled || isSubmitting}
          onClick={handleDocument}
        >
          Associer au préleveur
        </Button>
      </div>
    </div>
  )
}

export default DocumentUploadForm
