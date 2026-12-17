'use client'

import {Notice} from '@codegouvfr/react-dsfr/Notice'
import {Tag} from '@codegouvfr/react-dsfr/Tag'
import Link from 'next/link'

import {ExtraColumns} from '@/components/declarations/native-point-data.js'
import {NativeParameters} from '@/components/declarations/native-series-label.js'
import FileOverview, {FileDownload} from '@/components/declarations/files-preview.js'
import FileReport from '@/components/declarations/validateur/file-report.js'
import VerificationBadge from '@/components/declarations/verification-badge.js'

import {getDeclarantTitleFromDeclarant} from '@/lib/declarants.js'
import {currentReunionSource, isDetailedReunion, orderReunionSeries} from '@/lib/reunion-points.js'
import {getDeclarationPointDisplayName} from '@/lib/declaration-point-name.js'
import {getDeclarationTypeLabel} from '@/lib/declaration-types.js'
import {getDeclarationVolumeLabel} from '@/lib/declaration-volume-label.js'
import {
  dataSourceTypeLabels,
  formatFullAddress,
  getDeclarationProcessingStatus,
  getQuickDeclarationEntriesLabel,
  getSourceDisplayDates,
  getSourcePeriodLabel,
  getSourceReadingDateLabel,
  getTelemetryConnectorName,
  isDeclarationTreatmentPending,
  isEmptyDnDeclaration,
  isManualQuickDeclarationSource,
  isQuickDeclarationWithdrawn,
  isMeterTelemetrySource,
  isTelemetrySource,
  sourceStateLabels
} from '@/lib/declaration.js'
import {pointFlowTypeColors} from '@/lib/point-flow-types.js'
import {getDeclarantURL} from '@/lib/urls.js'
import {formatNumber} from '@/utils/number.js'

const formatDepositDate = value => {
  if (!value) {
    return 'Non renseignée'
  }

  const date = new Date(value)

  if (!Number.isFinite(date.getTime())) {
    return 'Non renseignée'
  }

  return new Intl.DateTimeFormat('fr-FR', {dateStyle: 'short'}).format(date)
}

const getDeclarantId = declarant => declarant?.userId || declarant?.id || declarant?.user?.id

const sourceKindPresentation = {
  MANUAL: {
    label: 'Saisie rapide',
    chipClassName: 'bg-[#e6f4ea] text-[#18753c]',
    iconClassName: 'fr-icon-edit-line text-[#18753c]'
  },
  TELEMETRY: {
    label: 'Télérelève',
    chipClassName: 'bg-[#eeeeff] text-[#000091]',
    iconClassName: 'fr-icon-focus-3-line text-[#000091]'
  },
  SPREADSHEET: {
    label: 'Fichier déposé',
    chipClassName: 'bg-[#fff4f0] text-[#8d533e]',
    iconClassName: 'fr-icon-upload-line text-[#8d533e]'
  },
  NONE: {
    label: 'Déclaration',
    chipClassName: 'bg-gray-100 text-gray-700',
    iconClassName: 'fr-icon-file-line text-gray-600'
  }
}

const quickDeclarationMeasurementPresentation = {
  INDEX: {
    color: 'var(--app-color-blue-ecume, #3B87FF)',
    iconClassName: 'fr-icon-dashboard-3-line text-[#3B87FF]',
    label: 'Relevé d\'index'
  },
  VOLUME: {
    color: 'var(--app-color-blue-france, #000091)',
    iconClassName: 'fr-icon-drop-line text-[#000091]',
    label: 'Volume'
  },
  VOLUME_PRELEVE: {
    color: 'var(--app-color-blue-france, #000091)',
    iconClassName: 'fr-icon-drop-line text-[#000091]',
    label: 'Volume prélevé'
  },
  VOLUME_REJETE: {
    color: pointFlowTypeColors.REJET.accentColor,
    iconClassName: 'fr-icon-drop-line',
    label: 'Volume rejeté'
  }
}

