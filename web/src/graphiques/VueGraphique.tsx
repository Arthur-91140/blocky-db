/** Un graphique vivant : il va chercher ses données, se dessine à la taille de son cadre et répond aux gestes. */

import { cleDe, ecrireDetail, manqueDe, sortiesDe } from '@blocky-db/graphiques';
import type { ColonneLue, Filtre, Graphique, Vue, Zone } from '@blocky-db/graphiques';
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { ErreurApi } from '../api.ts';
import { Dehors } from '../composants/Dehors.tsx';
import { nombre, usePreferences, useTextes } from '../etat/preferences.ts';
import { expliquer } from '../langue/erreurs.ts';
import { Chiffre } from './Chiffre.tsx';
import { Dessin } from './Dessin.tsx';
import type { ZoneTiree } from './Dessin.tsx';
import { LignesDerriere } from './Lignes.tsx';
import type { Contexte, Monde, Trace, Vise } from './contexte.ts';
import { teintesDe } from './couleurs.ts';
import { auNiveau, filtresDeLAxe, plusBas } from './descente.ts';
import type { Marche } from './descente.ts';
import { ecrireCategorie, ecrireDate } from './formats.ts';
import { lireCouleurs } from './palette.ts';
import { chargerLesContours, mondeEn } from './pays.ts';
import { useDonnees } from './terrain.ts';
import type { Terrain } from './terrain.ts';
import { surLeMonde, tracer } from './tracer.ts';

const CarteRues = lazy(() => import('./CarteRues.tsx'));

interface Props {
  terrain: Terrain;
  graphique: Graphique;
  /** Graphiques qui partagent leurs couleurs : une requête, ou un dashboard entier. */
  ensemble: string;
  /** Lignes gardées par le dashboard. */
  filtres?: readonly Filtre[];
  /** Points choisis ici même, à mettre en avant. */
  retenus?: readonly Filtre[];
  /** Un clic choisit un point, au lieu d'ouvrir son menu. */
  surPoint?: (filtres: Filtre[] | null) => void;
  /** Donne accès à ce qui est dessiné, pour l'exporter. */
  dessine?: RefObject<Contexte | null>;
  /** Prévient quand les séries dessinées changent : leurs couleurs se règlent à côté. */
  surTeintes?: (t: readonly { nom: string; couleur: string }[]) => void;
  /** Faux pour une photo des données : il n'y a plus rien à relire. */
  vivant?: boolean;
  /** Titre écrit au-dessus du graphique. */
  titre?: string;
  /** Remplace l'explication d'une erreur. */
  surErreur?: (e: ErreurApi) => ReactNode;
}

/** Taille d'un élément, suivie quand elle change. */
export function useTaille(ref: RefObject<HTMLElement | null>): { l: number; h: number } | null {
  const [taille, setTaille] = useState<{ l: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const e = ref.current!;
    const mesurer = () => setTaille((t) => (t && t.l === e.clientWidth && t.h === e.clientHeight ? t : { l: e.clientWidth, h: e.clientHeight }));
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(e);
    return () => observateur.disconnect();
  }, [ref]);
  return taille;
}

function useMonde(utile: boolean): { monde: Monde | undefined; echec: boolean } {
  const langue = usePreferences((p) => p.langue);
  const [etat, setEtat] = useState<'attente' | 'pret' | 'echec'>('attente');
  useEffect(() => {
    if (!utile) return;
    let vivant = true;
    void Promise.all([chargerLesContours(), import('./moteur.ts')]).then(
      ([contours, { registerMap }]) => {
        registerMap('monde', contours as never);
        if (vivant) setEtat('pret');
      },
      () => vivant && setEtat('echec'),
    );
    return () => void (vivant = false);
  }, [utile]);
  return { monde: useMemo(() => (etat === 'pret' ? mondeEn(langue) : undefined), [etat, langue]), echec: etat === 'echec' };
}

