/** Ce que les nœuds partagent : la requête montrée, ses tables, et comment la modifier. */

import { copier, ctesDe, ecrireNom, sourcesVisibles } from '@blocky-db/sql';
import type { Requete, SourceVisible } from '@blocky-db/sql';
import { createContext, useContext } from 'react';
import { useDocuments } from '../etat/documents.ts';
import { schemaActuel } from '../etat/sources.ts';
import { requeteAu, requeteAutonome } from './niveaux.ts';

export interface ContexteWireframe {
  niveau: string;
  requete: Requete;
  /** Tables visibles de chaque sélection. */
  sources: SourceVisible[][];
  /** Attaches qui portent un fil, notées `<étape>:<attache>`. Les autres restent cachées. */
  attaches: ReadonlySet<string>;
  ouvrir: (niveau: string) => void;
  choisir: (id: string) => void;
}

export const Contexte = createContext<ContexteWireframe | null>(null);
export const useWireframe = (): ContexteWireframe => useContext(Contexte)!;

/** Modifie la requête affichée, sur une copie, puis rend l'arbre aux autres vues. */
export function modifier(niveau: string, faire: (r: Requete) => void): void {
  const { lu, poser } = useDocuments.getState();
  const instructions = copier(lu.instructions);
  const r = requeteAu(instructions, niveau);
  if (!r) return;
  faire(r);
  poser(instructions, 'wireframe');
}

export function sourcesDe(niveau: string): SourceVisible[][] {
  const { lu } = useDocuments.getState();
  const schema = schemaActuel();
  const r = requeteAutonome(lu.instructions, niveau);
  if (!r) return [];
  const ctes = ctesDe(r, schema);
  return r.selections.map((s) => sourcesVisibles(s, schema, ctes));
}

/** Colonnes à proposer, précédées de leur table quand il y en a plusieurs. */
export function suggestionsDe(sources: SourceVisible[]): string[] {
  const { dialecte } = schemaActuel();
  const nom = (n: string) => ecrireNom(n, dialecte);
  return sources.flatMap((s) => (s.colonnes ?? []).map((c) => (sources.length > 1 ? `${nom(s.nom)}.${nom(c.nom)}` : nom(c.nom))));
}
