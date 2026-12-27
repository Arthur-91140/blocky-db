/**
 * Processus séparé qui parle aux serveurs PostgreSQL. Lancé par LienPostgres.
 *
 * N'importe qui peut indiquer son propre serveur, qui répondrait n'importe quoi :
 * si une réponse fait tomber ce processus, le reste du site n'en souffre pas.
 */

import { ErreurMoteur } from '../commun/resultat.ts';
import { repondrePg } from './actions.ts';
import { enCause } from './clients.ts';
import type { DemandePg, RetourPg } from './protocole.ts';

const localPermis = process.env.POSTGRES_LOCAL === 'oui';

process.on('message', async ({ numero, commande }: DemandePg) => {
  let retour: RetourPg;
  try {
    retour = { numero, reponse: await repondrePg(commande, localPermis) };
  } catch (e) {
    const { code, message, detail } = e instanceof ErreurMoteur ? e : new ErreurMoteur('interne', String(e));
    retour = { numero, erreur: { code, message, detail } };
  }
  process.send!(retour);
});

// Une réponse incohérente peut faire trébucher le client : on coupe cette liaison, pas les autres
process.on('uncaughtException', (e) => {
  const prise = enCause.getStore();
  if (!prise) throw e;
  prise.destroy(e);
});

process.on('disconnect', () => process.exit());
