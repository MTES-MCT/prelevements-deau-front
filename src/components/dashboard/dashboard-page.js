'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'

import {SegmentedControl} from '@codegouvfr/react-dsfr/SegmentedControl'
import dynamic from 'next/dynamic'
import Link from 'next/link'

import {PRELEVEUR_MAP_LAYER_VISIBILITY} from '@/components/dashboard/dashboard-map-layers.js'
import DashboardVolumesChart from '@/components/dashboard/dashboard-volumes-chart.js'
import DashboardOriginVolumes from '@/components/dashboard/dashboard-origin-volumes.js'
import DashboardPointsMapLoader from '@/components/dashboard/dashboard-points-map-loader.js'
import DeferredRender from '@/components/ui/deferred-render.js'
import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import {ZONE_ICONS} from '@/components/zones/zone-icons.js'
import {zoneTypePresentations} from '@/components/zones/zone-types.js'
import {
  getDeclarationsURL,
  getMyDeclarationsURL,
  getPointsPrelevementURL
} from '@/lib/urls.js'
import {
  getUsageColor,
  getUsageLabel,
  isDashboardVisibleUsage
} from '@/lib/water-uses.js'
import {dashboardReadError, loadDashboardTerritory} from '@/lib/dashboard-client.js'
import {buildDashboardLocation, readLegacyDashboardHash, removeDashboardZoneFromLocation} from '@/lib/dashboard-url.js'

const DeferredDashboardContent = ({children, minHeight}) => (
  <DeferredRender
    minHeight={minHeight}
    placeholder={(
      <div
        className='flex items-center justify-center bg-gray-100 text-center'
        role='status'
        style={{minHeight}}
      >
        Chargement de la visualisation…
      </div>
    )}
    rootMargin='400px 0px'
  >
    {children}
  </DeferredRender>
)

const DashboardPointsMap = props => (
  <DeferredDashboardContent minHeight='clamp(360px, 56vw, 430px)'>
    <DashboardPointsMapLoader {...props} />
  </DeferredDashboardContent>
)

const DynamicDashboardWaterResources = dynamic(
  () => import('@/components/dashboard/dashboard-water-resources.js'),
  {ssr: false}
)

const DashboardWaterResources = props => (
  <DynamicDashboardWaterResources {...props} />
)

const DynamicDashboardSeries = dynamic(
  () => import('@/components/points-prelevement/series-options-loader.js'),
  {ssr: false}
)

const WATER_BODY_TYPE_OPTIONS = [
  {value: 'SUPERFICIELLE', label: 'Eau superficielle'},
  {value: 'SOUTERRAIN', label: 'Eau souterraine'},
  {value: 'TRANSITION', label: 'Eau de transition'}
]
const WATER_BODY_TYPE_VALUES = WATER_BODY_TYPE_OPTIONS.map(option => option.value)
const DECLARATION_PERIOD_SEGMENTS = [
  {
    value: 'month',
    label: 'Mois',
    iconId: 'fr-icon-calendar-line'
  },
  {
    value: 'week',
    label: 'Semaines',
    iconId: 'fr-icon-calendar-2-line'
  }
]
const NO_WATER_BODY_TYPES_SENTINEL = '__none__'
const PRELEVEUR_POINTS_MAP_DESCRIPTION = 'Cette carte affiche vos points de prélèvement. Vous pouvez aussi afficher les points de suivi de la ressource (niveaux de nappe, débit des cours d\'eau) via la légende.'
const VOLUME_CHART_SCOPE_NOTICE = 'Volumes représentant uniquement les déclarations enregistrées sur Partageons l’Eau, pouvant être inférieurs aux volumes réels du territoire.'
const WITHDRAWN_VOLUME_CHART_SUBTITLE = `Eau prélevée dans le milieu naturel (cours d'eau, nappe, plan d'eau, retenue), qu'elle y retourne ensuite ou non. ${VOLUME_CHART_SCOPE_NOTICE}`
const DISCHARGED_VOLUME_CHART_SUBTITLE = `Eau restituée, après utilisation, au milieu où elle a été prélevée. ${VOLUME_CHART_SCOPE_NOTICE}`
const EMPTY_ARRAY = []
const EMPTY_FILTERS = {}
// The App Router can restore a previous server payload when navigating back.
// Track only whether its initial read was used, never the data or the scope.
const consumedStatistics = new WeakSet()
const DASHBOARD_HASH_PREFIX = 'dashboard?'

function formatZoneLabel(zone) {
  const typeLabel = zoneTypePresentations[zone.type]?.label ?? zone.type
  return `${typeLabel} ${zone.name}`
}

function formatCount(count, singular, plural = `${singular}s`) {
  return `${new Intl.NumberFormat('fr-FR').format(count)} ${count > 1 ? plural : singular}`
}

function getGreetingName(user) {
  if (user?.role === 'DECLARANT' && user.declarantRole === 'COLLECTEUR') {
    return [user.firstName, user.lastName].filter(Boolean).join(' ')
      || user.socialReason
      || user.firstName
      || ''
  }

  if (user?.role === 'DECLARANT') {
    return user.socialReason || user.firstName || [user.firstName, user.lastName].filter(Boolean).join(' ')
  }

  return user?.firstName || user?.name?.split(' ')?.[0] || ''
}

function areSameValues(firstValues, secondValues) {
  return firstValues.length === secondValues.length
    && firstValues.every((value, index) => secondValues[index] === value)
}

