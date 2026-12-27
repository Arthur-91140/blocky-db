/** Traite l'adresse d'arrivée : liens reçus par e-mail et retours de GitHub ou Google. */

import { demander } from '../api.ts';
import { useCompte } from '../etat/compte.ts';
import type { Compte } from '../etat/compte.ts';
import { enErreurApi } from '../etat/execution.ts';
import { textes } from '../etat/preferences.ts';
import { messageDeRefus } from './Fenetres.tsx';

export async function traiterLArrivee(): Promise<void> {
  const page = /^\/compte\/([\w-]+)$/.exec(location.pathname)?.[1];
  if (!page) return;
  const jeton = location.hash.slice(1);
  const echec = new URLSearchParams(location.search).get('echec');
  // Le jeton ne doit pas rester dans la barre d'adresse ni dans l'historique
  history.replaceState(null, '', '/');
  const { ouvrir, entrer, annoncer } = useCompte.getState();
  const t = textes();

  if (page === 'mot-de-passe' && jeton) return ouvrir({ genre: 'mot_de_passe', jeton });
  if (page === 'connexion') {
    ouvrir({ genre: 'connexion' });
    if (echec) annoncer(t.refus.echec_fournisseur!);
    return;
  }
  if ((page === 'verifier' || page === 'entrer') && jeton) {
    annoncer(t.compte.verification);
    try {
      const genre = page === 'verifier' ? 'verification' : 'connexion';
      const { utilisateur } = await demander<{ utilisateur: Compte }>('POST', '/api/session/suivre', { jeton, genre });
      entrer(utilisateur);
      annoncer(genre === 'verification' ? t.compte.bienvenue : t.compte.connecte);
    } catch (e) {
      annoncer(messageDeRefus(enErreurApi(e)));
      ouvrir({ genre: 'connexion' });
    }
  }
}
