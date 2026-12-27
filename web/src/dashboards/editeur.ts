/** Allers et retours entre une tuile et l'éditeur de requêtes. */

import { champsUtiles, garderLesColonnes, lireColonnes, lireGraphique } from '@blocky-db/graphiques';
import type { ColonneLue, Tuile } from '@blocky-db/graphiques';
import { useCompte } from '../etat/compte.ts';
import { ajouterAilleurs, creerUnDashboard, mettreAJourLaTuile } from '../etat/dashboards.ts';
import type { TuileNeuve } from '../etat/dashboards.ts';
import { useDocuments } from '../etat/documents.ts';
import type { Onglet } from '../etat/documents.ts';
import { useExecutions } from '../etat/execution.ts';
import { useGraphiques } from '../etat/graphiques.ts';
import { ouvrirLesRequetes } from '../etat/partage.ts';
import { textes, usePreferences } from '../etat/preferences.ts';
import { aller } from '../etat/route.ts';
import { useSources } from '../etat/sources.ts';
import { instructionRelancable } from '../graphiques/terrain.ts';
import { reconnaitre } from './terrain.ts';

/** Clé de la base dans l'éditeur : l'exemple y suit la langue de l'interface. */
const enSource = (cle: string) => (cle === `exemple:${usePreferences.getState().langue}` ? 'exemple' : cle);

/** Ouvre la requête d'une tuile dans l'éditeur, sur la bonne base. */
export async function modifierLaRequete(dashboard: string, t: Tuile): Promise<void> {
  if (!t.source || t.sql === undefined) return;
  const { cle, etat, choisir } = useSources.getState();
  // Un clic rapide peut devancer la lecture de la base ouverte
  if (cle !== enSource(t.source) || etat !== 'pret') await choisir(enSource(t.source));
  // La fenêtre du mot de passe s'est ouverte d'elle-même
  if (useSources.getState().erreur?.code === 'mot_de_passe_requis') return;
  ouvrirLesRequetes();
  const d = useDocuments.getState();
  if (d.cle !== t.source) return useCompte.getState().annoncer(textes().dashboards.baseAbsente);
  const deja = d.onglets.find((o) => o.tuile?.id === t.id && o.tuile.dashboard === dashboard);
  if (deja) {
    d.activer(deja.id);
    if (deja.sql !== t.sql) d.remplacer(t.sql);
  } else {
    d.ajouter(t.titre, t.sql);
    d.lier(useDocuments.getState().actif, { dashboard, id: t.id });
  }
  const { actif } = useDocuments.getState();
  if (t.graphique) useDocuments.getState().dessiner(actif, t.graphique);
  useGraphiques.getState().montrer(actif, t.genre === 'graphique');
  aller({ page: 'editeur' });
  void useExecutions.getState().lancer();
}

/** Ce que la dernière exécution a appris des colonnes, si elle portait bien sur cette requête. */
function colonnesConnues(o: Onglet, sql: string): ColonneLue[] | null {
  const e = useExecutions.getState().parOnglet[o.id];
  if (e?.etat !== 'fait' || e.texte !== o.sql) return null;
  const { dialecte } = useDocuments.getState();
  const rang = e.bilan.resultats.findIndex((_, k) => instructionRelancable(o.sql, dialecte, k) === sql);
  const r = e.bilan.resultats[rang];
  return r ? lireColonnes(r) : null;
}

/** La tuile que donnerait la requête ouverte. null si elle ne peut pas se relire seule. */
export async function enTuile(genre: 'graphique' | 'tableau'): Promise<TuileNeuve | null> {
  const { onglets, actif, cle, dialecte } = useDocuments.getState();
  const o = onglets.find((x) => x.id === actif)!;
  const e = useExecutions.getState().parOnglet[actif];
  const sql = instructionRelancable(o.sql, dialecte, e?.etat === 'fait' ? e.rang : 0);
  if (!sql) return null;
  const colonnes = colonnesConnues(o, sql) ?? (await reconnaitre(cle, useExecutions.getState().avecValeurs(sql), crypto.randomUUID())).colonnes;
  const graphique = genre === 'graphique' ? useGraphiques.getState().courant : null;
  if (genre === 'graphique' && !graphique) return null;
  return {
    genre, titre: graphique?.format?.titre || o.nom || textes().dashboards.genres[genre]!, source: cle, dialecte, sql, colonnes: garderLesColonnes(colonnes),
    ...(graphique ? { graphique: champsUtiles(graphique) } : {}),
  };
}

/** Pose la requête ouverte sur un dashboard, existant ou nouveau. */
export async function poserSurUnDashboard(id: string | null, genre: 'graphique' | 'tableau'): Promise<void> {
  const t = textes().dashboards;
  const { annoncer } = useCompte.getState();
  try {
    const tuile = await enTuile(genre);
    if (!tuile) return annoncer(t.pasRelancable);
    const cible = id ?? (await creerUnDashboard(t.sansNom));
    const nom = await ajouterAilleurs(cible, tuile);
    if (nom === null) return annoncer(t.absent);
    annoncer(t.ajoutee(nom), { texte: t.ouvrir, faire: () => aller({ page: 'dashboards', id: cible }) });
  } catch {
    annoncer(textes().erreurs.interne);
  }
}

/** Rend à sa tuile la requête qu'on vient de modifier, avec son graphique. */
export async function rendreALaTuile(o: Onglet): Promise<void> {
  const t = textes().dashboards;
  const { annoncer } = useCompte.getState();
  if (!o.tuile) return;
  try {
    const { dialecte, cle } = useDocuments.getState();
    const e = useExecutions.getState().parOnglet[o.id];
    const sql = instructionRelancable(o.sql, dialecte, e?.etat === 'fait' ? e.rang : 0);
    if (!sql) return annoncer(t.pasRelancable);
    const colonnes = colonnesConnues(o, sql) ?? (await reconnaitre(cle, useExecutions.getState().avecValeurs(sql), crypto.randomUUID())).colonnes;
    const graphique = lireGraphique(o.graphique);
    const fait = await mettreAJourLaTuile(o.tuile.dashboard, o.tuile.id, { sql, colonnes, ...(graphique ? { graphique } : {}) });
    if (!fait) return annoncer(t.tuileAbsente);
    aller({ page: 'dashboards', id: o.tuile.dashboard });
  } catch {
    annoncer(textes().erreurs.interne);
  }
}
