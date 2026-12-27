/** Ce que les fournisseurs d'IA ont en commun. */

export const FOURNISSEURS = ['anthropic', 'openai', 'google', 'mistral', 'autre'] as const;
export type NomFournisseur = (typeof FOURNISSEURS)[number];

export interface AccesIa {
  fournisseur: NomFournisseur;
  cle: string;
  /** Seulement pour `autre` : l'adresse choisie par l'utilisateur. */
  adresse: string | null;
}

export interface Modele {
  id: string;
  nom: string;
}

export interface Tour {
  role: 'user' | 'assistant';
  texte: string;
}

export interface Question {
  modele: string;
  consigne: string;
  tours: Tour[];
  arret: AbortSignal;
}

export interface Reponse {
  texte: string;
  /** Jetons facturés par le fournisseur. */
  lus: number;
  ecrits: number;
}

/** Remplacé dans les tests, qui ne joignent aucun fournisseur. */
export type Appeler = typeof fetch;

/** Place laissée à la réponse, réflexion du modèle comprise. */
export const JETONS_MAX = 16_000;
