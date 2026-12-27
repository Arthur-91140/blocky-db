/**
 * Notre lecteur ne connaît pas tout le SQL. Quand il bute sur une requête, on
 * demande au moteur si elle est correcte. Si oui, seule la partie inconnue
 * devient du SQL libre, et les autres vues suivent.
 */

import { demander } from '../api.ts';
import { useDocuments } from './documents.ts';
import { adresse, useSources } from './sources.ts';

const PAUSE = 600;

export function surveillerLaSaisie(): () => void {
  let attente: ReturnType<typeof setTimeout> | undefined;
  let dernier = '';
  const arreter = useDocuments.subscribe(({ lu, onglets, actif }) => {
    clearTimeout(attente);
    // Une requête inachevée n'a rien à demander : la suite arrive
    if (!lu.erreur || !['attendu', 'inattendu', 'expression'].includes(lu.erreur.code)) return;
    const sql = onglets.find((o) => o.id === actif)?.sql ?? '';
    if (sql === dernier) return;
    attente = setTimeout(() => {
      dernier = sql;
      demander('POST', adresse(useSources.getState().cle, 'valider'), { sql }).then(
        () => useDocuments.getState().accepter(sql),
        () => undefined,
      );
    }, PAUSE);
  });
  return () => {
    clearTimeout(attente);
    arreter();
  };
}