const statusChipClassNames = {
  action: 'bg-[#ffe9e9] text-[#ce0500]',
  error: 'bg-[#ffe9e9] text-[#ce0500]',
  info: 'bg-[#eeeeff] text-[#000091]',
  success: 'bg-[#e6f4ea] text-[#18753c]',
  warning: 'bg-[#fff4f0] text-[#8d533e]'
}

const associationActionStatusCodes = new Set(['TO_INSTRUCT', 'INSTRUCTION_IN_PROGRESS', 'PARTIALLY_VALIDATED'])

function joinDetails(values) {
  return values.filter(Boolean).join(' · ')
}

function formatShortDate(value) {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC',
    year: 'numeric'
  }).format(value)
}

function formatShortDateWithoutYear(value) {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC'
  }).format(value)
}

function formatCount(count, singular, plural = `${singular}s`) {
  const safeCount = Number.isFinite(count) ? count : 0
  return `${formatNumber(safeCount)} ${safeCount > 1 ? plural : singular}`
}

function formatNames(names, {emptyLabel = 'Non renseigné', limit = 3} = {}) {
  const visibleNames = [...new Set(names.filter(Boolean))]

  if (visibleNames.length === 0) {
    return emptyLabel
  }

  if (visibleNames.length <= limit) {
    return visibleNames.join(' · ')
  }

  const hiddenCount = visibleNames.length - limit
  return `${visibleNames.slice(0, limit).join(' · ')} + ${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}`
}

function getSourceKind(source, declaration) {
  if (isManualQuickDeclarationSource(source)) {
    return 'MANUAL'
  }

  if (isTelemetrySource(source, declaration)) {
    return 'TELEMETRY'
  }

  if (declaration?.dataSourceType === 'SPREADSHEET') {
    return 'SPREADSHEET'
  }

  return declaration?.dataSourceType ?? 'NONE'
}

function getSourceKindPresentation(source, declaration) {
  const kind = getSourceKind(source, declaration)
  return sourceKindPresentation[kind] ?? {
    label: dataSourceTypeLabels[kind] ?? kind,
    chipClassName: 'bg-gray-100 text-gray-700',
    iconClassName: 'fr-icon-file-line text-gray-600'
  }
}

function getPointNames(source, {preferUsageName = false, declaration} = {}) {
  return orderReunionSeries(source?.chunks ?? [], declaration ?? source?.declaration)
    .map(chunk => getDeclarationPointDisplayName(chunk, source, {
      fallback: '',
      preferUsageName
    }))
    .filter(Boolean)
}

function getPointCount(source) {
  const pointIds = new Set((source?.chunks ?? []).map(chunk => chunk.pointPrelevementId).filter(Boolean))

  return pointIds.size > 0
    ? pointIds.size
    : source?._count?.chunks ?? source?.chunks?.length ?? 0
}

function getPointSummary(source, options) {
  const names = getPointNames(source, options)

  if (names.length > 0) {
    return formatNames(names, {emptyLabel: null})
  }

  return formatCount(getPointCount(source), 'point de prélèvement', 'points de prélèvement')
}

function isSpreadsheetTreatmentPending(declaration, source) {
  return declaration?.dataSourceType === 'SPREADSHEET' && isDeclarationTreatmentPending(declaration, source)
}

function getProcessingAwareOverviewLabels({declaration, periodLabel, preferUsageName, source}) {
  if (declaration?.dataSourceType === 'SPREADSHEET' && getDeclarationProcessingStatus(declaration, source) === 'FAILED') {
    return {
      pointSummary: 'Analyse des points interrompue',
      periodLabel: 'Traitement du fichier en erreur'
    }
  }

  if (isSpreadsheetTreatmentPending(declaration, source)) {
    return {
      pointSummary: 'Analyse des points en cours',
      periodLabel: 'Analyse du fichier en cours'
    }
  }

  return {
    pointSummary: getPointSummary(source, {preferUsageName, declaration}),
    periodLabel: getOverviewPeriodLabel(source, periodLabel)
  }
}

