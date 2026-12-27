/** Une tuile : son titre, ce qu'elle montre et ce qu'on peut en faire. */

import { ecrireFiltree, faireEntrer } from '@blocky-db/graphiques';
import type { Filtre, ResultatLu, Tuile } from '@blocky-db/graphiques';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { ErreurApi } from '../api.ts';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { useCompte } from '../etat/compte.ts';
import { choisir, dupliquerLaTuile, relire, retirerLaTuile, useDashboards } from '../etat/dashboards.ts';
import { enErreurApi } from '../etat/execution.ts';
import { demanderLeMotDePasse } from '../etat/bases.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import type { Contexte } from '../graphiques/contexte.ts';
import { Agrandir, Points } from '../graphiques/icones.tsx';
import { imageDuGraphique } from '../graphiques/image.ts';
import { enregistrerLesValeurs } from '../graphiques/valeurs.ts';
import { enResultat } from '../graphiques/Lignes.tsx';
import { Attente, Souci, VueGraphique, memesFiltres } from '../graphiques/VueGraphique.tsx';
import type { Terrain } from '../graphiques/terrain.ts';
import { enregistrerDessin } from '../image/fichier.ts';
import { expliquer } from '../langue/erreurs.ts';
import { Tableau } from '../resultats/Resultats.tsx';
import { modifierLaRequete } from './editeur.ts';
import { commenterLaTuile, corrigerLaTuile } from './assistant.ts';
import { Prose } from './Prose.tsx';
import { filtresPour, useTerrain } from './terrain.ts';
import type { PhotoDeTuile } from './terrain.ts';

/** Ce que chaque tuile dessine, pour les images et le partage. */
export interface Dessinee {
  contexte: RefObject<Contexte | null>;
  /** Lignes d'une tuile en tableau. */
  lignes: RefObject<ResultatLu | null>;
  element: HTMLElement;
}
export const dessinees = new Map<string, Dessinee>();

function Lignes({ tuile, terrain, filtres, lues }: { tuile: Tuile; terrain: Terrain; filtres: Filtre[]; lues: RefObject<ResultatLu | null> }) {
  const t = useTextes();
  const [r, setR] = useState<ResultatLu | null>(terrain.executer ? null : (terrain.lu ?? null));
  const [erreur, setErreur] = useState<ErreurApi | null>(null);
  const [enCours, setEnCours] = useState(terrain.executer !== null);
  const cle = `${terrain.cle}\u0000${JSON.stringify(filtres)}`;
  useEffect(() => {
    const { executer } = terrain;
    if (!executer) return setR(terrain.lu ?? null);
    const arret = new AbortController();
    setEnCours(true);
    executer(ecrireFiltree(terrain.depart, { filtres }), arret.signal).then(
      (x) => arret.signal.aborted || (setR(x), setErreur(null), setEnCours(false)),
      (e: unknown) => arret.signal.aborted || (setErreur(enErreurApi(e)), setEnCours(false)),
    );
    return () => arret.abort();
  }, [cle]);
  lues.current = r;
  const resultat = useMemo(() => (r ? enResultat(r) : null), [r]);
  if (erreur) return <Probleme erreur={erreur} terrain={terrain} tuile={tuile} />;
  if (!resultat) return <Attente />;
  if (resultat.lignes.length === 0) return <p className="graphique-invite doux">{t.resultat.aucuneLigne}</p>;
  return (
    <>
      <div className="tuile-tableau" data-ancien={enCours}><Tableau resultat={resultat} serre /></div>
      {resultat.tronque && <p className="graphique-note doux nombre">{t.resultat.premieres(nombre(resultat.lignes.length))}</p>}
    </>
  );
}

function Probleme({ erreur, terrain, tuile }: { erreur: ErreurApi | null; terrain?: Terrain; tuile: Tuile }) {
  const lecture = useDashboards((d) => d.lecture);
  const t = useTextes();
  if (!erreur) return <p className="graphique-invite doux">{t.dashboards.pasRelancable}</p>;
  if (erreur.code === 'connexion_requise') return <p className="graphique-invite doux">{t.dashboards.compteRequis}</p>;
  if (erreur.code === 'source_inconnue') return <p className="graphique-invite doux">{t.dashboards.baseAbsente}</p>;
  if (erreur.code === 'mot_de_passe_requis') {
    return (
      <div className="graphique-invite">
        <p>{t.postgres.motDePasseManque}</p>
        <button type="button" className="bouton cadre" onClick={() => demanderLeMotDePasse(erreur)}>{t.postgres.motDePasseDonner}</button>
      </div>
    );
  }
  const depart = terrain?.depart ?? { sql: tuile.sql ?? '', dialecte: tuile.dialecte ?? 'sqlite', colonnes: [] };
  const corriger = () => corrigerLaTuile(tuile, expliquer(erreur, { sql: depart.sql, dialecte: depart.dialecte, schema: { dialecte: depart.dialecte, tables: [] } }).titre, erreur.message);
  return (
    <Souci erreur={erreur} colonnes={depart.colonnes} depart={depart}>
      <button type="button" className="lien" onClick={relire}>{t.commun.reessayer}</button>
      {erreur.code === 'moteur_sql' && !lecture && <button type="button" className="bouton cadre" onClick={corriger}>{t.ia.corrigerBouton}</button>}
    </Souci>
  );
}

interface Props {
  tuile: Tuile;
  photo?: PhotoDeTuile | undefined;
  /** Affichée seule, en grand. */
  grande?: boolean;
  agrandir?: (() => void) | undefined;
  /** Sans rien pour la modifier, sur un téléphone. */
  aLire?: boolean;
}

