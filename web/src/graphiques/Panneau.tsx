/** Le graphique de la requête ouverte, et ses réglages. */

import { ecrireLecture, ecrirePourLaRequete, lireColonnes, lireGraphique, manqueDe, proposer } from '@blocky-db/graphiques';
import type { ColonneLue, Graphique, ResultatLu } from '@blocky-db/graphiques';
import type { BilanExecution } from '@blocky-db/serveur/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dehors } from '../composants/Dehors.tsx';
import { Dialogue } from '../composants/Dialogue.tsx';
import { Menu } from '../composants/Menu.tsx';
import { useDisposition } from '../etat/disposition.ts';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution } from '../etat/execution.ts';
import type { Execution } from '../etat/execution.ts';
import { dessine, place, useGraphiques } from '../etat/graphiques.ts';
import { usePartage } from '../etat/partage.ts';
import { nombre, usePreferences, useTextes } from '../etat/preferences.ts';
import { useSources } from '../etat/sources.ts';
import { PoserSurUnDashboard } from '../resultats/Actions.tsx';
import { Tableau } from '../resultats/Resultats.tsx';
import { nomDeSortie } from './formats.ts';
import { Detacher, Reglages } from './icones.tsx';
import { useExports } from './Paresseux.tsx';
import { instructionRelancable, lireValeurs } from './terrain.ts';
import type { Terrain } from './terrain.ts';
import { enTableau } from './valeurs.ts';
import { Volet } from './Volet.tsx';
import { VueGraphique } from './VueGraphique.tsx';

// ------------------------------------------------------------------ données de la requête ouverte

/** Chaque exécution a son numéro : les lectures d'une ancienne ne servent pas à la suivante. */
const numeros = new WeakMap<BilanExecution, number>();
let numero = 0;
function numeroDe(b: BilanExecution): number {
  let n = numeros.get(b);
  if (n === undefined) numeros.set(b, (n = ++numero));
  return n;
}

export interface Matiere {
  terrain: Terrain;
  colonnes: readonly ColonneLue[];
  propositions: Graphique[];
}

/** Valeurs d'un graphique jointes à un lien. */
function useMatiereRecue(): Matiere | null {
  const ouvert = usePartage((p) => p.ouvert);
  return useMemo(() => {
    const contenu = ouvert?.photo?.contenu;
    if (!ouvert || !contenu || !('donnees' in contenu)) return null;
    return { colonnes: [], propositions: [], terrain: { cle: 'photo', depart: { sql: ouvert.sql, dialecte: ouvert.dialecte, colonnes: [] }, photo: contenu.donnees, executer: null } };
  }, [ouvert]);
}

/** Ce que la dernière exécution donne à dessiner. null s'il n'y a pas de tableau. */
export function useMatiere(): { matiere: Matiere | null; enCours: boolean } {
  const recue = useMatiereRecue();
  const execution = useExecution();
  const { cle, dialecte } = useSources();
  const { id } = useOnglet();
  // Pendant qu'une requête tourne, on garde le graphique de la précédente
  const faites = useRef<Record<string, Extract<Execution, { etat: 'fait' }>>>({});
  if (execution?.etat === 'fait') faites.current[id] = execution;
  if (!execution || execution.etat === 'erreur') delete faites.current[id];
  const faite = faites.current[id];
  const matiere = useMemo((): Matiere | null => {
    const r = faite?.bilan.resultats[faite.rang];
    if (!faite || !r || r.colonnes.length === 0) return null;
    const colonnes = lireColonnes(r);
    const texte = instructionRelancable(faite.sql, dialecte, faite.rang);
    const fraicheur = String(numeroDe(faite.bilan));
    return {
      colonnes, propositions: proposer(r, colonnes),
      terrain: {
        cle: `${fraicheur}:${faite.rang}`, depart: { sql: texte ?? faite.sql, dialecte, colonnes }, lu: r as ResultatLu,
        executer: texte === null ? null : (sql, arret) => lireValeurs(cle, sql, fraicheur, arret),
      },
    };
  }, [faite, cle, dialecte]);
  return { matiere: recue ?? matiere, enCours: execution?.etat === 'encours' };
}

/** Le graphique montré : celui qu'on a réglé, sinon la première proposition. */
export function useGraphiqueCourant(propositions: readonly Graphique[]): Graphique | null {
  const { graphique } = useOnglet();
  return useMemo(() => lireGraphique(graphique) ?? propositions[0] ?? null, [graphique, propositions]);
}


// ------------------------------------------------------------------ panneau

