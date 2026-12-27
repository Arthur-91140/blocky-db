/** Garde les requêtes dans le compte, pour les retrouver sur un autre ordinateur. */

import { ErreurApi, demander } from '../api.ts';
import { useCompte } from './compte.ts';
import { toutOublier, useDocuments } from './documents.ts';
import type { Onglet } from './documents.ts';
import { textes } from './preferences.ts';

const PAUSE = 1200;

interface Version {
  onglets: Onglet[] | null;
  vu: number;
}

/**
 * Réunit deux versions d'une liste de requêtes modifiées chacune de leur côté.
 * La plus récente de chaque requête l'emporte, et aucune ne disparaît. Fermer une
 * requête est une modification comme une autre.
 */
export function reunir(ici: readonly Onglet[], la: readonly Onglet[]): Onglet[] {
  const ailleurs = new Map(la.map((o) => [o.id, o]));
  const reunis = ici.flatMap((o) => {
    const autre = ailleurs.get(o.id);
    ailleurs.delete(o.id);
    if (autre) return autre.quand > o.quand ? autre : o;
    // Une requête d'exemple jamais touchée n'a pas à s'ajouter aux siennes
    return o.quand > 0 ? o : [];
  });
  return [...reunis, ...ailleurs.values()];
}

const toutes = (d: { onglets: Onglet[]; fermes: Onglet[] }): Onglet[] => [...d.onglets, ...d.fermes];

/** Une seule synchronisation à la fois : la suivante attend la fin de la précédente. */
let file: Promise<unknown> = Promise.resolve();

async function envoyer(cle: string): Promise<void> {
  const d = useDocuments.getState();
  if (d.cle !== cle || d.lecture || !d.change || !useCompte.getState().compte) return;
  const { onglets, fermes } = d;
  const partir = (requetes: Onglet[]) => demander<{ vu: number }>('PUT', `/api/classeurs/${cle}`, { onglets: requetes, vu: d.vu });
  try {
    const { vu } = await partir([...onglets, ...fermes]).catch((e) => {
      // S'il n'y a pas la place pour tout, les requêtes ouvertes passent d'abord
      if (e instanceof ErreurApi && e.code === 'trop_volumineux' && fermes.length) return partir(onglets);
      throw e;
    });
    if (useDocuments.getState().cle === cle) useDocuments.getState().accuser({ onglets, fermes }, vu);
  } catch (e) {
    if (!(e instanceof ErreurApi)) throw e;
    if (e.code === 'classeur_change') {
      const la = e.detail as unknown as Version;
      if (useDocuments.getState().cle !== cle) return;
      useDocuments.getState().recevoir(reunir(toutes(useDocuments.getState()), la.onglets ?? []), la.vu, true);
      return envoyer(cle);
    }
    // Le reste se rattrape au prochain changement : le navigateur garde sa copie
    if (e.code === 'trop_volumineux') useCompte.getState().annoncer(textes().onglets.tropLongs);
  }
}

/** Compare avec le compte à l'ouverture d'une base. */
async function comparer(cle: string): Promise<void> {
  if (!useCompte.getState().compte || useDocuments.getState().lecture) return;
  const la = await demander<Version>('GET', `/api/classeurs/${cle}`).catch(() => null);
  const d = useDocuments.getState();
  if (!la || d.cle !== cle) return;
  const touches = d.change && toutes(d).some((o) => o.quand > 0);
  if (la.onglets && la.vu !== d.vu) d.recevoir(touches ? reunir(toutes(d), la.onglets) : la.onglets, la.vu, touches);
  await envoyer(cle);
}

const ensuite = (faire: () => Promise<void>) => (file = file.then(faire, faire));

export function synchroniserLesRequetes(): () => void {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const partir = () => {
    clearTimeout(minuterie);
    const { cle, change } = useDocuments.getState();
    if (cle && change) void ensuite(() => envoyer(cle));
  };
  const arreter = [
    useDocuments.subscribe((d, avant) => {
      if (!d.cle) return;
      if (d.cle !== avant.cle) {
        clearTimeout(minuterie);
        void ensuite(() => comparer(d.cle));
      } else if (d.change && (d.onglets !== avant.onglets || d.fermes !== avant.fermes)) {
        clearTimeout(minuterie);
        minuterie = setTimeout(partir, PAUSE);
      }
    }),
    useCompte.subscribe((c, avant) => {
      const { cle } = useDocuments.getState();
      if (c.compte && !avant.compte && cle) void ensuite(() => comparer(cle));
      // Sur un ordinateur partagé, rien ne reste après la déconnexion
      if (!c.compte && avant.compte) {
        toutOublier();
        location.assign('/');
      }
    }),
  ];
  // En quittant la page, on n'attend pas la fin de la pause
  const quitter = () => document.visibilityState === 'hidden' && partir();
  document.addEventListener('visibilitychange', quitter);
  return () => {
    clearTimeout(minuterie);
    document.removeEventListener('visibilitychange', quitter);
    for (const a of arreter) a();
  };
}

/** Attend que tout soit arrivé dans le compte, avant de se déconnecter. */
export async function finirDEnvoyer(): Promise<void> {
  const { cle } = useDocuments.getState();
  await ensuite(() => envoyer(cle));
}
