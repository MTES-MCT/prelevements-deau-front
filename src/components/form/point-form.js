'use client'

import {useState, useSyncExternalStore} from 'react'

import Input from '@codegouvfr/react-dsfr/Input'
import Select from '@codegouvfr/react-dsfr/SelectNext'
import {Typography} from '@mui/material'
import dynamic from 'next/dynamic'

import NullableBooleanSelect from '@/components/form/nullable-boolean-select.js'
import PointCommuneSelect from '@/components/form/point-commune-select.js'
import OptionalPointFieldsForm from '@/components/form/optional-point-fields-form.js'
import AccordionCentered from '@/components/ui/AccordionCentered/index.js'
import DeferredRender from '@/components/ui/deferred-render.js'
import {
  POINT_KINDS,
  pointKindOptions,
  getPointOriginOptions,
  pointWithdrawalTypeOptions
} from '@/lib/point-characteristics.js'
import {POINT_FLOW_TYPES} from '@/lib/point-flow-types.js'

const DynamicMiniMapForm = dynamic(
  () => import('@/components/form/mini-map-form.js'),
  {
    loading: () => (
      <div className='flex min-h-[420px] items-center justify-center bg-gray-100' role='status'>
        Chargement de la carte…
      </div>
    ),
    ssr: false
  }
)

const MiniMapForm = props => (
  <DeferredRender
    className='h-full w-full'
    minHeight='100%'
    placeholder={(
      <div className='flex h-full min-h-[420px] items-center justify-center bg-gray-100' role='status'>
        Chargement de la carte…
      </div>
    )}
    rootMargin='300px 0px'
  >
    <DynamicMiniMapForm {...props} />
  </DeferredRender>
)

const waterBodyTypes = [
  {value: 'SUPERFICIELLE', label: 'Eau superficielle'},
  {value: 'SOUTERRAIN', label: 'Eau souterraine'},
  {value: 'TRANSITION', label: 'Eau de transition'}
]

const pointFlowTypes = [
  {value: POINT_FLOW_TYPES.PRELEVEMENT, label: 'Prélèvement'},
  {value: POINT_FLOW_TYPES.REJET, label: 'Rejet'}
]

const precisionsGeom = [
  'Coordonnées précises',
  'Coordonnées estimées (précision du kilomètre)',
  'Coordonnées du centroïde de la commune',
  'Coordonnées précises (AP)',
  'Coordonnées précises (ARS)',
  'Coordonnées précises (ARS 2013)',
  'Coordonnées précises (BSS)',
  'Coordonnées précises (BNPE – accès restreint)',
  'Coordonnées précises (BNPE)',
  'Coordonnées précises (DEAL)',
  'Coordonnées précises (DLE)',
  'Coordonnées précises (rapport HGA)',
  'Précision inconnue',
  'Repérage carte'
]

const subscribeToHydration = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