function splitDashboardHashValues(value) {
  return String(value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
}

function parseDashboardHashWaterBodyTypes(value) {
  if (value === null) {
    return WATER_BODY_TYPE_VALUES
  }

  if (value === NO_WATER_BODY_TYPES_SENTINEL) {
    return []
  }

  const values = splitDashboardHashValues(value)
    .filter(item => WATER_BODY_TYPE_VALUES.includes(item))

  return values.length > 0 ? values : WATER_BODY_TYPE_VALUES
}

function parseDashboardHash(hash) {
  const hashValue = hash.startsWith('#') ? hash.slice(1) : hash

  if (!hashValue.startsWith(DASHBOARD_HASH_PREFIX)) {
    return null
  }

  const params = new URLSearchParams(hashValue.slice(DASHBOARD_HASH_PREFIX.length))
  const parsedYear = Number(params.get('year'))

  return {
    period: params.get('period') ?? '',
    periodType: params.get('periodType') ?? '',
    waterBodyTypes: parseDashboardHashWaterBodyTypes(params.get('waterBodyTypes') ?? params.get('waterBodyType')),
    year: Number.isFinite(parsedYear) ? parsedYear : '',
    zoneCodes: splitDashboardHashValues(params.get('zones'))
  }
}

function replaceDashboardUrl(options, multiZone) {
  if (typeof window === 'undefined') {
    return
  }

  const url = buildDashboardLocation(window.location, multiZone ? options : {...options, zoneCodes: []})
  window.history.replaceState(window.history.state, '', url)
}

function isSameDashboardFilterState(current, next) {
  return current.period === next.period
    && current.periodType === next.periodType
    && String(current.year) === String(next.year)
    && areSameValues(current.zoneCodes, next.zoneCodes)
    && areSameValues(current.waterBodyTypes, next.waterBodyTypes)
}

function getDeclarationProgress(item) {
  if (!item?.totalPointsCount) {
    return 0
  }

  return Math.round((item.declaredPointsCount / item.totalPointsCount) * 100)
}

const DashboardError = ({error}) => {
  if (!error) {
    return null
  }

  return (
    <div className='fr-alert fr-alert--error fr-mb-4w'>
      <p>{error}</p>
    </div>
  )
}

const RefreshSpinner = ({className = 'h-4 w-4'}) => (
  <span
    aria-hidden='true'
    className={`inline-block shrink-0 animate-spin rounded-full border-2 border-[#000091]/25 border-t-[#000091] ${className}`}
  />
)

const DashboardRefreshStatus = ({isLoading}) => {
  if (!isLoading) {
    return null
  }

  return (
    <div
      aria-atomic='true'
      aria-live='polite'
      className='fixed left-4 right-4 top-20 z-50 inline-flex items-center justify-center gap-2 border border-[#000091]/20 bg-white px-4 py-3 text-sm font-medium text-[#000091] shadow-lg sm:left-auto sm:justify-start'
      role='status'
    >
      <RefreshSpinner />
      <span>Actualisation du tableau de bord...</span>
    </div>
  )
}

const InlineRefreshStatus = () => (
  <span className='inline-flex items-center gap-2 text-sm font-medium text-[#000091]'>
    <RefreshSpinner className='h-3.5 w-3.5' />
    <span>Actualisation...</span>
  </span>
)

function getVolumeChartForRole(chart, isDeclarant) {
  if (!isDeclarant) {
    return chart
  }

  if (chart?.key === 'withdrawn') {
    return {
      ...chart,
      title: 'Volumes prélevés par usage'
    }
  }

  return chart
}

function isCollectorDashboard(user, dashboard) {
  return user?.declarantRole === 'COLLECTEUR' || dashboard?.scope === 'COLLECTOR'
}

function isDeclarantDashboard(user, dashboard) {
  return user?.role === 'DECLARANT'
    || dashboard?.scope === 'DECLARANT'
    || dashboard?.scope === 'COLLECTOR'
}

function getDashboardVariant(user, dashboard) {
  const isDeclarant = isDeclarantDashboard(user, dashboard)
  const isCollector = isCollectorDashboard(user, dashboard)

  return {
    isCollector,
    isDeclarant,
    isPreleveurDeclarant: isDeclarant && !isCollector
  }
}

function getDashboardLinks({isDeclarant, isPreleveurDeclarant}) {
  return {
    declarationsURL: isDeclarant ? getMyDeclarationsURL() : getDeclarationsURL(),
    declarationsURLLabel: isDeclarant ? 'Accéder au suivi' : 'Accéder à la page',
    pointsLegendLabel: isPreleveurDeclarant ? 'Mes points de prélèvement' : 'Points de prélèvement',
    pointsSectionTitle: isPreleveurDeclarant
      ? 'Mes points de prélèvement'
      : 'Ressources et prélèvements de mon territoire',
    pointsURL: getPointsPrelevementURL()
  }
}

function getMonitoringStationsSignature(stations) {
  return JSON.stringify([...stations].sort((first, second) => first.id.localeCompare(second.id)))
}

const KeyFiguresSection = ({
  pointsURL,
  showUsageDistribution,
  totalPoints,
  usageDistribution
}) => (
  <div className='border border-gray-200 bg-white p-5 md:p-6'>
    <div className={`grid gap-4 ${showUsageDistribution ? 'md:grid-cols-2' : ''}`}>
      <div className='border border-gray-200 p-4'>
        <div className='flex items-start justify-between gap-4'>
          <div>
            <p className='fr-text--sm fr-mb-1v text-gray-600'>Nombre total de points</p>
            <p className='fr-h4 fr-mb-0'>
              {formatCount(totalPoints, 'point de prélèvement', 'points de prélèvement')}
            </p>
          </div>

          <Link className='fr-link shrink-0 text-sm' href={pointsURL}>
            Accéder à la page
          </Link>
        </div>
      </div>

      {showUsageDistribution && (
        <div className='border border-gray-200 p-4'>
          <p className='fr-text--sm fr-mb-2v text-gray-600'>Répartition par usage</p>

          {usageDistribution.length > 0 ? (
            <ul className='m-0 flex list-none flex-col gap-2 p-0'>
              {usageDistribution.map(item => (
                <li
                  key={item.usage.id ?? item.usage.code}
                  className='flex items-center justify-between gap-4'
                >
                  <span className='flex min-w-0 items-center gap-2'>
                    <span
                      aria-hidden='true'
                      className='block h-3 w-3 shrink-0 rounded-full'
                      style={{backgroundColor: getUsageColor(item.usage)}}
                    />
                    <span className='truncate' title={getUsageLabel(item.usage)}>
                      {getUsageLabel(item.usage)}
                    </span>
                  </span>
                  <span className='shrink-0 font-semibold'>
                    {formatCount(item.count, 'point')}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className='fr-text--sm fr-mb-0 text-gray-600'>
              Aucune exploitation avec usage renseigné.
            </p>
          )}
        </div>
      )}
    </div>
  </div>
)

const DashboardBlock = ({
  actions = null,
  boxed = false,
  children,
  className = 'mt-8',
  hidden = false,
  title
}) => {
  const blockClassName = boxed
    ? `${className} border border-gray-200 bg-white p-5 md:p-6`
    : className

  return (
    <section className={blockClassName} hidden={hidden}>
      <div className='mb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between'>
        <h2 className='fr-h2 fr-mb-0 text-[#000091]'>{title}</h2>
        {actions}
      </div>

      {children}
    </section>
  )
}

const subscribeToHydration = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

const DashboardZoneFilter = ({disabled, label, multiple, onChange, options, value}) => {
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot)
  return (
    <div className='w-full md:w-[380px]'>
      <GroupedMultiselect
        searchable
        id={multiple ? undefined : 'dashboard-zone'}
        multiple={multiple}
        confirmSelection={multiple}
        showSelectionActions={multiple}
        minSelected={1}
        minSelectionMessage='Sélectionnez au moins une zone.'
        disabled={disabled || (!multiple && !hydrated)}
        label={label}
        options={options}
        placeholder={multiple ? 'Sélectionner des zones' : 'Sélectionner un territoire'}
        value={value}
        onChange={onChange}
      />
    </div>
  )
}

const PointsMapSection = ({
  className = 'mt-6',
  description,
  initialLayerVisibility,
  isLoading,
  mapScope,
  monitoringStations,
  pointsLegendLabel,
  pointsSectionTitle,
  pointsURL,
  preferUsageName = false,
  selectedZoneCodes,
  selectedZoneId,
  showCollecteurs,
  showPreleveurs
}) => (
  <section className={`border border-gray-200 bg-white p-5 md:p-6 ${className}`}>
    <div className='mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between'>
      <div className='flex flex-wrap items-baseline gap-x-4 gap-y-1'>
        <h3 className='fr-h3 fr-mb-0'>{pointsSectionTitle}</h3>
        <Link className='fr-link text-sm' href={pointsURL}>
          Accéder à la page
        </Link>
      </div>

      {isLoading && <InlineRefreshStatus />}
    </div>

    <DashboardPointsMap
      initialLayerVisibility={initialLayerVisibility}
      scope={mapScope}
      monitoringStations={monitoringStations}
      pointsLegendLabel={pointsLegendLabel}
      preferUsageName={preferUsageName}
      selectedZoneCodes={selectedZoneCodes}
      selectedZoneId={selectedZoneId}
      showCollecteurs={showCollecteurs}
      showPreleveurs={showPreleveurs}
    />

    {description && (
      <p className='fr-text--sm fr-mb-0 fr-mt-2w text-[var(--text-mention-grey)]'>
        {description}
      </p>
    )}
  </section>
)

const DeclarantSeriesSection = ({
  className = 'mt-6',
  user
}) => (
  <section className={`border border-gray-200 bg-white p-5 md:p-6 ${className}`}>
    <DeferredDashboardContent minHeight={240}>
      <DynamicDashboardSeries
        preleveurId={user?.id}
        subtitle='Volumes représentant uniquement vos prélèvements déclarés via Partageons l’Eau'
        title='Évolution de mes prélèvements'
        titleComponent='h3'
      />
    </DeferredDashboardContent>
  </section>
)

const RegisteredPrelevementsSection = ({
  className = 'mt-6',
  declarationsURL,
  declarationsURLLabel,
  isLoading,
  onPeriodChange,
  onPeriodTypeChange,
  periodOptions,
  registeredPrelevementsByUsage,
  selectedPeriod,
  selectedPeriodType,
  showReminder,
  title = 'Prélèvements enregistrés sur Partageons l’Eau'
}) => (
  <section className={`border border-gray-200 bg-white p-5 md:p-6 ${className}`}>
    <div className='mb-5 flex flex-col gap-4 md:flex-row md:items-start md:justify-between'>
      <div className='flex flex-wrap items-baseline gap-x-4 gap-y-1'>
        <h3 className='fr-h3 fr-mb-0'>
          {title}
        </h3>
        <Link className='fr-link text-sm' href={declarationsURL}>
          {declarationsURLLabel}
        </Link>
      </div>

      <div className='flex w-full flex-col gap-2 md:ml-auto md:w-auto md:flex-row md:items-start md:justify-end'>
        <SegmentedControl
          hideLegend
          small
          legend='Afficher par'
          segments={DECLARATION_PERIOD_SEGMENTS.map(segment => ({
            iconId: segment.iconId,
            label: segment.label,
            nativeInputProps: {
              checked: selectedPeriodType === segment.value,
              disabled: isLoading,
              onChange: () => onPeriodTypeChange(segment.value)
            }
          }))}
        />

        <div className='fr-select-group mb-0 md:w-[260px]'>
          <label className='sr-only' htmlFor='dashboard-declaration-period'>
            Période
          </label>
          <select
            className='fr-select'
            disabled={isLoading || periodOptions.length === 0}
            id='dashboard-declaration-period'
            value={selectedPeriod}
            onChange={onPeriodChange}
          >
            {periodOptions.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>

    {registeredPrelevementsByUsage.length > 0 ? (
      <div className='grid gap-4 md:grid-cols-2'>
        {registeredPrelevementsByUsage.map(item => {
          const usageColor = getUsageColor(item.usage)
          const usageLabel = getUsageLabel(item.usage)
          const progress = getDeclarationProgress(item)

          return (
            <article
              key={item.usage.id ?? item.usage.code}
              className='flex min-h-[190px] flex-col border border-gray-200 p-3'
            >
              <div
                aria-label={`${progress} % des points ont fait l'objet d'une déclaration`}
                className='h-4 w-full bg-gray-200'
                role='img'
              >
                <div
                  className='h-full'
                  style={{
                    backgroundColor: usageColor,
                    backgroundImage: 'repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.45) 0, rgba(255, 255, 255, 0.45) 5px, transparent 5px, transparent 10px)',
                    width: `${progress}%`
                  }}
                />
              </div>

              <h3 className='fr-mb-2v mt-3 flex items-center gap-2 text-lg font-semibold'>
                <span
                  aria-hidden='true'
                  className='block h-3 w-3 shrink-0 rounded-full'
                  style={{backgroundColor: usageColor}}
                />
                {usageLabel}
              </h3>

              <div className='flex flex-col gap-1 text-xs text-gray-700'>
                <p className='fr-mb-0 flex items-baseline justify-between gap-4'>
                  <span>Points ayant fait l&apos;objet d&apos;une déclaration</span>
                  <strong className='shrink-0 tabular-nums'>{item.declaredPointsCount}</strong>
                </p>
                <p className='fr-mb-0 flex items-baseline justify-between gap-4'>
                  <span>Points n&apos;ayant pas fait l&apos;objet d&apos;une déclaration</span>
                  <strong className='shrink-0 tabular-nums'>{item.missingPointsCount}</strong>
                </p>
              </div>

              {showReminder && (
                <div className='mt-auto pt-3'>
                  <div className='w-fit border border-gray-200 bg-gray-100 px-3 py-2 text-xs text-gray-500'>
                    À venir, relancer les préleveurs en retard
                  </div>
                </div>
              )}
            </article>
          )
        })}
      </div>
    ) : (
      <p className='fr-text--sm fr-mb-0 text-gray-600'>
        Aucun prélèvement enregistré pour les zones sélectionnées.
      </p>
    )}
  </section>
)

const DashboardVolumeCharts = ({
  dischargedChart,
  isLoading,
  onVolumeYearChange,
  onWaterBodyTypesChange,
  selectedVolumeYear,
  selectedWaterBodyTypes,
  volumeYearOptions,
  withdrawnChart
}) => (
  <>
    {withdrawnChart && (
      <DashboardVolumesChart
        chart={withdrawnChart}
        isLoading={isLoading}
        selectedWaterBodyTypes={selectedWaterBodyTypes}
        selectedYear={selectedVolumeYear}
        subtitle={WITHDRAWN_VOLUME_CHART_SUBTITLE}
        waterBodyTypeOptions={WATER_BODY_TYPE_OPTIONS}
        yearOptions={volumeYearOptions}
        onWaterBodyTypesChange={onWaterBodyTypesChange}
        onYearChange={onVolumeYearChange}
      />
    )}

    {dischargedChart && (
      <DashboardVolumesChart
        chart={dischargedChart}
        isLoading={isLoading}
        selectedWaterBodyTypes={selectedWaterBodyTypes}
        selectedYear={selectedVolumeYear}
        subtitle={DISCHARGED_VOLUME_CHART_SUBTITLE}
        waterBodyTypeOptions={WATER_BODY_TYPE_OPTIONS}
        yearOptions={volumeYearOptions}
        onWaterBodyTypesChange={onWaterBodyTypesChange}
        onYearChange={onVolumeYearChange}
      />
    )}
  </>
)

function selectionFilters(dashboard, multiZone) {
  return multiZone ? {zoneCodes: dashboard?.selectedZoneCodes} : {zoneId: dashboard?.selectedZoneId}
}

function sameDashboardScope(left, right, multiZone) {
  return left?.scope === right?.scope && (multiZone
    ? areSameValues(left?.selectedZoneCodes ?? [], right?.selectedZoneCodes ?? [])
    : left?.selectedZoneId === right?.selectedZoneId)
}

async function readTerritory(filters, options) {
  try {
    return await loadDashboardTerritory(filters, options)
  } catch (error) {
    if (error.code !== 403 || !filters.zoneId || options.signal.aborted) throw error
    // A mandate may have expired since the server rendered the page.
    return loadDashboardTerritory({...filters, zoneId: undefined}, options)
  }
}

const DashboardPage = ({
  declarationActions = null,
  initialDashboard,
  initialError,
  initialStatistics,
  initialFilters = EMPTY_FILTERS,
  user
}) => {
  const hasAppliedInitialHashRef = useRef(false)
  const territoryReloadRequestIdRef = useRef(0)
  const territoryControllerRef = useRef(null)
  const [restoredRead] = useState(() => consumedStatistics.has(initialStatistics) ? initialStatistics : null)
  const restored = Boolean(initialStatistics && initialStatistics === restoredRead)
  const [dashboard, setDashboard] = useState(restored ? null : initialDashboard)
  const multiZone = user?.role === 'ADMIN'
  const selectedZoneCodes = dashboard?.selectedZoneCodes ?? EMPTY_ARRAY
  const selectedZoneId = dashboard?.selectedZoneId ?? null
  const [pendingZoneId, setPendingZoneId] = useState(null)
  const [selectedPeriodType, setSelectedPeriodType] = useState(
    initialDashboard?.registeredPrelevements?.selectedPeriodType ?? initialFilters.periodType ?? 'month'
  )
  const [selectedPeriod, setSelectedPeriod] = useState(
    initialDashboard?.registeredPrelevements?.selectedPeriod ?? initialFilters.period ?? ''
  )
  const [selectedVolumeYear, setSelectedVolumeYear] = useState(
    initialDashboard?.volumesByUsage?.selectedYear ?? initialFilters.year ?? ''
  )
  const [selectedWaterBodyTypes, setSelectedWaterBodyTypes] = useState(
    initialDashboard?.volumesByUsage?.selectedWaterBodyTypes
      ?? parseDashboardHashWaterBodyTypes(initialFilters.waterBodyTypes ?? initialFilters.waterBodyType ?? null)
  )
  const [error, setError] = useState(initialError)
  const [isTerritoryLoading, setIsTerritoryLoading] = useState(false)
  const [isInitialStatisticsLoading, setIsInitialStatisticsLoading] = useState(Boolean(initialStatistics))
  const [monitoringState, setMonitoringState] = useState({zoneCodesKey: null, stations: EMPTY_ARRAY})
  const monitoringStations = monitoringState.zoneCodesKey === (selectedZoneId ?? selectedZoneCodes.join(',')) ? monitoringState.stations : EMPTY_ARRAY

  const zones = dashboard?.zones ?? EMPTY_ARRAY
  const usageDistribution = (dashboard?.metrics?.usageDistribution ?? EMPTY_ARRAY)
    .filter(item => isDashboardVisibleUsage(item.usage))
  const registeredPrelevements = dashboard?.registeredPrelevements
  const registeredPrelevementsByUsage = (registeredPrelevements?.byUsage ?? EMPTY_ARRAY)
    .filter(item => isDashboardVisibleUsage(item.usage))
  const periodOptions = registeredPrelevements?.periodOptions ?? EMPTY_ARRAY
  const volumesByUsage = dashboard?.volumesByUsage
  const volumeYearOptions = volumesByUsage?.yearOptions ?? EMPTY_ARRAY
  const hasOrigins = Array.isArray(volumesByUsage?.originOptions)
  const selectedOrigin = hasOrigins ? volumesByUsage.selectedOrigin : undefined
  const volumeFlowType = hasOrigins ? volumesByUsage.flowType : undefined
  const totalPoints = dashboard?.metrics?.totalPoints ?? 0
  const {
    isCollector,
    isDeclarant,
    isPreleveurDeclarant
  } = getDashboardVariant(user, dashboard)
  const greetingName = getGreetingName(user)
  const {
    declarationsURL,
    declarationsURLLabel,
    pointsLegendLabel,
    pointsSectionTitle,
    pointsURL
  } = getDashboardLinks({isDeclarant, isPreleveurDeclarant})
  const withdrawnChart = getVolumeChartForRole(volumesByUsage?.charts?.withdrawn, isDeclarant)
  const dischargedChart = getVolumeChartForRole(volumesByUsage?.charts?.discharged, isDeclarant)
  const hasSelectableZones = zones.length > 0
  const hasStatistics = Boolean(registeredPrelevements && volumesByUsage)
  const isZoneFilterDisabled = !hasSelectableZones || isTerritoryLoading
  const showWaterResourcesTitle = user?.role !== 'ADMIN'

  const zoneOptions = useMemo(() =>
    zones.map(zone => {
      const label = formatZoneLabel(zone)
      const presentation = zoneTypePresentations[zone.type] ?? {
        className: 'border-gray-300 bg-gray-100 text-gray-700',
        iconClassName: ZONE_ICONS.mapPin2,
        label: zone.type
      }

      return {
        value: multiZone ? zone.code : zone.id,
        label,
        content: (
          <span className='flex min-w-0 flex-1 items-center justify-between gap-2'>
            <span className='truncate'>{zone.name}</span>
            <span className={`inline-flex shrink-0 items-center gap-1 border px-1.5 py-0.5 text-xs font-medium ${presentation.className}`}>
              <span
                className={`${presentation.iconClassName} [&::after]:![--icon-size:0.72rem] [&::before]:![--icon-size:0.72rem]`}
                aria-hidden='true'
              />
              {presentation.label}
            </span>
          </span>
        ),
        title: multiZone || !zone.code ? label : `${label} (${zone.code})`
      }
    }), [zones, multiZone])

  const normalizeZoneCodes = useCallback(codes => {
    const selectedSet = new Set(codes)
    return zones
      .map(zone => zone.code)
      .filter(code => selectedSet.has(code))
  }, [zones])

  // A user may switch territories while the server is still delivering the
  // initial read. Only the currently selected request may update this snapshot.
  useEffect(() => {
    if (!initialStatistics) return
    const controller = new AbortController()
    territoryControllerRef.current = controller
    const requestId = ++territoryReloadRequestIdRef.current
    setIsInitialStatisticsLoading(true)

    async function loadInitialStatistics() {
      try {
        let data
        if (restored) {
          // The default zone and the user's grants may have changed while away.
          data = await loadDashboardTerritory(initialFilters, {signal: controller.signal})
        } else {
          consumedStatistics.add(initialStatistics)
          const result = await initialStatistics
          if (controller.signal.aborted || territoryReloadRequestIdRef.current !== requestId) return
          if (result.success) {
            data = result.data
          } else if (result.code === 403 && !multiZone && initialDashboard.selectedZoneId) {
            data = await loadDashboardTerritory(initialFilters, {signal: controller.signal})
          } else {
            throw dashboardReadError(result.code, result.error)
          }
          if (!data.metrics && !sameDashboardScope(data, initialDashboard, multiZone)) {
            data = await loadDashboardTerritory({
              ...initialFilters, ...selectionFilters(data, multiZone)
            }, {signal: controller.signal})
          }
        }
        if (controller.signal.aborted || territoryReloadRequestIdRef.current !== requestId) return
        if (!data?.registeredPrelevements || !data?.volumesByUsage) throw new Error('Impossible de charger les indicateurs du territoire.')
        setDashboard(restored || !sameDashboardScope(data, initialDashboard, multiZone) ? data : {...initialDashboard, ...data})
        setSelectedPeriodType(data.registeredPrelevements.selectedPeriodType)
        setSelectedPeriod(data.registeredPrelevements.selectedPeriod)
        setSelectedVolumeYear(data.volumesByUsage.selectedYear)
        setSelectedWaterBodyTypes(data.volumesByUsage.selectedWaterBodyTypes ?? WATER_BODY_TYPE_VALUES)
      } catch (error) {
        if (!controller.signal.aborted && territoryReloadRequestIdRef.current === requestId) {
          if (error.code === 401 || error.code === 403) setDashboard(null)
          setError(error.message || 'Impossible de charger les indicateurs du territoire.')
        }
      } finally {
        if (!controller.signal.aborted && territoryReloadRequestIdRef.current === requestId) {
          setIsInitialStatisticsLoading(false)
        }
      }
    }

    loadInitialStatistics()
    return () => controller.abort()
  }, [initialDashboard, initialFilters, initialStatistics, multiZone, restored])

  const reloadDashboard = useCallback(async ({
    origin = selectedOrigin ?? 'auto',
    flowType = volumeFlowType ?? 'PRELEVEMENT',
    period = selectedPeriod,
    periodType = selectedPeriodType,
    waterBodyTypes = selectedWaterBodyTypes,
    year = selectedVolumeYear,
    zoneCodes = selectedZoneCodes,
    zoneId = selectedZoneId,
    sections
  } = {}) => {
    const requestId = territoryReloadRequestIdRef.current + 1
    territoryReloadRequestIdRef.current = requestId
    territoryControllerRef.current?.abort()
    const controller = new AbortController()
    territoryControllerRef.current = controller

    setIsTerritoryLoading(true)
    setIsInitialStatisticsLoading(false)
    setError(null)

    try {
      let data = await readTerritory({
        includePoints: false,
        origin, flowType,
        period,
        periodType,
        waterBodyTypes,
        year,
        ...(multiZone ? {zoneCodes} : {zoneId}),
        sections
      }, {signal: controller.signal})

      // A permission/scope change can normalize the selected zones. Never merge
      // a partial response into figures that belonged to the previous scope.
      let partial = Boolean(sections)
      if (partial && !sameDashboardScope(data, dashboard, multiZone)) {
        data = await loadDashboardTerritory({includePoints: false, origin, flowType, period, periodType, waterBodyTypes, year, ...selectionFilters(data, multiZone)}, {signal: controller.signal})
        partial = false
      }

      if (territoryReloadRequestIdRef.current !== requestId) {
        return
      }

      if (data) {
        const nextSelectedZoneCodes = data.selectedZoneCodes ?? zoneCodes
        const nextSelectedPeriodType = data.registeredPrelevements?.selectedPeriodType ?? periodType
        const nextSelectedPeriod = data.registeredPrelevements?.selectedPeriod ?? period
        const nextSelectedYear = data.volumesByUsage ? data.volumesByUsage.selectedYear : year
        const nextSelectedWaterBodyTypes = data.volumesByUsage?.selectedWaterBodyTypes ?? waterBodyTypes

        setDashboard(current => partial ? {...current, ...data} : data)
        setSelectedPeriodType(nextSelectedPeriodType)
        setSelectedPeriod(nextSelectedPeriod)
        setSelectedVolumeYear(nextSelectedYear)
        setSelectedWaterBodyTypes(nextSelectedWaterBodyTypes)
        const nextVolumes = data.volumesByUsage ?? (partial ? dashboard?.volumesByUsage : null)
        replaceDashboardUrl({
          origin: nextVolumes?.originOptions ? nextVolumes.selectedOrigin ?? 'auto' : undefined,
          flowType: nextVolumes?.flowType,
          period: nextSelectedPeriod,
          periodType: nextSelectedPeriodType,
          waterBodyTypes: nextSelectedWaterBodyTypes,
          year: nextSelectedYear,
          zoneCodes: nextSelectedZoneCodes
        }, multiZone)
      } else {
        setError('Impossible de charger le tableau de bord.')
      }
    } catch (error) {
      if (!controller.signal.aborted && territoryReloadRequestIdRef.current === requestId) {
        if (error.code === 401 || error.code === 403) setDashboard(null)
        setError(error.message || 'Impossible de charger le tableau de bord.')
      }
    } finally {
      if (territoryReloadRequestIdRef.current === requestId) {
        setIsTerritoryLoading(false)
        setPendingZoneId(null)
      }
    }
  }, [
    dashboard,
    multiZone,
    selectedZoneId,
    selectedOrigin,
    volumeFlowType,
    selectedPeriod,
    selectedPeriodType,
    selectedVolumeYear,
    selectedWaterBodyTypes,
    selectedZoneCodes
  ])

  useEffect(() => () => territoryControllerRef.current?.abort(), [])

  useEffect(() => {
    if (multiZone) return
    const cleaned = removeDashboardZoneFromLocation(window.location)
    if (cleaned !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, '', cleaned)
    }
    const restoreDefault = event => { if (event.persisted) window.location.reload() }
    window.addEventListener('pageshow', restoreDefault)
    return () => window.removeEventListener('pageshow', restoreDefault)
  }, [multiZone])

  useEffect(() => {
    if (
      hasAppliedInitialHashRef.current
      || selectedZoneCodes.length === 0
      || !selectedPeriod
      || !selectedPeriodType
      || !selectedVolumeYear
    ) {
      return
    }

    hasAppliedInitialHashRef.current = true

    const legacyHash = readLegacyDashboardHash(window.location)
    const hashFilters = legacyHash ? parseDashboardHash(legacyHash) : null

    if (!hashFilters) {
      replaceDashboardUrl({
        origin: selectedOrigin,
        flowType: volumeFlowType,
        period: selectedPeriod,
        periodType: selectedPeriodType,
        waterBodyTypes: selectedWaterBodyTypes,
        year: selectedVolumeYear,
        zoneCodes: selectedZoneCodes
      }, multiZone)
      return
    }

    const nextZoneCodes = multiZone && hashFilters.zoneCodes.length > 0
      ? normalizeZoneCodes(hashFilters.zoneCodes)
      : selectedZoneCodes
    const nextFilters = {
      period: hashFilters.period || selectedPeriod,
      periodType: hashFilters.periodType || selectedPeriodType,
      waterBodyTypes: hashFilters.waterBodyTypes,
      year: hashFilters.year || selectedVolumeYear,
      zoneCodes: nextZoneCodes.length > 0 ? nextZoneCodes : selectedZoneCodes
    }
    const currentFilters = {
      period: selectedPeriod,
      periodType: selectedPeriodType,
      waterBodyTypes: selectedWaterBodyTypes,
      year: selectedVolumeYear,
      zoneCodes: selectedZoneCodes
    }

    if (isSameDashboardFilterState(currentFilters, nextFilters)) {
      replaceDashboardUrl({...nextFilters, origin: selectedOrigin, flowType: volumeFlowType}, multiZone)
      return
    }

    async function reloadHashDashboard() {
      await reloadDashboard(nextFilters)
    }

    reloadHashDashboard()
  }, [
    multiZone,
    normalizeZoneCodes,
    reloadDashboard,
    selectedOrigin,
    volumeFlowType,
    selectedPeriod,
    selectedPeriodType,
    selectedVolumeYear,
    selectedWaterBodyTypes,
    selectedZoneCodes
  ])

  const handleZoneChange = useCallback(async nextValue => {
    const nextZoneCodes = normalizeZoneCodes(nextValue)

    if (nextZoneCodes.length === 0 || areSameValues(nextZoneCodes, normalizeZoneCodes(selectedZoneCodes))) {
      return
    }

    await reloadDashboard({zoneCodes: nextZoneCodes, origin: 'auto', ...(hasOrigins && {year: ''})})
  }, [hasOrigins, normalizeZoneCodes, reloadDashboard, selectedZoneCodes])

  function handleSingleZoneChange([zoneId]) {
    if (!zoneId || zoneId === (pendingZoneId ?? selectedZoneId)) return
    setPendingZoneId(zoneId)
    reloadDashboard({zoneId, origin: 'auto', ...(hasOrigins && {year: ''})})
  }

  const handlePeriodTypeChange = useCallback(async nextPeriodType => {
    if (nextPeriodType === selectedPeriodType) {
      return
    }

    await reloadDashboard({
      period: '',
      periodType: nextPeriodType,
      sections: ['registeredPrelevements']
    })
  }, [reloadDashboard, selectedPeriodType])

  const handlePeriodChange = useCallback(async event => {
    const nextPeriod = event.target.value

    await reloadDashboard({period: nextPeriod, sections: ['registeredPrelevements']})
  }, [reloadDashboard])

  const handleVolumeYearChange = useCallback(async nextYear => {
    await reloadDashboard({origin: 'auto', year: nextYear, sections: ['volumesByUsage']})
  }, [reloadDashboard])

  const handleWaterBodyTypesChange = useCallback(async nextWaterBodyTypes => {
    await reloadDashboard({waterBodyTypes: nextWaterBodyTypes, sections: ['volumesByUsage']})
  }, [reloadDashboard])

  const handleMonitoringStationsChange = useCallback((stations, zoneCodesKey) => {
    setMonitoringState(current =>
      current.zoneCodesKey === zoneCodesKey && getMonitoringStationsSignature(current.stations) === getMonitoringStationsSignature(stations)
        ? current
        : {stations, zoneCodesKey})
  }, [])

  const currentZoneId = pendingZoneId ?? selectedZoneId
  const zoneFilter = (multiZone || hasSelectableZones) && (
    <DashboardZoneFilter
      disabled={multiZone ? isZoneFilterDisabled : zones.length === 1}
      label={isDeclarant ? 'Territoire' : 'Filtrer le contenu de la page par :'}
      multiple={multiZone}
      options={zoneOptions}
      value={multiZone ? selectedZoneCodes : [currentZoneId]}
      onChange={multiZone ? handleZoneChange : handleSingleZoneChange}
    />
  )
  const statistics = hasStatistics ? (
    <>
      <RegisteredPrelevementsSection
        className={isDeclarant ? 'mt-0' : 'mt-6'}
        declarationsURL={declarationsURL}
        declarationsURLLabel={declarationsURLLabel}
        isLoading={isTerritoryLoading}
        periodOptions={periodOptions}
        registeredPrelevementsByUsage={registeredPrelevementsByUsage}
        selectedPeriod={selectedPeriod}
        selectedPeriodType={selectedPeriodType}
        showReminder={!isPreleveurDeclarant}
        title={isDeclarant ? 'Prélèvements déclarés' : undefined}
        onPeriodChange={handlePeriodChange}
        onPeriodTypeChange={handlePeriodTypeChange}
      />
      {hasOrigins ? (
        <DashboardOriginVolumes
          key={multiZone ? JSON.stringify(selectedZoneCodes) : selectedZoneId}
          data={volumesByUsage}
          isLoading={isTerritoryLoading}
          onFlowChange={flowType => reloadDashboard({flowType, origin: 'auto', sections: ['volumesByUsage']})}
          onOriginChange={origin => reloadDashboard({origin, sections: ['volumesByUsage']})}
          onYearChange={handleVolumeYearChange}
        />
      ) : (
        <DashboardVolumeCharts
          dischargedChart={dischargedChart}
          isLoading={isTerritoryLoading}
          selectedVolumeYear={selectedVolumeYear}
          selectedWaterBodyTypes={selectedWaterBodyTypes}
          volumeYearOptions={volumeYearOptions}
          withdrawnChart={withdrawnChart}
          onVolumeYearChange={handleVolumeYearChange}
          onWaterBodyTypesChange={handleWaterBodyTypesChange}
        />
      )}
    </>
  ) : (
    <div className='mt-6 min-h-48 border border-gray-200 bg-white p-5 text-gray-600'>
      {isInitialStatisticsLoading || isTerritoryLoading ? (
        <p role='status'>Chargement des indicateurs du territoire…</p>
      ) : (
        <>
          <p>Les indicateurs du territoire n’ont pas pu être chargés.</p>
          <button className='fr-btn fr-btn--secondary fr-btn--sm' type='button' onClick={() => reloadDashboard()}>
            Réessayer
          </button>
        </>
      )}
    </div>
  )

  if (restored && !dashboard) {
    return (
      <main className='fr-container fr-py-6w'>
        <h1>Tableau de bord</h1>
        {error ? (
          <>
            <DashboardError error={error} />
            <a className='fr-btn fr-btn--secondary' href='/tableau-de-bord'>Réessayer</a>
          </>
        ) : <p role='status'>Chargement de votre tableau de bord…</p>}
      </main>
    )
  }

  return (
    <main className='min-h-screen bg-[#f7f7fb] pb-12'>
      <DashboardRefreshStatus isLoading={isTerritoryLoading} />

      <div className='fr-container pt-8 md:pt-10'>
        <div className='mb-6 flex flex-col gap-5 md:flex-row md:items-start md:justify-between'>
          <h1 className='fr-h2 fr-mb-0'>
            {greetingName ? `Bonjour ${greetingName},` : 'Bonjour,'}
          </h1>

          {!isDeclarant && zoneFilter}
        </div>


        <DashboardError error={error} />

        {isDeclarant ? (
          <>
            <DashboardBlock boxed className='mt-0' title='Mon activité'>
              {declarationActions}

              <PointsMapSection
                preferUsageName
                description={isPreleveurDeclarant ? PRELEVEUR_POINTS_MAP_DESCRIPTION : null}
                initialLayerVisibility={isPreleveurDeclarant
                  ? PRELEVEUR_MAP_LAYER_VISIBILITY
                  : undefined}
                isLoading={false}
                mapScope='activity'
                pointsLegendLabel={pointsLegendLabel}
                pointsSectionTitle={pointsSectionTitle}
                pointsURL={pointsURL}
                selectedZoneCodes={EMPTY_ARRAY}
                showCollecteurs={!isCollector}
                showPreleveurs={!isPreleveurDeclarant}
              />

              {isPreleveurDeclarant && (
                <DeclarantSeriesSection
                  user={user}
                />
              )}
            </DashboardBlock>

            {selectedZoneId && (
              <DashboardBlock
                boxed
                actions={zoneFilter}
                title='Chiffres clés de mon territoire'
              >
                <div hidden={Boolean(pendingZoneId)}>
                  {statistics}
                  <DeferredRender rootMargin='400px 0px'>
                    <DashboardWaterResources
                      selectedZoneCodes={selectedZoneCodes}
                      selectedZoneId={selectedZoneId}
                      showTitle={showWaterResourcesTitle}
                    />
                  </DeferredRender>
                </div>
              </DashboardBlock>
            )}
          </>
        ) : !multiZone && !selectedZoneId ? (
          dashboard && <p role='status'>Vous n’avez accès à aucune zone sur ce tableau de bord.</p>
        ) : (
          <DashboardBlock hidden={Boolean(pendingZoneId)} className='mt-0' title='Chiffres clés du territoire'>
            <KeyFiguresSection
              showUsageDistribution
              pointsURL={pointsURL}
              totalPoints={totalPoints}
              usageDistribution={usageDistribution}
            />

            <PointsMapSection
              showPreleveurs
              isLoading={isTerritoryLoading}
              mapScope='territory'
              monitoringStations={monitoringStations}
              pointsLegendLabel={pointsLegendLabel}
              pointsSectionTitle={pointsSectionTitle}
              pointsURL={pointsURL}
              selectedZoneCodes={selectedZoneCodes}
              selectedZoneId={selectedZoneId}
              showCollecteurs={!isCollector}
            />

            {statistics}

            <DashboardWaterResources
              selectedZoneCodes={selectedZoneCodes}
              selectedZoneId={selectedZoneId}
              showTitle={showWaterResourcesTitle}
              onStationsChange={handleMonitoringStationsChange}
            />
          </DashboardBlock>
        )}
      </div>
    </main>
  )
}

export default DashboardPage
