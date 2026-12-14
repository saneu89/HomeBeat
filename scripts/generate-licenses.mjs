// Erzeugt src/config/licenses.json (Einstellungen → Über HomeBeat → Open-Source-Lizenzen) aus den
// direkten Abhängigkeiten in package.json. Läuft bei jedem `npm install` (postinstall) und von Hand: `npm run licenses`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const list = Object.keys(pkg.dependencies ?? {})
  .sort()
  .map((name) => {
    const file = `node_modules/${name}/package.json`;
    if (!existsSync(file)) return { name, version: '', license: 'unbekannt' };
    const dep = JSON.parse(readFileSync(file, 'utf8'));
    const license = typeof dep.license === 'string' ? dep.license : (dep.license?.type ?? 'unbekannt');
    return { name, version: dep.version ?? '', license: license.replace(/^SEE LICENSE IN .*/i, 'eigene Lizenz (privat, nicht-kommerziell)') };
  });
writeFileSync('src/config/licenses.json', `${JSON.stringify(list, null, 2)}\n`);
console.log(`Lizenzen: ${list.length} Bibliotheken → src/config/licenses.json`);
