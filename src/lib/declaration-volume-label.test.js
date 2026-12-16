import test from 'ava'
import {getDeclarationVolumeLabel} from './declaration-volume-label.js'

test('les volumes natifs sont arrondis au dixième dans les listes et sur la déclaration', t => {
  const metadata = {nativeTemporal: true, totalWaterVolumeWithdrawn: 123.456, totalWaterVolumeDischarged: 54.34}
  t.is(getDeclarationVolumeLabel({metadata}), '123,5 m³ prélevés · 54,3 m³ rejetés')
  t.is(getDeclarationVolumeLabel({metadata}, ' • '), '123,5 m³ prélevés • 54,3 m³ rejetés')
  t.is(getDeclarationVolumeLabel({metadata: {...metadata, nativeTemporal: false}}), '123 m³ prélevés · 54 m³ rejetés')
  t.is(getDeclarationVolumeLabel(null), '')
  t.is(getDeclarationVolumeLabel({metadata: {nativeTemporal: true}}), '')
})