/** `children` : ce qu'on peut faire de cette erreur, quand il y a un geste à proposer. */
export function Souci({ erreur, colonnes, depart, children }: { erreur: ErreurApi; colonnes: readonly ColonneLue[]; depart: Terrain['depart']; children?: ReactNode }) {
  const t = useTextes();
  const absente = /no such column: source\.(.+)|column source\.(.+) does not exist/.exec(erreur.message);
  const nom = (absente?.[1] ?? absente?.[2])?.replace(/^"|"$/g, '');
  const e = nom && !colonnes.some((c) => c.nom === nom)
    ? { titre: t.graphiques.colonneDisparue(nom), aide: t.graphiques.colonneDisparueAide, origine: undefined }
    : expliquer(erreur, { sql: depart.sql, dialecte: depart.dialecte, schema: { dialecte: depart.dialecte, tables: [] } });
  return (
    <div className="graphique-souci" role="alert">
      <p className="faute-titre">{e.titre}</p>
      {e.aide && <p>{e.aide}</p>}
      {e.origine && (
        <details>
          <summary>{t.erreurs.origine}</summary>
          <pre>{e.origine}</pre>
        </details>
      )}
      {children}
    </div>
  );
}

/** N'apparaît que si la lecture dure : une réponse rapide ne doit pas clignoter. */
export const Attente = () => <p className="graphique-invite graphique-attente doux" role="status">{useTextes().commun.chargement}</p>;