function getTelemetryPreleveurNames(source, declaration) {
  const names = []
  const directDeclarantName = declaration?.declarant ? getDeclarantTitleFromDeclarant(declaration.declarant) : null

  if (directDeclarantName) {
    names.push(directDeclarantName)
  }

  for (const chunk of source?.chunks ?? []) {
    for (const link of chunk.pointPrelevement?.declarants ?? []) {
      const name = link.declarant ? getDeclarantTitleFromDeclarant(link.declarant) : null
      if (name) {
        names.push(name)
      }
    }
  }

  return names
}

function getSourceExactPeriodLabel(source) {
  if (isMeterTelemetrySource(source)) return getSourcePeriodLabel(source)
  const dates = getSourceDisplayDates(source)
    .map(value => new Date(value))
    .filter(date => Number.isFinite(date.getTime()))

  if (dates.length === 0) {
    return null
  }

  const start = new Date(Math.min(...dates.map(date => date.getTime())))
  const end = new Date(Math.max(...dates.map(date => date.getTime())))

  if (start.toISOString().slice(0, 10) === end.toISOString().slice(0, 10)) {
    return `Le ${formatShortDate(start)}`
  }

  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `Du ${formatShortDateWithoutYear(start)} au ${formatShortDate(end)}`
  }

  return `Du ${formatShortDate(start)} au ${formatShortDate(end)}`
}

function getOverviewPeriodLabel(source, fallbackLabel) {
  if (isQuickDeclarationWithdrawn(source)) return 'Sans mesure active'
  const readingDateLabel = getSourceReadingDateLabel(source, {singleDatePrefix: 'Le '})
  if (readingDateLabel) return readingDateLabel

  return getSourceExactPeriodLabel(source) ?? fallbackLabel ?? getSourcePeriodLabel(source) ?? 'Période non renseignée'
}

function getTelemetryReadingsLabel(source) {
  const chunks = source?.chunks ?? []
  const singular = isMeterTelemetrySource(source) ? 'volume calculé' : 'valeur'
  const plural = isMeterTelemetrySource(source) ? 'volumes calculés' : 'valeurs'
  const countedChunks = chunks.filter(chunk => Number.isFinite(Number(chunk?._count?.chunkValues)))

  if (countedChunks.length > 0) {
    const count = countedChunks.reduce((sum, chunk) => sum + Number(chunk._count.chunkValues), 0)
    return formatCount(count, singular, plural)
  }

  const visibleValuesCount = chunks.reduce((sum, chunk) => sum + (chunk.chunkValues?.length ?? 0), 0)

  if (visibleValuesCount > 0) {
    return formatCount(visibleValuesCount, singular, plural)
  }

  return isMeterTelemetrySource(source)
    ? 'Volumes calculés automatiquement'
    : formatCount(source?._count?.chunks ?? chunks.length, 'mesure télérelevée')
}

function getQuickDeclarationMeasurementPresentation(source) {
  const measurementType = source?.metadata?.measurementType ?? 'INDEX'

  return quickDeclarationMeasurementPresentation[measurementType]
    ?? quickDeclarationMeasurementPresentation.INDEX
}

function getTelemetryDepositDetail(source, declaration) {
  const connector = getTelemetryConnectorName(source, declaration)

  return connector ? `Source ${connector}` : null
}

function getDepositDetail({declaration, kind, source}) {
  if (kind === 'MANUAL') {
    return getQuickDeclarationMeasurementPresentation(source).label
  }

  if (kind === 'TELEMETRY') {
    return getTelemetryDepositDetail(source, declaration)
  }

  return getDeclarationTypeLabel(declaration.type, declaration.declarationType)
}

function getNatureDetails({declaration, kind, source}) {
  const declarationType = getDeclarationTypeLabel(declaration?.type, declaration?.declarationType)
  const volumeLabel = kind !== 'SPREADSHEET' || (!source?.nativeParameters?.length && getDeclarationProcessingStatus(declaration, source) === 'COMPLETED')
    ? getDeclarationVolumeLabel(source)
    : null

  if (kind === 'MANUAL') {
    return {
      detail: joinDetails([getQuickDeclarationEntriesLabel(source), volumeLabel]),
      iconClassName: null,
      label: null,
      style: null
    }
  }

  if (kind === 'TELEMETRY') {
    return {
      detail: getTelemetryReadingsLabel(source),
      iconClassName: null,
      label: null,
      style: null
    }
  }

  return {
    detail: volumeLabel,
    iconClassName: 'fr-icon-file-text-line',
    label: declarationType,
    style: {color: 'var(--app-color-warning, #8d533e)'}
  }
}

