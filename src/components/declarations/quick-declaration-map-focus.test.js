import test from 'ava'
import {focusDeclarationPoint} from './quick-declaration-map-focus.js'

const target = {center: [55.45, -21.2], zoom: 18}

function focus({visible = true, moving = false, reducedMotion = false, skipLongTransitions = true} = {}) {
  const calls = []
  const map = {
    isMoving: () => moving,
    getBounds: () => ({contains: center => center === target.center && visible}),
    jumpTo: camera => calls.push(['jump', camera]),
    easeTo: camera => calls.push(['ease', camera])
  }
  focusDeclarationPoint(map, target, {skipLongTransitions, reducedMotion})
  return calls
}

test('la carte anime le zoom sur un point visible de la saisie rapide', t => {
  t.deepEqual(focus(), [['ease', {...target, duration: 350}]])
})

test('la carte rejoint directement un point éloigné ou sélectionné pendant un déplacement', t => {
  t.deepEqual(focus({visible: false}), [['jump', target]])
  t.deepEqual(focus({moving: true}), [['jump', target]])
})

test('la préférence de réduction des animations est respectée même sur un point visible', t => {
  t.deepEqual(focus({reducedMotion: true}), [['jump', target]])
})

test('les campagnes gardent également leur animation sur les longs trajets', t => {
  t.deepEqual(focus({visible: false, skipLongTransitions: false}), [['ease', {...target, duration: 350}]])
})