export function VueGraphique({ terrain, graphique, ensemble, filtres, retenus, surPoint, dessine, surTeintes, vivant = true, titre, surErreur }: Props) {
  const textes = useTextes();
  const t = textes.graphiques;
  const { langue, sombre, zoom } = usePreferences();
  const place = useRef<HTMLDivElement>(null);
  const taille = useTaille(place);
  const { colonnes } = terrain.depart;

  // Ce qu'on regarde du graphique. Rien n'en est gardé : fermer et rouvrir ramène à l'ensemble
  const [marches, setMarches] = useState<readonly Marche[]>([]);
  const [zones, setZones] = useState<readonly Zone[]>([]);
  const [fenetre, setFenetre] = useState<readonly [string, string] | null>(null);
  const [point, setPoint] = useState<{ filtres: Filtre[]; x: number; y: number } | null>(null);
  const [lignes, setLignes] = useState<Filtre[] | null>(null);
  const repereX = JSON.stringify([graphique.type, graphique.champs.x, graphique.champs.y?.map((c) => c.colonne)]);
  useEffect(() => {
    setMarches([]);
    setZones([]);
    setFenetre(null);
    setPoint(null);
  }, [repereX, terrain.depart.sql]);

  const g = useMemo(() => auNiveau(graphique, marches), [graphique, marches]);
  const toutFiltrer = useMemo(() => [...(filtres ?? []), ...marches.flatMap((m) => m.filtres)], [filtres, marches]);
  const vue: Vue = useMemo(() => ({ ...(toutFiltrer.length ? { filtres: toutFiltrer } : {}), ...(zones.length ? { zones } : {}) }), [toutFiltrer, zones]);
  const manque = manqueDe(g);
  const { donnees, enCours, erreur } = useDonnees(manque ? null : terrain, g, vue);
  const { monde, echec } = useMonde(surLeMonde(g));

  const couleurs = useMemo(lireCouleurs, [sombre]);
  const teinteDe = useMemo(() => teintesDe(ensemble), [ensemble]);
  // Les données d'avant restent affichées pendant qu'on relit : elles doivent garder leur propre description
  const dernier = useRef<Graphique>(g);
  if (donnees && !enCours) dernier.current = g;
  const montre = enCours ? dernier.current : g;

  const c: Contexte | null = useMemo(() => {
    if (!donnees || !taille || taille.l < 20 || taille.h < 20) return null;
    return {
      g: montre, d: donnees, l: taille.l, h: taille.h, zoom, couleurs, teinteDe, langue, textes, ...(montre.format?.dates ? { dates: montre.format.dates } : {}),
      ...(retenus?.length ? { retenus } : {}), ...(fenetre ? { fenetre } : {}), ...(monde ? { monde } : {}), ...(titre ? { titre } : {}),
    };
  }, [donnees, taille, montre, zoom, couleurs, teinteDe, langue, textes, retenus, fenetre, monde, titre]);
  if (dessine) dessine.current = c;

  const vide = donnees !== null && donnees.lignes.length === 0 && !donnees.resume?.length && !donnees.densite;
  const rues = montre.type === 'points' && montre.format?.fond !== 'contours' && !donnees?.densite;
  const enTexte = montre.type === 'chiffre';
  const trace = useMemo((): Trace | null => {
    if (!c || vide || rues || enTexte || (surLeMonde(c.g) && !c.monde && !c.d.densite)) return null;
    return tracer(c);
  }, [c, vide, rues, enTexte]);

  const teintes = JSON.stringify(trace?.teintes ?? []);
  useEffect(() => surTeintes?.(JSON.parse(teintes) as { nom: string; couleur: string }[]), [teintes]);

  const choisir = (trouves: Filtre[] | null, ou: { x: number; y: number }) => {
    if (!trouves?.length) return;
    if (surPoint) surPoint(trouves);
    else setPoint({ filtres: trouves, ...ou });
  };
  const surClic = (p: Vise, ou: { x: number; y: number }) => choisir(trace?.viser?.(p) ?? null, ou);

  const tirer = ({ x, y }: ZoneTiree) => {
    const posees: Zone[] = [];
    for (const [axe, borne] of [[trace?.zones?.x, x], [trace?.zones?.y, y]] as const) {
      if (!axe || !borne) continue;
      if (axe.genre === 'continu') posees.push({ colonne: axe.colonne, de: borne[0], a: borne[1] });
      else {
        const [de, a] = [Math.max(0, Math.round(borne[0])), Math.min(axe.cles.length - 1, Math.round(borne[1]))];
        if (a >= de && a - de < axe.cles.length - 1) setFenetre([axe.cles[de]!, axe.cles[a]!]);
      }
    }
    if (posees.length) setZones([...zones.filter((z) => !posees.some((q) => q.colonne === z.colonne)), ...posees]);
  };

  const x = sortiesDe(g, colonnes).dimensions.find((d) => d.role === 'x');
  const nommer = (f: Filtre) => {
    const s = { role: 'x' as const, champ: { colonne: f.colonne, ...(f.pas ? { pas: f.pas } : {}), ...(f.tranche ? { tranche: f.tranche } : {}) }, genre: colonnes.find((q) => q.nom === f.colonne)?.genre ?? ('texte' as const) };
    return f.sauf ? t.autres : f.valeurs.map((v) => ecrireCategorie(v, s, { langue, textes })).join(', ');
  };
  const bas = plusBas(graphique, colonnes, marches);
  const pourDescendre = point && bas ? filtresDeLAxe(g, colonnes, point.filtres).filter((f) => !f.sauf) : [];
  const zoome = zones.length > 0 || fenetre !== null;
  const notes = [
    ...(donnees?.precision === 'resumee' ? [(donnees.densite ? t.comptee : t.resumee)(nombre(donnees.representees))] : []),
    ...(donnees?.precision === 'partielle' ? [terrain.executer ? t.partielle(nombre(donnees.lignes.length)) : t.figee(nombre(terrain.lu?.lignes.length ?? 0))] : []),
    ...(trace?.notes ?? []), ...(echec ? [t.contoursAbsents] : []),
  ];
  const decrire = `${t.types[g.type]} : ${sortiesDe(g, colonnes).mesures.map((m) => m.champ.nom ?? m.champ.colonne).join(', ')}${x ? ` ${t.par} ${x.champ.nom ?? x.champ.colonne}` : ''}`;

  let corps: ReactNode = null;
  if (manque) corps = <p className="graphique-invite doux">{t.manque(t.roles[g.type]?.[manque.role] ?? t.rolesCommuns[manque.role]!)}</p>;
  else if (erreur) corps = surErreur ? surErreur(erreur) : <Souci erreur={erreur} colonnes={colonnes} depart={terrain.depart} />;
  else if (!donnees && enCours) corps = <Attente />;
  else if (vide) corps = <p className="graphique-invite doux">{t.aucune}</p>;
  else if (c && enTexte) corps = <Chiffre c={c} />;
  else if (c && rues) corps = <Suspense fallback={null}><CarteRues c={c} surPoint={(f, ou) => choisir(f, ou)} /></Suspense>;
  else if (trace && c) {
    corps = (
      <Dessin
        trace={trace} largeur={c.l} hauteur={trace.hauteur ? Math.round(Math.max(trace.hauteur, c.h)) : c.h} description={decrire}
        surClic={surClic} surVide={() => (surPoint ? surPoint(null) : setPoint(null))} surZone={tirer}
      />
    );
  }

  return (
    <div className="graphique" data-ancien={enCours && donnees !== null}>
      {(marches.length > 0 || zoome) && (
        <div className="graphique-chemin">
          {marches.length > 0 && <button type="button" className="lien" onClick={() => setMarches([])}>{t.tout}</button>}
          {marches.map((m, k) => (
            <span key={k}>
              {' › '}
              {k < marches.length - 1 ? <button type="button" className="lien" onClick={() => setMarches(marches.slice(0, k + 1))}>{m.filtres.map(nommer).join(', ')}</button> : <b>{m.filtres.map(nommer).join(', ')}</b>}
            </span>
          ))}
          {zoome && (
            <button type="button" className="graphique-puce" onClick={() => { setZones([]); setFenetre(null); }}>
              {zones[0] && colonnes.find((q) => q.nom === zones[0]!.colonne)?.genre === 'date'
                ? `${ecrireDate(zones[0].de, undefined, 'jour', langue)} – ${ecrireDate(zones[0].a, undefined, 'jour', langue)}`
                : t.zoome}
              <span aria-hidden="true"> ×</span>
              <span className="cache">{t.toutRevoir}</span>
            </button>
          )}
        </div>
      )}
      <div className="graphique-place" ref={place}>{corps}</div>
      {notes.length > 0 && !manque && !erreur && <p className="graphique-note doux">{notes.join(' ')}</p>}
      {point && (vivant || pourDescendre.length > 0) && (
        <MenuDuPoint
          x={point.x} y={point.y} titre={point.filtres.map(nommer).join(' · ')} fermer={() => setPoint(null)}
          entrees={[
            ...(vivant ? [{ texte: t.voirLignes, faire: () => setLignes([...toutFiltrer, ...point.filtres]) }] : []),
            ...(bas && pourDescendre.length ? [{ texte: t.descendre(bas.pas ? t.pas[bas.pas]!.toLowerCase() : (bas.nom ?? bas.colonne)), faire: () => setMarches([...marches, { champ: bas, filtres: pourDescendre }]) }] : []),
          ]}
        />
      )}
      {lignes && <LignesDerriere terrain={terrain} sql={ecrireDetail(terrain.depart, { filtres: lignes, zones })} titre={lignes.map(nommer).join(' · ')} fermer={() => setLignes(null)} />}
    </div>
  );
}

