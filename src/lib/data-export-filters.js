const SANDRE_ZONE_GROUPS = [
  {
    type: 'SUP',
    label: 'Eaux superficielles'
  },
  {
    type: 'SOU',
    label: 'Eaux souterraines'
  }
]

function sortByLabel(options) {
  return [...options].sort((a, b) =>
    String(a.sortLabel || a.label || '').localeCompare(String(b.sortLabel || b.label || ''), 'fr', {
      sensitivity: 'base'
    })
  )
}

export function formatSandreZoneLabel(zone = {}) {
  const name = typeof zone.name === 'string' ? zone.name.trim() : ''
  const code = typeof zone.code === 'string' ? zone.code.trim() : ''

  if (name && code) {
    return `${name} — ${code}`
  }

  return name || code || zone.id || ''
}

export function buildSandreZoneOptions(zones = []) {
  return SANDRE_ZONE_GROUPS.map(group => ({
    label: group.label,
    options: sortByLabel(zones
      .filter(zone => zone.type === group.type)
      .map(zone => {
        const label = formatSandreZoneLabel(zone)

        return {
          value: zone.id,
          label,
          content: label,
          title: label,
          sortLabel: zone.name || zone.code || label
        }
      }))
  }))
}

export function getSandreZoneFilterLabels(filters = {}, optionLabels = new Map()) {
  const selectedIds = Array.isArray(filters.sandreZoneIds) ? filters.sandreZoneIds : []
  const snapshot = Array.isArray(filters.sandreZones) ? filters.sandreZones : []
  const snapshotLabels = new Map()

  for (const zone of snapshot) {
    const label = formatSandreZoneLabel(zone)

    if (zone?.id && label) {
      snapshotLabels.set(zone.id, label)
    }
  }

  if (selectedIds.length > 0) {
    return selectedIds.map(id => snapshotLabels.get(id) || optionLabels.get(id) || id)
  }

  // Certaines anciennes réponses API ne contiennent que le snapshot d’affichage.
  return snapshot
    .map(zone => formatSandreZoneLabel(zone))
    .filter(Boolean)
}

export function agencyCampaignPeriod(year) {
  return `du 1er novembre ${year - 1} au 31 octobre ${year}`
}

export function getAgencyCampaignSelection(agency, zoneIds, previousYear) {
  let years = agency.years
  if (zoneIds.length > 0 && agency.yearsByZone) {
    const scoped = new Set(zoneIds.flatMap(id => agency.yearsByZone[id] ?? []))
    years = years.filter(year => scoped.has(year))
  }

  const year = years.includes(previousYear) ? previousYear : years.find(value => value < agency.currentYear) ?? years[0] ?? null
  return {years, year}
}
