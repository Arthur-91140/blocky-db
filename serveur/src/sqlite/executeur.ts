/** Processus séparé qui ouvre les bases SQLite. Lancé par Ateliers, sans réseau ni accès au reste du disque. */

import { ErreurMoteur } from '../commun/resultat.ts';
import { repondre } from './actions.ts';
import type { Demande, Retour } from './protocole.ts';

process.on('message', async ({ numero, commande }: Demande) => {
  let retour: Retour;
  try {
    retour = { numero, reponse: await repondre(commande) };
  } catch (e) {
    const { code, message, detail } = e instanceof ErreurMoteur ? e : new ErreurMoteur('interne', String(e));
    retour = { numero, erreur: { code, message, detail } };
  }
  process.send!(retour);
});

process.on('disconnect', () => process.exit());