/** Petit menu ouvert à l'endroit du clic. */
export function MenuDuPoint({ x, y, titre, entrees, fermer }: { x: number; y: number; titre: string; entrees: { texte: string; faire: () => void }[]; fermer: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [decale, setDecale] = useState({ x: 0, y: 0 });
  const zoom = usePreferences((p) => p.zoom);
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setDecale({ x: Math.min(0, innerWidth - 8 - (x + r.width)), y: Math.min(0, innerHeight - 8 - (y + r.height)) });
    ref.current!.querySelector('button')?.focus();
    const dehors = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && fermer();
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && fermer();
    // Le clic qui l'ouvre ne doit pas le refermer
    const attente = setTimeout(() => document.addEventListener('pointerdown', dehors, true));
    document.addEventListener('keydown', touche);
    return () => {
      clearTimeout(attente);
      document.removeEventListener('pointerdown', dehors, true);
      document.removeEventListener('keydown', touche);
    };
  }, [x, y]);
  return (
    <Dehors>
      <div className="menu-liste menu-point" role="menu" ref={ref} style={{ left: (x + decale.x) / zoom, top: (y + decale.y) / zoom }}>
        <div className="menu-titre">{titre}</div>
        {entrees.map((e) => (
          <button key={e.texte} type="button" role="menuitem" onClick={() => { fermer(); e.faire(); }}><span>{e.texte}</span></button>
        ))}
      </div>
    </Dehors>
  );
}

/** Vrai si deux choix désignent les mêmes lignes : cliquer deux fois sur un point le relâche. */
export const memesFiltres = (a: readonly Filtre[], b: readonly Filtre[]): boolean => {
  const cle = (l: readonly Filtre[]) => l.map((f) => `${f.colonne}|${f.pas ?? ''}|${f.tranche ?? ''}|${f.sauf ?? ''}|${f.valeurs.map(cleDe).sort().join()}`).sort().join('\u0000');
  return cle(a) === cle(b);
};