function getDeclarationTitle(declaration) {
  if (declaration?.code) {
    return `Déclaration n°${declaration.code}`
  }

  return declaration?.title ?? 'Déclaration'
}

function hasSeparateDepositor(declaration) {
  const declarantId = getDeclarantId(declaration?.declarant)
  const createdByDeclarantId = getDeclarantId(declaration?.createdByDeclarant)

  return Boolean(declaration?.createdByDeclarant && createdByDeclarantId !== declarantId)
}

function getReceivedDateLabel({declaration, source}) {
  const prefix = source?.type === 'API' ? 'Reçue' : 'Déclarée'
  return `${prefix} le ${formatDepositDate(declaration?.createdAt ?? source?.createdAt)}`
}

function getContextSummary({
  declarantName,
  declaration,
  isTelemetry,
  pointSummary,
  showDeclarant,
  source
}) {
  if (!showDeclarant) {
    return {
      primary: pointSummary,
      secondary: null
    }
  }

  return {
    primary: declarantName ?? formatNames(getTelemetryPreleveurNames(source, declaration), {
      emptyLabel: isTelemetry ? 'Préleveur non renseigné' : 'Déclarant non renseigné'
    }),
    secondary: pointSummary
  }
}

function getFooterGridClassName({hasFiles, showContacts}) {
  return hasFiles && showContacts
    ? 'grid gap-4 border-t border-gray-100 pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]'
    : 'grid gap-4 border-t border-gray-100 pt-4'
}

function getContextTitle({kind, showDeclarant}) {
  if (!showDeclarant) {
    return 'Points'
  }

  if (kind === 'TELEMETRY') {
    return 'Préleveur / points'
  }

  return 'Déclarant concerné / points'
}

const getContactRows = declarant => [
  declarant?.user?.email
    ? {
      icon: 'ri-at-line',
      content: <a href={`mailto:${declarant.user.email}`}>{declarant.user.email}</a>
    }
    : null,
  declarant?.phoneNumber
    ? {
      icon: 'fr-icon-phone-line',
      content: <a href={`tel:${declarant.phoneNumber}`}>{declarant.phoneNumber}</a>
    }
    : null,
  formatFullAddress(declarant)
    ? {
      icon: 'fr-icon-home-4-line',
      content: formatFullAddress(declarant)
    }
    : null
].filter(Boolean)

function isAutomaticFileComment(declaration) {
  const {files, type, comment} = declaration
  return type === 'template-file' && files?.length === 1 && Boolean(files[0].filename)
    && comment === 'Importé depuis le fichier ' + files[0].filename
}

const DeclarantLink = ({declarant}) => {
  if (!declarant) {
    return 'Non renseigné'
  }

  const id = getDeclarantId(declarant)
  const label = getDeclarantTitleFromDeclarant(declarant)

  if (!id) {
    return label
  }

  return <Link href={getDeclarantURL({userId: id})}>{label}</Link>
}

const KindChip = ({className, iconClassName, label}) => (
  <span className={`inline-flex w-fit items-center gap-1 px-2 py-1 text-[0.62rem] font-semibold uppercase leading-none ${className}`}>
    <span className={`text-[0.56rem] [&::after]:![--icon-size:0.65rem] [&::before]:![--icon-size:0.65rem] ${iconClassName}`} aria-hidden='true' />
    {label}
  </span>
)

const StatusChip = ({value}) => {
  const status = sourceStateLabels[value] ?? {
    label: 'Statut inconnu',
    severity: 'info'
  }
  const className = associationActionStatusCodes.has(value)
    ? statusChipClassNames.action
    : statusChipClassNames[status.severity] ?? statusChipClassNames.info

  return (
    <span className={`inline-flex w-fit items-center px-2 py-1 text-[0.62rem] font-semibold uppercase leading-none ${className}`}>
      {status.label}
    </span>
  )
}

