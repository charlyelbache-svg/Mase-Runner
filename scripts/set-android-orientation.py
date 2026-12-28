from pathlib import Path
import sys
import xml.etree.ElementTree as ET

manifest = Path('android/app/src/main/AndroidManifest.xml')
if not manifest.exists():
    raise SystemExit(f'No se encontró el manifiesto Android: {manifest}')

ANDROID_NS = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', ANDROID_NS)
tree = ET.parse(manifest)
root = tree.getroot()
main_activity = None

for activity in root.iter('activity'):
    name = activity.get(f'{{{ANDROID_NS}}}name', '')
    if name.endswith('MainActivity'):
        main_activity = activity
        break

if main_activity is None:
    raise SystemExit('No se encontró MainActivity en AndroidManifest.xml')

main_activity.set(f'{{{ANDROID_NS}}}screenOrientation', 'landscape')
tree.write(manifest, encoding='utf-8', xml_declaration=True)
print('Orientación fijada en horizontal (landscape).')
