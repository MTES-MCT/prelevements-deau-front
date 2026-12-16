'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState
} from 'react'

import * as maplibre from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'

import {cooperativeGesturesMapOptions} from '@/components/map/cooperative-gestures.js'
import {createMap} from '@/components/map/create-map.js'
import {IGN_RASTER_MAX_ZOOM} from '@/components/map/ign-raster.js'
import planIGN from '@/components/map/styles/plan-ign.json'
import {getPointDisplayName} from '@/lib/quick-declaration-point-name.js'
import {focusDeclarationPoint} from './quick-declaration-map-focus.js'

const DEFAULT_MAP_ZOOM = 10
const FIT_BOUNDS_MAX_ZOOM = 18
const POINT_CLUSTER_MAX_ZOOM = 17
const POINT_FOCUS_ZOOM = Math.min(POINT_CLUSTER_MAX_ZOOM + 1, IGN_RASTER_MAX_ZOOM)
const POINT_CLUSTER_RADIUS = 48
const CLUSTER_FILTER = ['has', 'point_count']
const UNCLUSTERED_POINT_FILTER = ['!', CLUSTER_FILTER]
const FIT_BOUNDS_PADDING = {
  top: 40,
  right: 40,
  bottom: 40,
  left: 40
}

function getPointId(point) {
  return point.pointPrelevementId || point.id
}

function normalizePointId(pointId) {
  if (pointId === null || pointId === undefined) {
    return null
  }

  return String(pointId)
}

function getPointCoordinates(point) {
  const coordinates = point?.coordinates?.coordinates

  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return null
  }

  const [longitude, latitude] = coordinates.map(Number)

  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return null
  }

  return [longitude, latitude]
}

function getPointById(points, pointId) {
  const normalizedPointId = normalizePointId(pointId)

  if (!normalizedPointId) {
    return null
  }

  return points.find(point => normalizePointId(getPointId(point)) === normalizedPointId) ?? null
}

function buildBounds(points) {
  const [firstPoint, ...otherPoints] = points
  const firstCoordinates = getPointCoordinates(firstPoint)

  if (!firstCoordinates) {
    return null
  }

  const bounds = new maplibre.LngLatBounds(firstCoordinates, firstCoordinates)

  for (const point of otherPoints) {
    const coordinates = getPointCoordinates(point)

    if (coordinates) {
      bounds.extend(coordinates)
    }
  }

  return bounds
}

// Keep the overview behind the detailed IGN tiles. A jump to a distant point
// otherwise clears the raster until its new tiles arrive, especially in Firefox.
function addFocusOverview(map, points) {
  const camera = points.length > 1 && map.cameraForBounds(buildBounds(points), {
    padding: FIT_BOUNDS_PADDING,
    maxZoom: FIT_BOUNDS_MAX_ZOOM
  })
  const zoom = Math.max(0, Math.floor(camera?.zoom ?? DEFAULT_MAP_ZOOM))
  const id = 'quick-declaration-overview'
  map.addSource(id, {...planIGN.sources.ign, minzoom: zoom, maxzoom: zoom})
  map.addLayer({id, source: id, type: 'raster', paint: {'raster-fade-duration': 0}}, 'ign')
}

function moveToPoints(map, points, {duration = 0} = {}) {
  if (!map || points.length === 0) {
    return
  }

  if (points.length === 1) {
    const coordinates = getPointCoordinates(points[0])

    if (coordinates) {
      map.easeTo({
        center: coordinates,
        duration
      })
    }

    return
  }

  const bounds = buildBounds(points)

  if (bounds) {
    map.fitBounds(bounds, {
      padding: FIT_BOUNDS_PADDING,
      maxZoom: FIT_BOUNDS_MAX_ZOOM,
      duration
    })
  }
}

function fitAllPoints(map, points, {duration = 0} = {}) {
  if (!map || points.length === 0) {
    return
  }

  if (points.length === 1) {
    const coordinates = getPointCoordinates(points[0])

    if (coordinates) {
      map.easeTo({
        center: coordinates,
        zoom: DEFAULT_MAP_ZOOM,
        duration
      })
    }

    return
  }

  const bounds = buildBounds(points)

  if (bounds) {
    map.fitBounds(bounds, {
      padding: FIT_BOUNDS_PADDING,
      maxZoom: FIT_BOUNDS_MAX_ZOOM,
      duration
    })
  }
}

function getInitialMapPoints(points, activePointId, selectedPointIdSet, fitAllInitially) {
  const activePoint = getPointById(points, activePointId)

  if (activePoint) {
    return [activePoint]
  }
  if (fitAllInitially) return points

  const selectedPoints = points.filter(point => selectedPointIdSet.has(normalizePointId(getPointId(point))))

  if (selectedPoints.length > 0) {
    return selectedPoints
  }

  return points
}