const MetricKind = ({iconClassName, label, style}) => (
  <span className='inline-flex max-w-full items-center gap-1 text-[0.8rem] font-semibold leading-snug' style={style}>
    <span
      className={`shrink-0 text-[0.7rem] [&::after]:![--icon-size:0.75rem] [&::before]:![--icon-size:0.75rem] ${iconClassName}`}
      aria-hidden='true'
    />
    <span className='min-w-0 break-words'>{label}</span>
  </span>
)

const FileList = ({files = [], declarationType, detailed}) => {
  if (files.length === 0) {
    return null
  }

  if (detailed && files.length > 1) return <FileOverview files={files} declarationType={declarationType} />

  return (
    <section className='min-w-0'>
      <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>
        {files.length === 1 ? 'Fichier déposé' : `Fichiers (${files.length})`}
      </h2>
      <ul className='fr-raw-list flex flex-col gap-1'>
        {files.map(file => (
          <li key={file.id} className='min-w-0'>
            <FileDownload file={file} declarationType={declarationType} compact={files.length === 1} />
            {!detailed && (
              <span className='fr-hint-text fr-mb-0'>
                {getDeclarationTypeLabel(file.type, declarationType)}
              </span>
            )}
            <FileReport report={file.validationReport} />
            <ExtraColumns file={file} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const ContactSummary = ({declarant, label, showName = true}) => {
  const rows = getContactRows(declarant)

  if (!declarant) {
    return null
  }

  return (
    <div className='min-w-0'>
      <div className='fr-text--xs fr-mb-0 text-gray-500'>{label}</div>
      {showName && (
        <div className='fr-text--sm fr-mb-1v font-bold text-gray-900'>
          <DeclarantLink declarant={declarant} />
        </div>
      )}

      {rows.length > 0 && (
        <div className='flex flex-col gap-1'>
          {rows.map(row => (
            <div key={`${row.icon}-${String(row.content)}`} className='fr-text--xs fr-mb-0 flex min-w-0 gap-2 text-gray-700'>
              <span className={`${row.icon} shrink-0`} aria-hidden='true' />
              <span className='min-w-0 break-words'>{row.content}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const DeclarationOverview = ({
  actions = null,
  verification = null,
  declarantName,
  declaration,
  periodLabel,
  preferUsageName = false,
  showDeclarant = Boolean(declarantName),
  source: sourceFromProps,
  status
}) => {
  const source = currentReunionSource(sourceFromProps ?? declaration?.source, declaration)
  const detailed = isDetailedReunion(declaration) || Boolean(source?.nativeParameters?.length)
  const kind = getSourceKind(source, declaration)
  const presentation = getSourceKindPresentation(source, declaration)
  const hasSeparateDepositorValue = hasSeparateDepositor(declaration)
  const displayedAotDecreeNumber = declaration.aotDecreeNumber || declaration.numeroArreteAot
  const title = getDeclarationTitle(declaration)
  const overviewLabels = getProcessingAwareOverviewLabels({
    declaration,
    periodLabel,
    preferUsageName,
    source
  })
  const nature = getNatureDetails({declaration, kind, source})
  const receivedDateLabel = getReceivedDateLabel({declaration, source})
  const depositDetail = getDepositDetail({declaration, kind, source})
  const context = getContextSummary({
    declarantName,
    declaration,
    isTelemetry: kind === 'TELEMETRY',
    pointSummary: overviewLabels.pointSummary,
    showDeclarant,
    source
  })
  const showContact = declaration.declarant && (!detailed || getContactRows(declaration.declarant).length > 0)
  const showContacts = Boolean(showDeclarant && (showContact || hasSeparateDepositorValue))
  const hasFiles = (declaration.files?.length ?? 0) > 0
  const showFooter = hasFiles || showContacts
  const footerGridClassName = getFooterGridClassName({hasFiles, showContacts})
  const showStatusBadge = status !== 'VALIDATED' && status !== 'COMPLETED'
    && !(associationActionStatusCodes.has(status) && isEmptyDnDeclaration(declaration, source))
  const contextTitle = getContextTitle({kind, showDeclarant})

  return (
    <section className='fr-mb-5w border border-gray-200 bg-white p-5 md:p-6'>
      <div className='flex flex-col gap-4'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='min-w-0'>
            <div className='mb-2 flex flex-wrap items-center gap-2'>
              <KindChip
                className={presentation.chipClassName}
                iconClassName={presentation.iconClassName}
                label={presentation.label}
              />
              <VerificationBadge status={declaration.verificationStatus} />
              {showStatusBadge && <StatusChip value={status} />}
              {displayedAotDecreeNumber && <Tag> AOT {displayedAotDecreeNumber}</Tag>}
            </div>
            <h1 className='fr-h3 fr-mb-1v'>{title}</h1>
            {source?.metadata?.quickModifiedAt && (
              <p className='fr-text--sm fr-mb-0'>Modifiée le {formatShortDate(new Date(source.metadata.quickModifiedAt))}</p>
            )}
          </div>
          {actions && (
            <div className='shrink-0'>
              {actions}
            </div>
          )}
        </div>

        <div className='grid gap-4 border-t border-gray-100 pt-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)_minmax(0,1fr)]'>
          <section className='min-w-0'>
            <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>Dépôt</h2>
            <div className='break-words text-base font-semibold leading-snug text-gray-900'>
              {receivedDateLabel}
            </div>
            {depositDetail && (
              <p className='fr-text--sm fr-mb-0 mt-1 break-words text-gray-600'>
                {depositDetail}
              </p>
            )}
          </section>

          <section className='min-w-0'>
            <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>
              {contextTitle}
            </h2>
            <div className='break-words text-base font-semibold leading-snug text-gray-900'>
              {detailed && showDeclarant && declaration.declarant ? <DeclarantLink declarant={declaration.declarant} /> : context.primary}
            </div>
            {context.secondary && (
              <p className='fr-text--sm fr-mb-0 mt-1 break-words text-gray-600'>
                {context.secondary}
              </p>
            )}
          </section>

          <section className='min-w-0'>
            <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>Période de déclaration</h2>
            <div className='break-words text-base font-semibold leading-snug text-gray-900'>
              {overviewLabels.periodLabel}
            </div>
            {nature.label && nature.label !== depositDetail && (
              <div className='mt-1'>
                <MetricKind
                  iconClassName={nature.iconClassName}
                  label={nature.label}
                  style={nature.style}
                />
              </div>
            )}
            {nature.detail && (
              <p className='fr-text--sm fr-mb-0 mt-1 break-words text-gray-600'>
                {nature.detail}
              </p>
            )}
          </section>
        </div>

        {source?.nativeParameters?.length > 0 && <NativeParameters parameters={source.nativeParameters} source={source} declarationType={declaration?.type} />}

        {showFooter && (
          <div className={footerGridClassName}>
            {hasFiles && (
              <FileList detailed={detailed} files={declaration.files} declarationType={declaration.declarationType} />
            )}

            {showContacts && (
              <section className='grid min-w-0 gap-3'>
                {showContact && <ContactSummary declarant={declaration.declarant} label={detailed ? 'Contact du déclarant' : 'Déclarant concerné'} showName={!detailed} />}
                {hasSeparateDepositorValue && (
                  <ContactSummary declarant={declaration.createdByDeclarant} label='Déposée par' />
                )}
              </section>
            )}
          </div>
        )}

        {verification}

        {declaration.comment && !isAutomaticFileComment(declaration) && (
          <div className='border-t border-gray-100 pt-4'>
            <Notice
              classes={{description: 'whitespace-pre-line break-words'}}
              description={declaration.comment}
              severity='info'
              title='Commentaire du déclarant'
            />
          </div>
        )}
      </div>
    </section>
  )
}

export default DeclarationOverview
