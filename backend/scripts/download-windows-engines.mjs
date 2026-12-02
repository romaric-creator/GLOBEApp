/**
 * download-windows-engines.mjs
 * Télécharge les engines Prisma pour Windows avant de packager l'application Electron.
 * À exécuter depuis le dossier backend : node scripts/download-windows-engines.mjs
 */

import pkg from '@prisma/fetch-engine';
const { download } = pkg;
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(__dirname, '..');

// Lire la version depuis le package @prisma/engines
const enginesPackage = JSON.parse(
  readFileSync(resolve(backendDir, 'node_modules/@prisma/engines/package.json'), 'utf-8')
);
const version = enginesPackage.version;

console.log(`📦 Prisma engines version: ${version}`);
const outputDir = resolve(backendDir, 'node_modules/@prisma/engines');

import { existsSync } from 'fs';

const schemaExists = existsSync(resolve(outputDir, 'schema-engine-windows.exe'));
const queryExists =
  existsSync(resolve(outputDir, 'query_engine-windows.dll.node')) ||
  existsSync(resolve(outputDir, 'query-engine-windows.exe'));

if (schemaExists && queryExists) {
  console.log('✅ Engines Windows déjà présents dans :', outputDir);
} else {
  console.log('⬇️  Téléchargement des engines Windows...');
  await download({
    binaries: {
      'schema-engine': outputDir,
      'query-engine': outputDir,
    },
    binaryTargets: ['windows'],
    version,
  });
  console.log('✅ Engines Windows téléchargés avec succès dans :', outputDir);
}