function buildFeatures(points, {
  activePointId,
  hoveredPointId,
  pointDisplayNames,
  selectedPointIdSet,
  declaredPointIdSet
}) {
  const normalizedActivePointId = normalizePointId(activePointId)
  const normalizedHoveredPointId = normalizePointId(hoveredPointId)

  return {
    type: 'FeatureCollection',
    features: points
      .map(point => {
        const coordinates = getPointCoordinates(point)

        if (!coordinates) {
          return null
        }

        const id = normalizePointId(getPointId(point))

        if (!id) {
          return null
        }

        return {
          type: 'Feature',
          id,
          geometry: {
            type: 'Point',
            coordinates
          },
          properties: {
            id,
            name: pointDisplayNames[id] || getPointDisplayName(point),
            active: id === normalizedActivePointId,
            hovered: id === normalizedHoveredPointId,
            selected: selectedPointIdSet.has(id),
            declared: declaredPointIdSet.has(id)
          }
        }
      })
      .filter(Boolean)
  }
}

const QuickDeclarationMap = ({
  points = [],
  activePointId = null,
  hoveredPointId = null,
  pointDisplayNames = {},
  selectedPointIds = [],
  declaredPointIds = [],
  fitAllInitially = false,
  skipLongTransitions = false,
  focusRequestId = 0,
  onHoverPoint,
  onFocusPoint
}) => {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const hoverCallbackRef = useRef(onHoverPoint)
  const focusCallbackRef = useRef(onFocusPoint)
  const shouldTrackMapMovesRef = useRef(false)
  const isRecenteringRef = useRef(false)
  const [hasMapMoved, setHasMapMoved] = useState(false)
  const selectedPointIdSet = useMemo(
    () => new Set(selectedPointIds.map(pointId => normalizePointId(pointId)).filter(Boolean)),
    [selectedPointIds]
  )
  const declaredPointIdSet = useMemo(
    () => new Set(declaredPointIds.map(pointId => normalizePointId(pointId)).filter(Boolean)),
    [declaredPointIds]
  )
  const stateRef = useRef({
    activePointId,
    hoveredPointId,
    pointDisplayNames,
    selectedPointIdSet,
    declaredPointIdSet
  })

  const pointsWithCoordinates = useMemo(
    () => points.filter(point => getPointCoordinates(point)),
    [points]
  )

  useEffect(() => {
    hoverCallbackRef.current = onHoverPoint
  }, [onHoverPoint])

  useEffect(() => {
    focusCallbackRef.current = onFocusPoint
  }, [onFocusPoint])

  useEffect(() => {
    const previous = stateRef.current
    stateRef.current = {
      activePointId,
      hoveredPointId,
      pointDisplayNames,
      selectedPointIdSet,
      declaredPointIdSet
    }

    const source = mapRef.current?.getSource?.('quick-declaration-points')
    if (!source?.setData) return
    // Typing more digits in a filled field does not change any map feature.
    const changed = previous.activePointId !== activePointId || previous.hoveredPointId !== hoveredPointId
      || pointsWithCoordinates.some(point => {
        const id = normalizePointId(getPointId(point))
        return previous.pointDisplayNames[id] !== pointDisplayNames[id]
          || previous.selectedPointIdSet.has(id) !== selectedPointIdSet.has(id)
          || previous.declaredPointIdSet.has(id) !== declaredPointIdSet.has(id)
      })
    if (changed) source.setData(buildFeatures(pointsWithCoordinates, stateRef.current))
  }, [activePointId, declaredPointIdSet, hoveredPointId, pointDisplayNames, pointsWithCoordinates, selectedPointIdSet])

  useEffect(() => {
    if (!containerRef.current || pointsWithCoordinates.length === 0) {
      return undefined
    }

    const firstCoordinates = getPointCoordinates(pointsWithCoordinates[0])
    const map = createMap(maplibre, {
      container: containerRef.current,
      style: planIGN,
      center: firstCoordinates,
      attributionControl: {compact: true},
      zoom: DEFAULT_MAP_ZOOM,
      maxZoom: IGN_RASTER_MAX_ZOOM,
      ...cooperativeGesturesMapOptions
    })
    if (!map) {
      return
    }

    mapRef.current = map
    map.addControl(new maplibre.NavigationControl({showCompass: false}), 'bottom-right')

    map.on('load', () => {
      if (skipLongTransitions) addFocusOverview(map, pointsWithCoordinates)
      const data = buildFeatures(pointsWithCoordinates, stateRef.current)
      map.addSource('quick-declaration-points', {
        type: 'geojson',
        data,
        cluster: true,
        clusterMaxZoom: POINT_CLUSTER_MAX_ZOOM,
        clusterRadius: POINT_CLUSTER_RADIUS
      })

      map.addLayer({
        id: 'quick-declaration-clusters',
        type: 'circle',
        source: 'quick-declaration-points',
        filter: CLUSTER_FILTER,
        paint: {
          'circle-radius': [
            'step',
            ['get', 'point_count'],
            17,
            10,
            21,
            25,
            26
          ],
          'circle-color': [
            'step',
            ['get', 'point_count'],
            '#6a6af4',
            10,
            '#000091',
            25,
            '#1212ff'
          ],
          'circle-opacity': 0.9,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2
        }
      })

      map.addLayer({
        id: 'quick-declaration-cluster-counts',
        type: 'symbol',
        source: 'quick-declaration-points',
        filter: CLUSTER_FILTER,
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Source Sans Pro Bold'],
          'text-size': 12
        },
        paint: {
          'text-color': '#ffffff'
        }
      })

      map.addLayer({
        id: 'quick-declaration-pin-halos',
        type: 'circle',
        source: 'quick-declaration-points',
        filter: UNCLUSTERED_POINT_FILTER,
        paint: {
          'circle-radius': [
            'case',
            ['==', ['get', 'active'], true],
            20,
            ['==', ['get', 'selected'], true],
            17,
            ['==', ['get', 'hovered'], true],
            15,
            ['==', ['get', 'declared'], true],
            12,
            0
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'active'], true],
            '#000091',
            ['==', ['get', 'selected'], true],
            '#18753c',
            ['==', ['get', 'hovered'], true],
            '#6a6af4',
            ['==', ['get', 'declared'], true],
            '#666666',
            '#666666'
          ],
          'circle-opacity': [
            'case',
            [
              'any',
              ['==', ['get', 'active'], true],
              ['==', ['get', 'selected'], true],
              ['==', ['get', 'hovered'], true],
              ['==', ['get', 'declared'], true]
            ],
            0.18,
            0
          ],
          'circle-stroke-width': 0
        }
      })

      map.addLayer({
        id: 'quick-declaration-pins',
        type: 'circle',
        source: 'quick-declaration-points',
        filter: UNCLUSTERED_POINT_FILTER,
        paint: {
          'circle-radius': [
            'case',
            ['==', ['get', 'active'], true],
            13,
            ['==', ['get', 'selected'], true],
            11,
            ['==', ['get', 'hovered'], true],
            10,
            ['==', ['get', 'declared'], true],
            9,
            7
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'active'], true],
            '#000091',
            ['==', ['get', 'selected'], true],
            '#18753c',
            ['==', ['get', 'hovered'], true],
            '#6a6af4',
            ['==', ['get', 'declared'], true],
            '#666666',
            '#666666'
          ],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': [
            'case',
            ['==', ['get', 'active'], true],
            3,
            ['==', ['get', 'selected'], true],
            3,
            ['==', ['get', 'hovered'], true],
            2,
            1.5
          ]
        }
      })

      map.addLayer({
        id: 'quick-declaration-labels',
        type: 'symbol',
        source: 'quick-declaration-points',
        filter: UNCLUSTERED_POINT_FILTER,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Source Sans Pro Bold'],
          'text-anchor': 'top',
          'text-offset': [0, 1.15],
          'text-max-width': 14,
          'text-size': [
            'case',
            ['==', ['get', 'active'], true],
            14,
            ['==', ['get', 'hovered'], true],
            13,
            ['==', ['get', 'selected'], true],
            13,
            12
          ],
          'text-allow-overlap': true,
          'text-ignore-placement': true
        },
        paint: {
          'text-color': '#000091',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2.5,
          'text-halo-blur': 0.25
        }
      })

      map.on('idle', () => {
        // A canvas alone is not proof that the worker and point layers rendered.
        const rendered = map.queryRenderedFeatures({layers: ['quick-declaration-pins', 'quick-declaration-clusters']})
        const visible = new Map(rendered.map(({properties}) => properties.cluster
          ? [`cluster:${properties.cluster_id}`, Number(properties.point_count)]
          : [`point:${properties.id}`, 1]))
        const {dataset} = map.getContainer()
        dataset.mapVisibleCount = String([...visible.values()].reduce((sum, count) => sum + count, 0))
        dataset.mapReady = rendered.length > 0 ? 'true' : 'false'
      })

      moveToPoints(
        map,
        getInitialMapPoints(
          pointsWithCoordinates,
          stateRef.current.activePointId,
          stateRef.current.selectedPointIdSet,
          fitAllInitially
        )
      )

      const onMapMoveStart = () => {
        map.getContainer().dataset.mapReady = 'false'
        if (shouldTrackMapMovesRef.current && !isRecenteringRef.current) {
          setHasMapMoved(true)
        }
      }

      map.on('movestart', onMapMoveStart)
      map.once('idle', () => {
        shouldTrackMapMovesRef.current = true
      })

      const interactivePointLayerIds = [
        'quick-declaration-pins',
        'quick-declaration-labels'
      ]
      const interactiveClusterLayerIds = [
        'quick-declaration-clusters',
        'quick-declaration-cluster-counts'
      ]

      const onInteractivePointMouseEnter = event => {
        const feature = event.features?.[0]
        const id = feature?.properties?.id

        map.getCanvas().style.cursor = 'pointer'

        if (id) {
          hoverCallbackRef.current?.(id)
        }
      }

      const onInteractivePointMouseMove = event => {
        const feature = event.features?.[0]
        const id = feature?.properties?.id

        if (id) {
          hoverCallbackRef.current?.(id)
        }
      }

      const onInteractivePointMouseLeave = () => {
        map.getCanvas().style.cursor = ''
        hoverCallbackRef.current?.(null)
      }

      const onInteractivePointClick = event => {
        const feature = event.features?.[0]
        const id = feature?.properties?.id

        if (id) {
          focusCallbackRef.current?.(id)
        }
      }

      const onInteractiveClusterMouseEnter = () => {
        map.getCanvas().style.cursor = 'pointer'
        hoverCallbackRef.current?.(null)
      }

      const onInteractiveClusterMouseLeave = () => {
        map.getCanvas().style.cursor = ''
      }

      const onInteractiveClusterClick = async event => {
        const feature = event.features?.[0]
        const clusterId = feature?.properties?.cluster_id
        const coordinates = feature?.geometry?.coordinates
        const source = map.getSource('quick-declaration-points')

        if (clusterId === undefined || clusterId === null || !Array.isArray(coordinates) || !source?.getClusterExpansionZoom) {
          return
        }

        try {
          const zoom = await source.getClusterExpansionZoom(clusterId)

          map.easeTo({
            center: coordinates,
            zoom,
            duration: 350
          })
        } catch {
          // The source may have been removed while awaiting the cluster zoom.
        }
      }

      for (const layerId of interactivePointLayerIds) {
        map.on('mouseenter', layerId, onInteractivePointMouseEnter)
        map.on('mousemove', layerId, onInteractivePointMouseMove)
        map.on('mouseleave', layerId, onInteractivePointMouseLeave)
        map.on('click', layerId, onInteractivePointClick)
      }

      for (const layerId of interactiveClusterLayerIds) {
        map.on('mouseenter', layerId, onInteractiveClusterMouseEnter)
        map.on('mouseleave', layerId, onInteractiveClusterMouseLeave)
        map.on('click', layerId, onInteractiveClusterClick)
      }
    })

    return () => {
      shouldTrackMapMovesRef.current = false
      isRecenteringRef.current = false
      map.remove()
      mapRef.current = null
    }
  }, [fitAllInitially, skipLongTransitions, pointsWithCoordinates])

  useEffect(() => {
    const map = mapRef.current
    const activePoint = getPointById(pointsWithCoordinates, activePointId)
    const coordinates = getPointCoordinates(activePoint)

    if (!map || !coordinates) {
      return
    }

    const target = {center: coordinates, zoom: Math.max(map.getZoom(), POINT_FOCUS_ZOOM)}
    focusDeclarationPoint(map, target, {
      skipLongTransitions,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches
    })
  }, [activePointId, focusRequestId, skipLongTransitions, pointsWithCoordinates])

  const fitVisiblePoints = useCallback(() => {
    const map = mapRef.current

    if (!map) {
      return
    }

    isRecenteringRef.current = true
    setHasMapMoved(false)
    fitAllPoints(map, pointsWithCoordinates, {duration: 350})
    map.once('moveend', () => {
      isRecenteringRef.current = false
      setHasMapMoved(false)
    })
  }, [pointsWithCoordinates])

  if (pointsWithCoordinates.length === 0) {
    return (
      <div className='fr-p-2w text-center bg-[var(--background-default-grey)]'>
        <p className='fr-hint-text fr-mb-0'>
          Aucun point géolocalisé.
        </p>
      </div>
    )
  }

  return (
    <div className='relative h-full min-h-[220px] w-full overflow-hidden bg-[var(--background-default-grey)]'>
      {hasMapMoved && (
        <button
          type='button'
          className='fr-btn fr-btn--secondary fr-btn--sm fr-btn--icon-left fr-icon-focus-3-line absolute right-2 top-2 z-10 bg-[var(--background-default-grey)] shadow-xs'
          aria-label='Recentrer la carte sur tous les points'
          onClick={fitVisiblePoints}
        >
          Recentrer la carte
        </button>
      )}
      <div ref={containerRef} data-map-points={pointsWithCoordinates.length} className='h-full min-h-[220px] w-full' />
    </div>
  )
}

export default QuickDeclarationMap