export function VuePanneauGraphique() {
  const t = useTextes();
  const { matiere, enCours } = useMatiere();
  const execution = useExecution();
  const { id } = useOnglet();
  const lecture = useDocuments((d) => d.lecture);
  const { volet, histoires, poser, revenir, retablir } = useGraphiques();
  const g = useGraphiqueCourant(matiere?.propositions ?? []);
  const { graphique: regle } = useOnglet();
  const [teintes, setTeintes] = useState<readonly { nom: string; couleur: string }[]>([]);
  const { remplacer } = useDocuments();
  const langue = usePreferences((p) => p.langue);
  useEffect(() => useGraphiques.setState({ courant: matiere ? g : null }), [matiere, g]);

  if (!matiere) return <p className="resultat-vide doux">{execution?.etat === 'erreur' ? t.graphiques.apresErreur : enCours ? '' : t.graphiques.avantExecution}</p>;
  if (!g) return <p className="resultat-vide doux">{t.resultat.aucuneLigne}</p>;
  const { terrain, colonnes, propositions } = matiere;
  const h = histoires[id];
  const sql = !manqueDe(g) && terrain.executer && g.type !== 'histogramme' && g.type !== 'boites' ? ecrireLecture(terrain.depart, g) : null;
  const nommer = { autres: t.graphiques.autres, nommer: (s: Parameters<typeof nomDeSortie>[0]) => nomDeSortie(s, t) };
  return (
    <div className="panneau-graphique" data-ancien={enCours}>
      <div className="panneau-graphique-vue" ref={place}>
        {(g.format?.titre || g.format?.sousTitre) && (
          <header className="graphique-titre">
            {g.format.titre && <h3>{g.format.titre}</h3>}
            {g.format.sousTitre && <p className="doux">{g.format.sousTitre}</p>}
          </header>
        )}
        <VueGraphique terrain={terrain} graphique={g} ensemble={`requete:${id}`} dessine={dessine} surTeintes={setTeintes} vivant={terrain.executer !== null} />
      </div>
      {volet && !lecture && (
        <Volet
          g={g} colonnes={colonnes} propositions={propositions} teintes={teintes} poser={(x) => poser(id, x)}
          revenir={h?.passe.length ? () => revenir(id) : undefined} retablir={h?.futur.length ? () => retablir(id) : undefined} repartir={regle ? () => poser(id, null) : undefined}
          sql={sql?.sql.replaceAll('\u0001', '')}
          ecrire={sql?.regroupe ? () => remplacer(ecrirePourLaRequete(terrain.depart, g, {}, { ...nommer, nommer: (s) => nomSimple(s, langue, t) })) : undefined}
        />
      )}
    </div>
  );
}

/** Nom de colonne facile à retaper : celui de la colonne, ou le calcul et la colonne. */
function nomSimple(s: Parameters<typeof nomDeSortie>[0], langue: string, t: ReturnType<typeof useTextes>): string {
  if (s.champ.nom) return s.champ.nom;
  if (s.champ.colonne === '*') return langue === 'fr' ? 'nombre' : 'count';
  if (s.champ.pas) return t.graphiques.pas[s.champ.pas]!.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_');
  return s.calcul ? `${t.graphiques.calculs[s.calcul]!.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_')}_${s.champ.colonne}` : s.champ.colonne;
}

// ------------------------------------------------------------------ barre de titre

function VoirLesValeurs({ fermer }: { fermer: () => void }) {
  const t = useTextes();
  const c = dessine.current;
  if (!c) return null;
  const r = enTableau(c);
  return (
    <Dehors>
      <Dialogue titre={t.graphiques.valeurs} fermer={fermer} large>
        <p className="doux nombre">{t.resultat.lignes(nombre(r.lignes.length), r.lignes.length > 1)}</p>
        <div className="lignes-derriere"><Tableau resultat={r} serre /></div>
      </Dialogue>
    </Dehors>
  );
}

/** Boutons d'un graphique : ses valeurs, ses réglages. */
export function ActionsGraphique({ detachable = false }: { detachable?: boolean }) {
  const t = useTextes().graphiques;
  const lecture = useDocuments((d) => d.lecture);
  const { volet, ouvrirLeVolet, montrer } = useGraphiques();
  const { id } = useOnglet();
  const { montrer: ouvrir } = useDisposition();
  const [valeurs, setValeurs] = useState(false);
  return (
    <>
      <button type="button" className="bouton" onClick={() => setValeurs(true)}>{t.valeurs}</button>
      {!lecture && <button type="button" className="bouton icone" aria-pressed={volet} title={t.reglages} aria-label={t.reglages} onClick={() => ouvrirLeVolet(!volet)}><Reglages /></button>}
      {detachable && (
        <button
          type="button" className="bouton icone" title={t.detacher} aria-label={t.detacher}
          onClick={() => {
            montrer(id, false);
            ouvrir('graphique');
          }}
        >
          <Detacher />
        </button>
      )}
      {valeurs && <VoirLesValeurs fermer={() => setValeurs(false)} />}
    </>
  );
}

/** Barre du panneau détaché. */
export function BarreGraphique() {
  const t = useTextes().resultat;
  const { matiere } = useMatiere();
  const exports = useExports();
  const lecture = useDocuments((d) => d.lecture);
  if (!matiere) return null;
  return (
    <>
      <ActionsGraphique />
      {!lecture && <PoserSurUnDashboard genre="graphique" />}
      <Menu cote="droite" entrees={exports}>{t.exporter}</Menu>
    </>
  );
}
