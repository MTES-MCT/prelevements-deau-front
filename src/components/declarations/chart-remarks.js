import {useEffect, useId, useState} from 'react'
import {createPortal} from 'react-dom'
import {ClickAwayListener, Popper} from '@mui/material'
import {useDrawingArea, useXScale, useYScale} from '@mui/x-charts/hooks'
import {formatFileDate} from '@/lib/file-chart-data.js'
import {formatNativeDate} from '@/lib/native-declaration.js'

function RemarkButton({group, native, onOpenChange}) {
  const tooltipId = useId()
  const [anchor, setAnchor] = useState(null)
  const open = event => setAnchor(event.currentTarget)
  const close = () => setAnchor(null)
  useEffect(() => {
    if (!anchor) return
    onOpenChange(true)
    return () => onOpenChange(false)
  }, [anchor, onOpenChange])
  const date = native ? formatNativeDate : formatFileDate
  const label = group.items.length > 1 ? 'Remarques du fichier' : 'Remarque du fichier'
  return (
    <ClickAwayListener onClickAway={close}>
      <div className='absolute top-0 -translate-x-1/2' style={{left: group.x}}
        onPointerLeave={event => { if (event.pointerType === 'mouse') close() }}>
        <button type='button' className='fr-icon-chat-3-line fr-icon--sm flex size-8 items-center justify-center text-[#000091]'
          aria-label={label + ' · ' + date(group.items[0].row.periodStart)} aria-describedby={anchor ? tooltipId : undefined}
          onMouseEnter={open} onFocus={open} onClick={open} onBlur={close}
          onKeyDown={event => { if (event.key === 'Escape') close() }} />
        {anchor && (
          <Popper id={tooltipId} open anchorEl={anchor} placement='top' sx={{zIndex: 1500}}>
            <div className='max-h-[45vh] w-max max-w-[min(22rem,90vw)] overflow-auto rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-md'>
              <strong>{label}</strong>
              {group.items.map(({row}, index) => (
                <div key={index} className='mt-1 whitespace-pre-line break-words'>
                  <div className='text-xs text-gray-600'>
                    {date(row.periodStart)}
                    {row.remarkCount > 1 && <> – {date(row.remarkEnd)} · {row.remarkCount} relevés</>}
                  </div>
                  {row.remark}
                </div>
              ))}
            </div>
          </Popper>
        )}
      </div>
    </ClickAwayListener>
  )
}

// Une remarque de ligne concerne le fichier, parfois plusieurs paramètres.
// Un seul bouton si des horaires proches se superposent à cette échelle.
export default function ChartRemarks({host, points, native, band = false, onOpenChange}) {
  const x = useXScale()
  const y = useYScale()
  const {left, width, top} = useDrawingArea()
  if (!host || !width) return null
  const groups = []
  for (const [i, point] of points.entries()) {
    if (!point.row?.remark?.trim() || point.value == null) continue
    const px = band ? x(i) + x.bandwidth() / 2 : x(point.date)
    const previous = groups.at(-1)
    const item = {row: point.row, x: Math.min(left + width, Math.max(left, px)), y: y(point.value)}
    if (previous && item.x - previous.x < 32) previous.items.push(item)
    else groups.push({x: item.x, items: [item]})
  }
  return groups.map(group => (
    <g key={group.x} pointerEvents='none'>
      {group.items.map(({x, y}, index) => (
        <g key={index}>
          <line x1={group.x} x2={x} y1={top - 6} y2={y} stroke='#000091' strokeDasharray='3 3' />
          <circle cx={x} cy={y} r={4} fill='white' stroke='#000091' strokeWidth={2} />
        </g>
      ))}
      {createPortal(<RemarkButton group={group} native={native} onOpenChange={onOpenChange} />, host)}
    </g>
  ))
}
