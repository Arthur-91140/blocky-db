import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** Sert les curseurs et icônes de Blockly depuis le site, au lieu des serveurs de Google. */
function mediasBlockly(): Plugin {
  const dossier = path.join(path.dirname(createRequire(import.meta.url).resolve('blockly')), 'media');
  const utiles = readdirSync(dossier).filter((n) => /\.(svg|cur|gif|png)$/.test(n));
  const TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.cur': 'image/x-icon', '.gif': 'image/gif', '.png': 'image/png' };
  return {
    name: 'medias-blockly',
    configureServer(serveur) {
      serveur.middlewares.use('/blockly/', (demande, reponse, suite) => {
        const nom = path.basename((demande.url ?? '').split('?')[0]!);
        if (!utiles.includes(nom)) return suite();
        reponse.setHeader('content-type', TYPES[path.extname(nom)]!);
        reponse.end(readFileSync(path.join(dossier, nom)));
      });
    },
    generateBundle() {
      for (const nom of utiles) this.emitFile({ type: 'asset', fileName: `blockly/${nom}`, source: readFileSync(path.join(dossier, nom)) });
    },
  };
}

/** Prépare une version compressée de chaque fichier : le serveur n'a plus qu'à l'envoyer. */
function comprimer(): Plugin {
  let dossier = '';
  return {
    name: 'comprimer',
    apply: 'build',
    configResolved(c) {
      dossier = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      for (const f of readdirSync(dossier, { recursive: true, withFileTypes: true })) {
        if (!f.isFile() || !/\.(js|css|svg|html)$/.test(f.name)) continue;
        const chemin = path.join(f.parentPath, f.name);
        const contenu = readFileSync(chemin);
        if (contenu.length < 1024) continue;
        writeFileSync(`${chemin}.br`, brotliCompressSync(contenu, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: contenu.length } }));
        writeFileSync(`${chemin}.gz`, gzipSync(contenu, { level: 9 }));
      }
    },
  };
}

/** Bibliothèques à part : quand notre code change, le navigateur garde les leurs. */
const GROUPES = [
  { name: 'blockly', test: /node_modules\/blockly\// },
  { name: 'editeur', test: /node_modules\/(@codemirror|@lezer|@marijn|crelt|style-mod|w3c-keyname)\// },
  { name: 'panneaux', test: /node_modules\/(dockview|@xyflow|d3-)/ },
  { name: 'graphiques', test: /node_modules\/(echarts|zrender)\// },
  { name: 'cartes', test: /node_modules\/maplibre-gl\// },
  { name: 'react', test: /node_modules\/(react|react-dom|scheduler|zustand)\// },
];

export default defineConfig({
  plugins: [react(), mediasBlockly(), comprimer()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3010' },
  },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1200,
    rolldownOptions: { output: { codeSplitting: { groups: GROUPES } } },
  },
});