export function VueTuile({ tuile, photo, grande = false, agrandir, aLire = false }: Props) {
  const textes = useTextes();
  const t = textes.dashboards;
  const { edition, reglee, valeurs, choix, fraicheur, lecture, ouvert } = useDashboards();
  const element = useRef<HTMLElement>(null);
  const contexte = useRef<Contexte | null>(null);
  const lignes = useRef<ResultatLu | null>(null);
  const annoncer = useCompte((c) => c.annoncer);

  useEffect(() => {
    if (grande) return;
    dessinees.set(tuile.id, { contexte, lignes, element: element.current! });
    return () => void dessinees.delete(tuile.id);
  }, [tuile.id, grande]);

  const etat = useTerrain(tuile, valeurs, fraicheur, photo);
  const brut = etat.etat === 'pret' ? etat.terrain : null;
  const voulus = useMemo(() => (brut?.executer ? filtresPour(tuile, brut.depart.colonnes, choix) : []), [brut, choix, tuile.fixe, tuile.id]);
  // Une requête qui se limite est filtrée avant sa limite, sinon il n'en resterait presque rien
  const { terrain, filtres } = useMemo(() => {
    if (!brut) return { terrain: null, filtres: [] as Filtre[] };
    const { sql, reste } = faireEntrer(brut.depart, voulus);
    return { terrain: sql === brut.depart.sql ? brut : { ...brut, cle: `${brut.cle}\u0000${sql}`, depart: { ...brut.depart, sql } }, filtres: reste };
  }, [brut, voulus]);
  const mien = choix.find((c) => c.tuile === tuile.id)?.filtres;

  const image = async (format: 'png' | 'svg') => {
    if (!contexte.current || !element.current) return;
    try {
      const c = contexte.current;
      const dessin = await imageDuGraphique({ ...c, g: { ...c.g, format: { ...c.g.format, titre: c.g.format?.titre ?? tuile.titre } } }, element.current);
      await enregistrerDessin(dessin, enFichier(tuile.titre), format);
    } catch {
      annoncer(textes.graphiques.imageRatee);
    }
  };
  const entrees: Entree[] = [
    ...(agrandir ? [{ texte: t.agrandir, faire: agrandir }] : []),
    ...(tuile.genre === 'graphique'
      ? [
        { texte: textes.image.png, faire: () => void image('png') }, { texte: textes.image.svg, faire: () => void image('svg') },
        { texte: textes.graphiques.valeursCsv, faire: () => contexte.current && enregistrerLesValeurs(contexte.current, enFichier(tuile.titre)) },
      ]
      : []),
    ...(!lecture && !aLire
      ? [
        ...(tuile.genre === 'texte' && !agrandir ? [] : [{ genre: 'filet' } as Entree]),
        ...(tuile.genre !== 'texte' ? [{ texte: textes.ia.commenterTuile, faire: () => commenterLaTuile(tuile) }] : []),
        { texte: t.regler, faire: () => useDashboards.setState({ reglee: tuile.id, edition: true }) },
        ...(tuile.genre !== 'texte' ? [{ texte: t.modifierRequete, faire: () => void modifierLaRequete(ouvert!.id, tuile) }] : []),
        { texte: t.dupliquer, faire: () => dupliquerLaTuile(tuile.id) }, { texte: t.retirer, faire: () => retirerLaTuile(tuile.id) },
      ]
      : []),
  ];

  return (
    <article ref={element} className="tuile" data-genre={tuile.genre} data-reglee={reglee === tuile.id} data-edition={edition} aria-label={tuile.titre || t.genres[tuile.genre]}>
      {(tuile.titre || edition || tuile.genre !== 'texte') && (
        <header className="tuile-tete">
          <h3 title={tuile.titre}>{tuile.titre}</h3>
          {entrees.length > 0 && !grande && (
            <span className="tuile-actions" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
              {agrandir && tuile.genre !== 'texte' && <button type="button" className="bouton icone" title={t.agrandir} aria-label={t.agrandir} onClick={agrandir}><Agrandir /></button>}
              <Menu cote="droite" flottant fleche={false} classe="bouton icone" etiquette={t.actions(tuile.titre)} entrees={entrees}><Points /></Menu>
            </span>
          )}
        </header>
      )}
      <div className="tuile-corps">
        {tuile.genre === 'texte' && <Prose texte={tuile.texte ?? ''} />}
        {tuile.genre !== 'texte' && etat.etat === 'attente' && <Attente />}
        {tuile.genre !== 'texte' && etat.etat === 'erreur' && <Probleme erreur={etat.erreur} tuile={tuile} />}
        {tuile.genre !== 'texte' && etat.etat === 'sans' && <p className="graphique-invite doux">{textes.partage[etat.pourquoi]}</p>}
        {tuile.genre === 'tableau' && terrain && <Lignes tuile={tuile} terrain={terrain} filtres={filtres} lues={lignes} />}
        {tuile.genre === 'graphique' && terrain && (
          <VueGraphique
            terrain={terrain} graphique={tuile.graphique!} ensemble={`dashboard:${ouvert?.id ?? ''}`} filtres={filtres} dessine={contexte} vivant={terrain.executer !== null} titre={tuile.titre}
            surErreur={(e) => <Probleme erreur={e} terrain={terrain} tuile={tuile} />}
            {...(mien ? { retenus: mien } : {})}
            {...(grande || edition || !terrain.executer ? {} : { surPoint: (f: Filtre[] | null) => choisir(tuile.id, f && mien && memesFiltres(f, mien) ? null : f) })}
          />
        )}
      </div>
    </article>
  );
}

export const enFichier = (nom: string): string => (nom || 'graphique').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();
