// Legt src/config/secrets.ts aus der Vorlage an, falls die Datei fehlt (läuft bei `npm install`).
// Im Cloud-Build fehlt sie immer (.gitignore); dort kommen die Werte aus gleichnamigen EAS-Umgebungsvariablen.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'src', 'config', 'secrets.ts');
const example = join(root, 'src', 'config', 'secrets.example.ts');

if (!existsSync(target)) {
  const filled = readFileSync(example, 'utf8').replace(/^(\s*)([A-Z][A-Z0-9_]+): ''/gm, (line, space, name) =>
    process.env[name] ? `${space}${name}: ${JSON.stringify(process.env[name].trim())}` : line,
  );
  writeFileSync(target, filled);
  console.log('src/config/secrets.ts aus Vorlage angelegt – Schlüssel bei Bedarf dort eintragen.');
}
