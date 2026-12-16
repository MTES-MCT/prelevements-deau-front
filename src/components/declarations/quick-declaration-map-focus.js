// Keep the zoom and short pans. Flying across distant points at maximum zoom
// requests intermediate tiles and can leave the raster blank between frames.
export function focusDeclarationPoint(map, target, {skipLongTransitions, reducedMotion}) {
  if (reducedMotion || (skipLongTransitions && (map.isMoving() || !map.getBounds().contains(target.center)))) {
    map.jumpTo(target)
  } else {
    map.easeTo({...target, duration: 350})
  }
}
