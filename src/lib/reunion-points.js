const collator = new Intl.Collator('fr', {sensitivity: 'base', numeric: true})

export function isDetailedReunion(declaration) {
  return ['reunion_multi_param', 'reunion-multi-param'].includes(declaration?.type ?? declaration?.declarationType?.code)
}

function byName(a, b) {
  const clean = value => value.replace(/^\s*\d+\s*[-–—|]\s*/, '')
  return collator.compare(clean(a), clean(b)) || collator.compare(a, b)
}

// Sort only the slots belonging to imported points. Other territories keep
// their priority by history and all rows keep their original exploitation ID.
export function orderReunionEntries(points, displayName) {
  const imported = points.filter(point => point.reunionPoint)
  if (imported.length < 2) return points
  imported.sort((a, b) => byName(displayName(a), displayName(b)))
  let index = 0
  return points.map(point => point.reunionPoint ? imported[index++] : point)
}

const pointName = chunk => chunk.pointPrelevement?.name || chunk.pointPrelevementName || ''
const pointKey = chunk => chunk.pointPrelevementId || chunk.pointPrelevement?.id || chunk.metadata?.fileId || chunk.id
const fileName = chunk => chunk.metadata?.sourceFile || chunk.metadata?.fileId || ''

export function orderReunionSeries(chunks, declaration) {
  if (!isDetailedReunion(declaration)) return chunks
  return [...chunks].sort((a, b) => byName(pointName(a), pointName(b))
    || collator.compare(pointKey(a), pointKey(b))
    || collator.compare(fileName(a), fileName(b))
    || collator.compare(a.metadata?.sheet, b.metadata?.sheet)
    || Number(a.metadata?.column) - Number(b.metadata?.column)
    || collator.compare(a.id, b.id))
}

// La liste et la fiche doivent décrire la même période, sans les versions remplacées.
export function currentReunionSource(source, declaration) {
  if (!isDetailedReunion(declaration) || !source?.chunks?.length) return source
  return {...source, chunks: currentReunionSeries(source.chunks, declaration)}
}

export function currentReunionSeries(chunks, declaration) {
  if (!isDetailedReunion(declaration)) return chunks
  return groupReunionSeries(chunks, declaration).flatMap(group => group.series)
}

export function groupReunionSeries(chunks, declaration) {
  const groups = new Map()
  const ordered = orderReunionSeries(chunks, declaration)
  const selections = new Set(ordered
    .filter(chunk => chunk.seriesKey?.endsWith(':dn-selection') && chunk.instructionStatus !== 'REJECTED')
    .map(chunk => JSON.stringify([pointKey(chunk), chunk.seriesKey.slice(0, -':dn-selection'.length)])))
  for (const chunk of ordered) {
    const key = pointKey(chunk)
    if (!groups.has(key)) groups.set(key, {key, series: [], versions: []})
    const replaced = chunk.instructionStatus === 'REJECTED' && selections.has(JSON.stringify([key, chunk.seriesKey]))
    groups.get(key)[replaced ? 'versions' : 'series'].push(chunk)
  }
  return [...groups.values()]
}
