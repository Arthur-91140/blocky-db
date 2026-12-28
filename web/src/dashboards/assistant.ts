/** Ce que l'IA sait du dashboard ouvert, et la pose de ce qu'elle propose. */

import { TAILLE_MIN, garderLesColonnes } from '@blocky-db/graphiques';
import type { Dashboard, Tuile } from '@blocky-db/graphiques';
import type { DemandeDashboard, ExtraitResultat, Niveau, TuileConnue, TuileProposee, TuilesProposees } from '@blocky-db/serveur/api';
import { variablesDe } from '@blocky-db/sql';
import { avecCompte, useCompte } from '../etat/compte.ts';
import { ajouterUneTuile, modifier, placerUneTuile, useDashboards } from '../etat/dashboards.ts';
import type { TuileNeuve } from '../etat/dashboards.ts';
import { amorcer, extraireDesLignes, extraireDuGraphique, niveauDe, useIa } from '../etat/ia.ts';
import type { Sujet } from '../etat/ia.ts';
import { textes, usePreferences } from '../etat/preferences.ts';
import { estExemple, useSources } from '../etat/sources.ts';
import { memeGraphique } from '../ia/GraphiquePropose.tsx';
import { reconnaitre, requeteDe } from './terrain.ts';
import { dessinees } from './Tuile.tsx';

const dialecteDe = (source: string) => (source.startsWith('pg:') ? ('postgres' as const) : ('sqlite' as const));

/** Base la plus citée par le dashboard. Vide, il part de celle de l'éditeur. */
export function basePrincipale(d: Dashboard): string {
  const comptes = new Map<string, number>();
  for (const t of d.tuiles) if (t.source) comptes.set(t.source, (comptes.get(t.source) ?? 0) + 1);
  const [premiere] = [...comptes].sort((a, b) => b[1] - a[1]);
  if (premiere) return premiere[0];
  const { cle } = useSources.getState();
  return estExemple(cle) || cle.startsWith('partage:') ? `exemple:${usePreferences.getState().langue}` : cle;
}

// ------------------------------------------------------------------ ce qui part

/** Tuiles dont les valeurs partent ensemble, et lignes de chacune quand il y en a plusieurs. */
const TUILES_MAX = 12;
const LIGNES_MAX = 50;

/** Tuile dont parle une demande. Un nouvel essai de la même demande la retrouve. */
const visees = new Map<string, NonNullable<DemandeDashboard['visee']>>();
/** Demandes qui commentent ce que montre une tuile : sans ses valeurs, l'IA n'aurait rien à en dire. */
const commentaires = new Set<string>();

function valeursDe(ids: string[]): { id: string; resultat: ExtraitResultat }[] {
  return ids.flatMap((id) => {
    const d = dessinees.get(id);
    const resultat = d?.contexte.current ? extraireDuGraphique(d.contexte.current, ids.length > 1 ? LIGNES_MAX : undefined) : d?.lignes.current ? extraireDesLignes(d.lignes.current) : null;
    return resultat ? [{ id, resultat }] : [];
  }).slice(0, TUILES_MAX);
}

function decrire(t: Tuile, source: string, niveau: Niveau): TuileConnue {
  return {
    id: t.id, genre: t.genre, titre: t.titre, ...(t.source === source && t.sql !== undefined ? { sql: t.sql, ...(t.graphique ? { graphique: t.graphique } : {}) } : {}),
    // Un texte peut citer des données : il suit le même réglage que les résultats
    ...(t.texte && niveau === 'resultats' ? { texte: t.texte } : {}),
  };
}

export const sujetDuDashboard = (source: string, dashboard: string): Sujet => ({
  source, requete: dashboard, envoi: `/api/ia/dashboards/${source}/${dashboard}`,
  exigeLesResultats: (demande) => commentaires.has(demande),
  corps: (niveau, demande) => {
    const d = useDashboards.getState().ouvert!;
    const visee = visees.get(demande);
    const valeurs = niveau === 'resultats' ? valeursDe(visee ? [visee.id] : d.tuiles.filter((t) => t.source === source).map((t) => t.id)) : [];
    return { nom: d.nom, tuiles: d.tuiles.map((t) => decrire(t, source, niveau)), ...(visee ? { visee } : {}), ...(valeurs.length ? { valeurs } : {}) };
  },
});

// ------------------------------------------------------------------ demandes toutes prêtes

/** Ouvre le panneau, avec le début d'une demande quand il s'agit de tout composer. */
export const ouvrirLIa = (composer = false): void =>
  avecCompte(textes().compte.ia, () => {
    useDashboards.setState({ ia: true, reglee: null });
    if (composer) amorcer(textes().ia.amorceDashboard);
  });

