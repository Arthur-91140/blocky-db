/** Fermer une requête, la retrouver, ou l'effacer pour de bon. */

import { useCompte } from './compte.ts';
import { oublierLHistoire, useDocuments } from './documents.ts';
import { useExecutions } from './execution.ts';
import { arreterLaDemande, oublierLaDiscussion } from './ia.ts';
import { textes } from './preferences.ts';

const connues = () => {
  const { onglets, fermes } = useDocuments.getState();
  return new Set([...onglets, ...fermes].map((o) => o.id));
};

/** Ce qui accompagne une requête disparaît avec elle, mais pas avant : elle peut encore être rouverte. */
function changer(faire: () => void): void {
  const avant = connues();
  faire();
  for (const id of avant.difference(connues())) {
    oublierLHistoire(id);
    oublierLaDiscussion(id);
  }
}

/** Ferme une requête, arrête ce qu'elle faisait, et propose de la rouvrir. */
export function fermerLaRequete(id: string): void {
  useExecutions.getState().arreter(id);
  arreterLaDemande(id);
  const { onglets, fermer, rouvrir } = useDocuments.getState();
  changer(() => fermer(id));
  if (!connues().has(id)) return;
  const { onglets: t } = textes();
  const nom = onglets.find((o) => o.id === id)?.nom || t.sansTitre;
  useCompte.getState().annoncer(t.fermee(nom), { texte: t.rouvrir, faire: () => rouvrir(id) });
}

export const effacerLesFermees = (): void => changer(useDocuments.getState().viderLesFermes);