const PointForm = ({
  point,
  setPoint,
  handleSetGeom,
  boundaryFeature = null,
  editableFields = null,
  canEditLocation = true
}) => {
  const [initialOrigin] = useState(point.nature)
  const [isExpanded, setIsExpanded] = useState(false)
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot)
  const collector = Array.isArray(editableFields)
  const allows = field => !collector || editableFields.includes(field)

  return (
    <fieldset className='m-0 min-w-0 border-0 p-0 [&_select]:truncate' disabled={!hydrated} aria-busy={!hydrated}>
      {allows('name') && <Input
        required
        label='Nom du point *'
        nativeInputProps={{
          placeholder: 'Entrer le nom du point',
          defaultValue: point.name || '',
          onChange: e => setPoint(prev => ({...prev, name: e.target.value}))
        }}
      />}

      {collector && <Input label='Nom d’usage' nativeInputProps={{
        value: point.usageName ?? '',
        onChange: event => setPoint(previous => ({...previous, usageName: event.target.value || null}))
      }} />}

      {collector && allows('waterAgencyInternalIdentifier') && <Input
        label='Identifiant interne Agence de l’eau'
        hintText='Facultatif'
        nativeInputProps={{
          type: 'text', maxLength: 255, value: point.waterAgencyInternalIdentifier ?? '',
          onChange: event => setPoint(previous => ({...previous, waterAgencyInternalIdentifier: event.target.value || null}))
        }}
      />}

      {allows('flowType') && <Select
        label='Type de point *'
        placeholder='Sélectionner le type de point'
        nativeSelectProps={{
          value: point.flowType || '',
          required: true,
          onChange: e => setPoint(prev => ({
            ...prev,
            flowType: e.target.value
          }))
        }}
        options={pointFlowTypes}
      />}

      {allows('pointKind') && <Select
        label='Nature du point *'
        nativeSelectProps={{
          value: point.pointKind || POINT_KINDS.PHYSIQUE,
          required: true,
          onChange: e => setPoint(prev => ({...prev, pointKind: e.target.value}))
        }}
        options={pointKindOptions}
      />}

      <Select
        label='Type de milieu *'
        placeholder='Sélectionner le type de milieu'
        nativeSelectProps={{
          value: point.waterBodyType || '',
          required: true,
          disabled: !canEditLocation,
          onChange: e => setPoint(prev => ({...prev, waterBodyType: e.target.value}))
        }}
        options={waterBodyTypes}
      />

      <Select
        label='Origine prélèvement / rejet'
        placeholder='Sélectionner l’origine du prélèvement ou du rejet'
        nativeSelectProps={{
          value: point.nature || '',
          onChange(e) {
            const nature = e.target.value || null
            setPoint(prev => ({
              ...prev,
              nature,
              ...(nature === 'PLAN_EAU'
                ? {}
                : {
                  reservoirNominalVolume: null,
                  ...(allows('waterBodyIdentifier') ? {waterBodyIdentifier: null} : {}),
                  isWaterBodyConnectedToStream: null,
                  isWaterBodyConnectedToGroundwater: null
                })
            }))
          }
        }}
        options={getPointOriginOptions(initialOrigin)}
      />

      <Select
        label='Type de prélèvement / rejet'
        placeholder='Sélectionner le type de prélèvement ou de rejet'
        nativeSelectProps={{
          value: point.withdrawalType || '',
          onChange: e => setPoint(prev => ({...prev, withdrawalType: e.target.value || null}))
        }}
        options={pointWithdrawalTypeOptions}
      />

      {point.nature === 'PLAN_EAU' && (
        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
          <Input
            label='Volume nominal de la retenue (m³)'
            state={point.reservoirNominalVolume != null && (!Number.isFinite(point.reservoirNominalVolume) || point.reservoirNominalVolume <= 0) ? 'error' : 'default'}
            stateRelatedMessage='Saisissez un volume strictement supérieur à 0.'
            nativeInputProps={{
              type: 'number',
              min: 0,
              step: 'any',
              value: point.reservoirNominalVolume ?? '',
              onChange: event => setPoint(prev => ({
                ...prev,
                reservoirNominalVolume: event.target.value === '' ? null : Number(event.target.value)
              }))
            }}
          />

          {allows('waterBodyIdentifier') && <Input
            label='Identifiant du plan d’eau'
            nativeInputProps={{
              type: 'text',
              maxLength: 100,
              value: point.waterBodyIdentifier ?? '',
              onChange: event => setPoint(prev => ({
                ...prev,
                waterBodyIdentifier: event.target.value || null
              })),
              onBlur(event) {
                const waterBodyIdentifier = event.target.value.trim() || null
                if (waterBodyIdentifier !== (point.waterBodyIdentifier ?? null)) {
                  setPoint(prev => ({...prev, waterBodyIdentifier}))
                }
              }
            }}
          />}

          <NullableBooleanSelect
            label='Plan d’eau connecté au cours d’eau'
            value={point.isWaterBodyConnectedToStream}
            onChange={value => setPoint(prev => ({
              ...prev,
              isWaterBodyConnectedToStream: value
            }))}
          />

          <NullableBooleanSelect
            label='Plan d’eau connecté à la nappe'
            value={point.isWaterBodyConnectedToGroundwater}
            onChange={value => setPoint(prev => ({
              ...prev,
              isWaterBodyConnectedToGroundwater: value
            }))}
          />
        </div>
      )}

      {canEditLocation ? <><div className='pb-5'>
        <Typography variant='h5'>
          Localisation
        </Typography>
        <p>Sélectionner l&apos;emplacement du point sur la carte <small><i>(Cliquer ou déplacer le point)</i></small></p>
        <p>Ou renseigner les coordonnées manuellement sous la carte</p>
        {boundaryFeature && (
          <p className='fr-text--sm fr-mt-1w fr-mb-0'>
            La limite de la zone est affichée sur la carte pour faciliter le positionnement.
          </p>
        )}
      </div>

      <div style={{height: '600px', marginBottom: '2rem'}}>
        <MiniMapForm boundaryFeature={boundaryFeature} geom={point.coordinates} setGeom={handleSetGeom} />
      </div></> : <p className='fr-text--sm'>La localisation et le milieu nécessitent l’intervention d’un agent : ce point possède des rattachements territoriaux particuliers.</p>}

      {collector && <PointCommuneSelect point={point} setPoint={setPoint} />}

      <Input
        label='Détails sur la localisation'
        nativeInputProps={{
          placeholder: 'Entrer les détails sur la localisation',
          defaultValue: point.locationDescription || '',
          onChange: e => setPoint(prev => ({...prev, locationDescription: e.target.value}))
        }}
      />

      <Select
        label='Précision géométrique'
        placeholder='Sélectionner une précision géométrique'
        nativeSelectProps={{
          defaultValue: point.geometryPrecision || '',
          onChange: e => setPoint(prev => ({...prev, geometryPrecision: e.target.value}))
        }}
        options={precisionsGeom.map(precision => ({
          value: precision,
          label: precision
        }))}
      />

      <Input
        textArea
        label='Remarque'
        nativeTextAreaProps={{
          placeholder: 'Entrer une remarque',
          defaultValue: point?.comment || '',
          onChange: e => setPoint(prev => ({...prev, comment: e.target.value}))
        }}
      />

      {allows('internalComment') && <Input
        textArea
        label='Remarque interne (visible uniquement par les agents)'
        nativeTextAreaProps={{
          placeholder: 'Entrer une remarque interne',
          defaultValue: point?.internalComment || '',
          onChange: e => setPoint(prev => ({...prev, internalComment: e.target.value}))
        }}
      />}

      {collector ? <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
        <Input label='Date de mise en service' nativeInputProps={{
          type: 'date', value: point.commissioningDate?.slice(0, 10) ?? '',
          onChange: event => setPoint(previous => ({...previous, commissioningDate: event.target.value || null}))
        }} />
        <Input label='Profondeur (m)' nativeInputProps={{
          type: 'number', min: 0, step: 'any', value: point.depth ?? '',
          onChange: event => setPoint(previous => ({...previous, depth: event.target.value === '' ? null : Number(event.target.value)}))
        }} />
      </div> : <AccordionCentered
        isExpanded={isExpanded}
        setIsExpanded={setIsExpanded}
        label='les champs optionnels'
      >
        <OptionalPointFieldsForm
          point={point}
          setPoint={setPoint}
        />
      </AccordionCentered>}
    </fieldset>
  )
}

export default PointForm
