// Rassemble le serveur et ses deux processus isolés dans dist/, sans dépendance à installer.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
writeFileSync('dist/package.json', '{ "type": "module" }\n');
await build({
  entryPoints: { principal: 'src/principal.ts', executeur: 'src/sqlite/executeur.ts', relais: 'src/postgres/relais.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  minifySyntax: true,
  sourcemap: 'linked',
  sourcesContent: false,
  legalComments: 'none',
  // Version native facultative de pg, que nous n'utilisons pas
  external: ['pg-native'],
  // Plusieurs bibliothèques sont encore écrites avec require()
  banner: { js: "import { createRequire as creerRequire } from 'node:module';\nconst require = creerRequire(import.meta.url);" },
  logLevel: 'warning',
});