/** Pose une question sur une tuile. Il manque parfois une clé, un modèle ou un accord : la demande attend alors dans le champ. */
function demanderSur(t: Tuile, demande: string, visee: Omit<NonNullable<DemandeDashboard['visee']>, 'id'>, avecDonnees: boolean): void {
  avecCompte(textes().compte.ia, () => {
    // La réponse arrive dans la discussion de sa base : c'est elle qu'il faut montrer
    useDashboards.setState({ ia: true, baseIa: t.source!, reglee: null });
    visees.set(demande, { id: t.id, ...visee });
    if (avecDonnees) commentaires.add(demande);
    void useIa.getState().chargerLesCles().catch(() => undefined).then(() => {
      // Le panneau demande alors l'accord, au-dessus du champ
      const interdit = avecDonnees && niveauDe(t.source!) !== 'resultats';
      if (interdit || !useIa.getState().choix) amorcer(demande);
      else void useIa.getState().envoyer(demande, sujetDuDashboard(t.source!, useDashboards.getState().ouvert!.id));
    });
  });
}

const nommer = (t: Tuile) => t.titre || textes().dashboards.genres[t.genre]!;
export function commenterLaTuile(t: Tuile): void {
  // Une tuile encore en lecture, ou en panne, n'a rien à commenter
  const d = dessinees.get(t.id);
  if (!d?.contexte.current && !d?.lignes.current) return useCompte.getState().annoncer(textes().ia.tuileSansValeurs);
  demanderSur(t, textes().ia.demandeCommenter(nommer(t)), {}, true);
}
export const corrigerLaTuile = (t: Tuile, titre: string, erreur: string): void => demanderSur(t, textes().ia.demandeCorriger(nommer(t), titre), { erreur: erreur.slice(0, 2000) }, false);

// ------------------------------------------------------------------ ce qui revient

/** Vrai si le dashboard montre déjà cette tuile. */
export const enPlace = (d: Dashboard, t: TuileProposee): boolean =>
  d.tuiles.some((x) => x.genre === t.genre && x.titre === t.titre && x.sql === t.sql && x.texte === t.texte && (!t.graphique || memeGraphique(x.graphique, t.graphique)));

/** Pose des tuiles proposées, avec les variables dont elles se servent. On revient en arrière d'un seul geste. */
export async function adopter(source: string, proposees: TuilesProposees, choisies: readonly TuileProposee[]): Promise<void> {
  const dialecte = dialecteDe(source);
  const { valeurs } = useDashboards.getState();
  const pretes = await Promise.all(choisies.map(async (t): Promise<{ remplace: string | null; tuile: TuileNeuve }> => {
    const { genre, titre, graphique, texte, taille, sql } = t;
    const minimum = TAILLE_MIN[genre];
    const commun = { genre, titre, ...(taille ? { place: { l: Math.max(taille.l, minimum.l), h: Math.max(taille.h, minimum.h) } } : {}) };
    if (sql === undefined) return { remplace: t.remplace, tuile: { ...commun, texte: texte ?? '' } };
    const pret = requeteDe({ sql, dialecte }, valeurs);
    // Sans réponse de la base, la tuile reconnaîtra ses colonnes à l'affichage
    const lues = pret ? await reconnaitre(source, pret, crypto.randomUUID()).catch(() => null) : null;
    return { remplace: t.remplace, tuile: { ...commun, source, dialecte, sql, ...(graphique ? { graphique } : {}), ...(lues ? { colonnes: garderLesColonnes(lues.colonnes) } : {}) } };
  }));
  const sansNom = textes().dashboards.sansNom;
  modifier((d) => {
    const citees = new Set(choisies.flatMap((t) => (t.sql ? variablesDe(t.sql, dialecte) : [])));
    const variables = proposees.variables
      .filter((v) => citees.has(v.nom) && !d.variables.some((x) => x.nom === v.nom))
      .map(({ choix, ...v }) => ({ ...v, ...(choix ? { choix: { source, dialecte, sql: choix } } : {}) }));
    let suite: Dashboard = { ...d, nom: d.nom === sansNom && proposees.nom ? proposees.nom : d.nom, variables: [...d.variables, ...variables] };
    for (const { remplace, tuile } of pretes) {
      if (!suite.tuiles.some((x) => x.id === remplace)) suite = placerUneTuile(suite, tuile);
      else {
        const { place: _, ...contenu } = tuile;
        suite = { ...suite, tuiles: suite.tuiles.map((x) => (x.id === remplace ? { id: x.id, place: x.place, ...(x.fixe ? { fixe: true } : {}), ...contenu } : x)) };
      }
    }
    return suite;
  });
  const { ouvert, valeurs: avant } = useDashboards.getState();
  useDashboards.setState({ edition: true, valeurs: { ...Object.fromEntries((ouvert?.variables ?? []).map((v) => [v.nom, v.defaut])), ...avant } });
}

/** Garde une réponse sur le dashboard, dans une tuile de texte. */
export const enFaireUneNote = (texte: string): void => {
  ajouterUneTuile({ genre: 'texte', titre: textes().ia.note, texte, place: { l: 4, h: Math.min(10, 2 + Math.ceil(texte.length / 110)) } });
  useDashboards.setState({ edition: true });
};
