/** Un dashboard dans un fichier, pour le garder de côté ou le porter dans un autre compte. */

import { lireDashboard } from '@blocky-db/graphiques';
import type { Dashboard } from '@blocky-db/graphiques';
import { enregistrerFichier } from '../api.ts';
import { useBases } from '../etat/bases.ts';
import { useCompte } from '../etat/compte.ts';
import { creerUnDashboard, useDashboards } from '../etat/dashboards.ts';
import { textes } from '../etat/preferences.ts';
import { aller } from '../etat/route.ts';
import { enFichier } from './Tuile.tsx';

const FORMAT = 'blocky-db/dashboard';
const TAILLE_MAX = 2_000_000;

/** Les requêtes et la mise en page, sans aucune donnée. */
export function enregistrerLeFichier(): void {
  const { ouvert } = useDashboards.getState();
  if (!ouvert) return;
  enregistrerFichier(`${JSON.stringify({ format: FORMAT, version: 1, dashboard: ouvert }, null, 2)}\n`, `${enFichier(ouvert.nom)}.json`, 'application/json');
}

/** Bases citées par un dashboard, dans l'ordre où elles apparaissent. */
export const sourcesDe = (d: Dashboard): { source: string; dialecte: 'sqlite' | 'postgres' }[] => [
  ...new Map([...d.tuiles, ...d.variables.flatMap((v) => (v.choix ? [v.choix] : []))].flatMap((x) => (x.source && x.dialecte ? [[x.source, { source: x.source, dialecte: x.dialecte }] as const] : []))).values(),
];

/** Le même dashboard, sur d'autres bases. */
export const relier = (d: Dashboard, vers: Readonly<Record<string, string>>): Dashboard => ({
  ...d,
  tuiles: d.tuiles.map((t) => (t.source && vers[t.source] ? { ...t, source: vers[t.source]! } : t)),
  variables: d.variables.map((v) => (v.choix && vers[v.choix.source] ? { ...v, choix: { ...v.choix, source: vers[v.choix.source]! } } : v)),
});

export function connue(source: string): boolean {
  const { bases, connexions } = useBases.getState();
  const [genre, id] = source.split(':');
  return genre === 'exemple' || (genre === 'base' ? bases : connexions).some((b) => b.id === id);
}

/** Range chez soi un dashboard venu d'ailleurs. Ses bases ne sont pas les nôtres : on demande lesquelles prendre. */
export async function accueillir(d: Dashboard): Promise<void> {
  if (sourcesDe(d).some((s) => !connue(s.source))) return void useDashboards.setState({ aRelier: d });
  aller({ page: 'dashboards', id: await creerUnDashboard(d.nom, d) });
}

const choisirUnFichier = () => new Promise<File | null>((r) => {
  const champ = document.createElement('input');
  champ.type = 'file';
  champ.accept = '.json,application/json';
  champ.onchange = () => r(champ.files?.[0] ?? null);
  champ.oncancel = () => r(null);
  champ.click();
});

export async function lireLeFichier(f: File): Promise<Dashboard | null> {
  if (f.size > TAILLE_MAX) return null;
  try {
    const lu = JSON.parse(await f.text()) as { dashboard?: unknown };
    return lireDashboard({ id: 'importe', ...(lu.dashboard ?? lu) });
  } catch {
    return null;
  }
}

export async function importerUnFichier(): Promise<void> {
  const f = await choisirUnFichier();
  if (!f) return;
  const d = await lireLeFichier(f);
  if (!d) return useCompte.getState().annoncer(textes().dashboards.fichierIllisible);
  await accueillir(d);
}
