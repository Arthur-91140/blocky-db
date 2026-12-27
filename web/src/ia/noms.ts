/** Noms affichés des fournisseurs et des modèles. */

import type { NomFournisseur } from '@blocky-db/serveur/api';
import { useIa } from '../etat/ia.ts';
import type { Choix } from '../etat/ia.ts';
import { useTextes } from '../etat/preferences.ts';

export const FOURNISSEURS: readonly NomFournisseur[] = ['anthropic', 'openai', 'google', 'mistral', 'autre'];
const NOMS: Partial<Record<NomFournisseur, string>> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', mistral: 'Mistral' };

/** Une adresse libre porte le nom de son serveur, quand on le connaît. */
export function useNoms(): (f: NomFournisseur) => string {
  const { autreAdresse } = useTextes().ia;
  const libre = useIa((i) => i.cles?.find((c) => c.fournisseur === 'autre')?.adresse);
  return (f) => NOMS[f] ?? (libre ? new URL(libre).host : autreAdresse);
}

export function useNomDuModele(): (c: Choix) => string {
  const modeles = useIa((i) => i.modeles);
  return ({ fournisseur, modele }) => modeles[fournisseur]?.find((m) => m.id === modele)?.nom ?? modele;
}
