/** Page des dashboards : leur liste, ou l'un d'eux. */

import { RYTHMES, champsUtiles, lireColonnes, proposer } from '@blocky-db/graphiques';
import type { Dashboard, Graphique, PhotoDeDashboard, Place, ResultatLu, Rythme, Tuile, Variable } from '@blocky-db/graphiques';
import GridLayout, { verticalCompactor } from 'react-grid-layout';
import type { Layout } from 'react-grid-layout';
import { absoluteStrategy } from 'react-grid-layout/core';
import 'react-grid-layout/css/styles.css';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MenusGeneraux } from '../composants/Entete.tsx';
import { Croix, Marque, Plus } from '../composants/Icones.tsx';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { useBases } from '../etat/bases.ts';
import { useCompte } from '../etat/compte.ts';
import {
  ajouterUneTuile, changerLaTuile, chargerLaListe, creerUnDashboard, deplacer, dupliquer, modifier, ouvrirLeDashboard, relire, retablir, revenir, useDashboards,
} from '../etat/dashboards.ts';
import { usePartage } from '../etat/partage.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { aller, useRoute } from '../etat/route.ts';
import { estExemple } from '../etat/sources.ts';
import { Bascule, Case, Choix, Ligne, Texte } from '../graphiques/Formulaire.tsx';
import { Actualiser } from '../graphiques/icones.tsx';
import { Volet } from '../graphiques/Volet.tsx';
import { useTaille } from '../graphiques/VueGraphique.tsx';
import { EXEMPLE } from './exemples.ts';
import { PanneauIa } from './PanneauIa.tsx';
import { ouvrirLIa } from './assistant.ts';
import { ChoisirUneRequete, ReglerUneVariable, RelierLesBases, SupprimerLeDashboard, useNomDeBase } from './Fenetres.tsx';
import { enregistrerLeFichier, importerUnFichier } from './fichier.ts';
import { enregistrerLImage, imprimer } from './image.ts';
import { EnteteDuLien, PartagerLeDashboard } from './Partage.tsx';
import { reconnaitre, requeteDe } from './terrain.ts';
import type { PhotoDeTuile } from './terrain.ts';
import { VueTuile, dessinees } from './Tuile.tsx';
import { BarreDesFiltres, FiltresFiges } from './Variables.tsx';
import { modifierLaRequete } from './editeur.ts';

/** Hauteur d'une case et écart entre deux tuiles, en pixels. */
const CASE = 34;
const ECART = 10;
/** Un téléphone : une seule colonne, qu'on lit de haut en bas sans rien y modifier. */
const TELEPHONE = matchMedia('(width < 700px)');
const suivreLaLargeur = (prevenir: () => void) => {
  TELEPHONE.addEventListener('change', prevenir);
  return () => TELEPHONE.removeEventListener('change', prevenir);
};
const useTelephone = (): boolean => useSyncExternalStore(suivreLaLargeur, () => TELEPHONE.matches);

/** Lignes de la grille dont un texte a besoin dans cette seule colonne. */
const hauteurDuTexte = (texte: string): number => Math.min(14, Math.ceil(((texte.length / 42 + texte.split('\n').length) * 21 + 14) / (CASE + ECART)));

// ------------------------------------------------------------------ en-tête

function Entete() {
  const t = useTextes();
  const { liste } = useDashboards();
  const { route } = useRoute();
  const id = route.page === 'dashboards' ? route.id : null;
  const telephone = useTelephone();
  const autres = (liste ?? []).filter((d) => d.id !== EXEMPLE);
  const nouveau = () => void creerUnDashboard(t.dashboards.sansNom).then((x) => aller({ page: 'dashboards', id: x }));
  const entrees: Entree[] = [
    { texte: t.dashboards.tousLesDashboards, choisie: id === null, faire: () => aller({ page: 'dashboards', id: null }) },
    { genre: 'filet' },
    ...autres.map((d) => ({ texte: d.nom, choisie: d.id === id, faire: () => aller({ page: 'dashboards', id: d.id }) })),
    { texte: t.dashboards.exemple, choisie: id === EXEMPLE, faire: () => aller({ page: 'dashboards', id: EXEMPLE }) },
    ...(telephone ? [] : [
      { genre: 'filet' } as Entree, { texte: `${t.dashboards.nouveau}…`, faire: nouveau }, { texte: `${t.dashboards.importer}…`, faire: () => void importerUnFichier() },
    ]),
  ];
  return (
    <header className="entete">
      <a className="entete-marque" href="/" aria-label={t.dashboards.versEditeur} onClick={(e) => { e.preventDefault(); aller({ page: 'editeur' }); }}>
        <Marque />
        <span>blocky-db</span>
      </a>
      {!telephone && <button type="button" className="bouton" onClick={() => aller({ page: 'editeur' })}>{t.dashboards.editeur}</button>}
      <Menu entrees={entrees}>{t.dashboards.titre}</Menu>
      <span className="pousse" />
      <MenusGeneraux />
    </header>
  );
}

// ------------------------------------------------------------------ liste

function Liste() {
  const t = useTextes().dashboards;
  const { liste } = useDashboards();
  const compte = useCompte((c) => c.compte);
  const telephone = useTelephone();
  const [aSupprimer, setASupprimer] = useState<{ id: string; nom: string } | null>(null);
  const siens = (liste ?? []).filter((d) => d.id !== EXEMPLE);
  const modifie = (liste ?? []).find((d) => d.id === EXEMPLE);
  return (
    <main className="dashboards-liste">
      <h1>{t.titre}</h1>
      <p className="doux">{t.accueil}</p>
      {telephone ? <p>{t.surOrdinateur}</p> : (
        <div className="dashboards-gestes">
          <button type="button" className="bouton fort" onClick={() => void creerUnDashboard(t.sansNom).then((id) => aller({ page: 'dashboards', id }))}><Plus />{t.nouveau}</button>
          <button type="button" className="bouton cadre" onClick={() => void importerUnFichier()}>{t.importer}</button>
        </div>
      )}
      <ul>
        {siens.map((d) => (
          <li key={d.id}>
            <button type="button" onClick={() => aller({ page: 'dashboards', id: d.id })}>{d.nom}</button>
            <button type="button" className="bouton icone" aria-label={t.supprimer(d.nom)} title={t.supprimer(d.nom)} onClick={() => setASupprimer(d)}><Croix /></button>
          </li>
        ))}
        <li><button type="button" onClick={() => aller({ page: 'dashboards', id: EXEMPLE })}>{modifie?.nom ?? t.exemple}<small className="doux">{t.exempleAide}</small></button></li>
      </ul>
      {!compte && <p className="doux">{t.sansCompte}</p>}
      {aSupprimer && <SupprimerLeDashboard {...aSupprimer} fermer={() => setASupprimer(null)} />}
    </main>
  );
}

// ------------------------------------------------------------------ barre du dashboard

export const dateDePhoto = (quand: number, langue: string): string => new Date(quand).toLocaleString(langue, { dateStyle: 'long', timeStyle: 'short' });

function Barre({ demander, photo }: { demander: (f: Fenetre) => void; photo: PhotoDeDashboard | undefined }) {
  const t = useTextes();
  const d = t.dashboards;
  const langue = usePreferences((p) => p.langue);
  const { ouvert, edition, luLe, passe, futur, lecture, ia } = useDashboards();
  const telephone = useTelephone();
  const [nom, setNom] = useState(ouvert!.nom);
  useEffect(() => setNom(ouvert!.nom), [ouvert!.nom]);
  const renommer = () => (nom.trim() ? nom.trim() !== ouvert!.nom && modifier((x) => ({ ...x, nom: nom.trim() })) : setNom(ouvert!.nom));
  const rythmer = (r: Rythme) => modifier((x) => ({ ...x, rythme: r }));
  return (
    <div className="barre-dashboard">
      {edition ? (
        <input className="barre-titre" value={nom} maxLength={120} aria-label={d.nom} onChange={(e) => setNom(e.target.value)} onBlur={renommer} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      ) : (
        <h1 className="barre-titre">{ouvert!.nom}</h1>
      )}
      {edition && (
        <>
          <Menu entrees={[
            { texte: t.graphiques.graphique, aide: d.aides.graphique, faire: () => demander({ genre: 'requete', pour: 'graphique' }) }, { texte: t.graphiques.tableau, aide: d.aides.tableau, faire: () => demander({ genre: 'requete', pour: 'tableau' }) },
            { texte: d.genres.texte!, aide: d.aides.texte, faire: () => { ajouterUneTuile({ genre: 'texte', titre: '', texte: d.texteDepart }); useDashboards.setState({ reglee: useDashboards.getState().ouvert!.tuiles.at(-1)!.id }); } },
            { genre: 'filet' }, { texte: d.variable, aide: d.aides.variable, faire: () => demander({ genre: 'variable', variable: null }) },
          ]}>
            <Plus />{d.ajouter}
          </Menu>
          <button type="button" className="bouton" disabled={passe.length === 0} onClick={revenir}>{t.commun.annuler}</button>
          <button type="button" className="bouton" disabled={futur.length === 0} onClick={retablir}>{t.graphiques.retablir}</button>
        </>
      )}
      <span className="pousse" />
      {photo ? <span className="doux nombre barre-photo">{t.partage.photoDu(dateDePhoto(photo.quand, langue))}</span> : (
        <>
          <span className="doux nombre barre-heure">{d.luA(new Date(luLe).toLocaleTimeString(langue, { hour: '2-digit', minute: '2-digit' }))}</span>
          <button type="button" className="bouton icone" title={d.actualiser} aria-label={d.actualiser} onClick={relire}><Actualiser /></button>
        </>
      )}
      {!lecture && !telephone && (
        <Menu cote="droite" etiquette={d.rythme} entrees={RYTHMES.map((r) => ({ texte: d.rythmes[r]!, choisie: r === ouvert!.rythme, faire: () => rythmer(r) }))}>
          {ouvert!.rythme ? d.rythmesCourts[ouvert!.rythme]! : d.rythme}
        </Menu>
      )}
      {!lecture && !telephone && <button type="button" className="bouton" aria-pressed={ia} onClick={() => (ia ? useDashboards.setState({ ia: false }) : ouvrirLIa())}>{t.panneaux.ia}</button>}
      {!telephone && <button type="button" className="bouton" onClick={() => presenter(true)}>{d.presenter}</button>}
      {!lecture && <button type="button" className="bouton" onClick={() => demander({ genre: 'partage' })}>{t.partage.partager}</button>}
      <Menu cote="droite" etiquette={t.commun.plus} fleche={false} entrees={[
        { texte: t.image.png, faire: () => void enregistrerLImage('png') }, { texte: t.image.svg, faire: () => void enregistrerLImage('svg') }, { texte: d.imprimer, aide: d.imprimerAide, faire: () => void imprimer() },
        { texte: d.enFichier, aide: d.enFichierAide, faire: enregistrerLeFichier },
        ...(!lecture ? [{ genre: 'filet' } as Entree, { texte: d.dupliquer, faire: () => void dupliquer() }, { texte: ouvert!.id === EXEMPLE ? d.exempleANeuf : `${t.commun.supprimer}…`, faire: () => demander({ genre: 'supprimer' }) }] : []),
      ]}>
        ⋯
      </Menu>
      {!lecture && !telephone && <button type="button" className={edition ? 'bouton fort' : 'bouton cadre'} onClick={() => useDashboards.setState({ edition: !edition, reglee: null })}>{edition ? d.terminer : d.modifier}</button>}
    </div>
  );
}

/** Donne tout l'écran au dashboard, ou lui rend ses menus. */
function presenter(oui: boolean): void {
  useDashboards.setState({ presente: oui, ...(oui ? { edition: false, reglee: null } : {}) });
  if (oui) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  else if (document.fullscreenElement) void document.exitFullscreen();
}

// ------------------------------------------------------------------ réglages d'une tuile

function ReglagesDeTuile({ tuile }: { tuile: Tuile }) {
  const t = useTextes();
  const langue = usePreferences((p) => p.langue);
  const d = t.dashboards;
  const nommer = useNomDeBase();
  const { valeurs, fraicheur, ouvert } = useDashboards();
  const { bases, connexions } = useBases();
  // Une requête ne change pas de moteur : on ne propose que les bases qui parlent le même SQL
  const memesBases = [...new Set([tuile.source!, ...(tuile.dialecte === 'postgres' ? connexions.map((c) => `pg:${c.id}`) : [`exemple:${langue}`, ...bases.map((b) => `base:${b.id}`)])])];
  const [lu, setLu] = useState<ResultatLu | null>(null);
  const sql = requeteDe(tuile, valeurs);
  // Les propositions ont besoin de quelques lignes : les colonnes gardées n'en disent pas assez
  useEffect(() => {
    if (!sql || !tuile.source) return;
    let vivant = true;
    void reconnaitre(tuile.source, sql, String(fraicheur)).then((r) => vivant && setLu(r.lu), () => undefined);
    return () => void (vivant = false);
  }, [tuile.id, sql, tuile.source]);
  const colonnes = useMemo(() => (lu ? lireColonnes(lu) : []), [lu]);
  const propositions = useMemo(() => (lu ? proposer(lu, colonnes) : []), [lu, colonnes]);
  const poser = (g: Graphique) => changerLaTuile(tuile.id, { graphique: champsUtiles(g) });
  return (
    <aside className="reglages-tuile">
      <div className="reglages-tete">
        <b>{d.reglagesTuile}</b>
        <button type="button" className="bouton icone" aria-label={t.commun.fermer} title={t.commun.fermer} onClick={() => useDashboards.setState({ reglee: null })}><Croix /></button>
      </div>
      <div className="volet-groupe reglages-communs">
        <Texte nom={t.graphiques.titre} valeur={tuile.titre} changer={(titre) => changerLaTuile(tuile.id, { titre })} />
        {tuile.genre === 'texte' ? (
          <Ligne nom={d.contenu} large><textarea key={tuile.id} className="champ" rows={9} maxLength={10_000} defaultValue={tuile.texte ?? ''} onBlur={(e) => e.target.value !== tuile.texte && changerLaTuile(tuile.id, { texte: e.target.value })} /></Ligne>
        ) : (
          <>
            <Ligne nom={d.montrer}>
              <Bascule
                nom={d.montrer} valeur={tuile.genre} choix={[['graphique', t.graphiques.graphique], ['tableau', t.graphiques.tableau]]}
                changer={(genre) => {
                  const graphique = tuile.graphique ?? propositions[0];
                  if (genre === 'tableau' || graphique) changerLaTuile(tuile.id, { genre, ...(genre === 'graphique' ? { graphique: graphique! } : {}) });
                }}
              />
            </Ligne>
            <Choix nom={d.base} valeur={tuile.source!} choix={memesBases.map((s) => [s, nommer(s)] as const)} changer={(source) => changerLaTuile(tuile.id, { source, colonnes: [] })} />
            <Case nom={d.fixe} valeur={tuile.fixe ?? false} changer={(fixe) => changerLaTuile(tuile.id, { fixe })} aide={d.fixeAide} />
            <button type="button" className="bouton cadre" onClick={() => void modifierLaRequete(ouvert!.id, tuile)}>{d.modifierRequete}</button>
          </>
        )}
        {tuile.genre === 'texte' && <p className="doux volet-note">{d.texteAide}</p>}
      </div>
      {tuile.genre === 'graphique' && tuile.graphique && colonnes.length > 0 && (
        <Volet
          g={tuile.graphique} colonnes={colonnes} propositions={propositions} teintes={[]} poser={poser}
          revenir={useDashboards.getState().passe.length ? revenir : undefined} retablir={useDashboards.getState().futur.length ? retablir : undefined}
        />
      )}
    </aside>
  );
}

// ------------------------------------------------------------------ grille

/** Ce qu'une tuile reçue par un lien a le droit de montrer. undefined : elle lit sa base, comme d'habitude. */
function photoPour(t: Tuile, photo: PhotoDeDashboard | undefined, recu: boolean): PhotoDeTuile | undefined {
  if (!recu || t.genre === 'texte') return undefined;
  if (photo) return photo.tuiles[t.id] ?? (estExemple(t.source ?? '') ? undefined : 'vide');
  return estExemple(t.source ?? '') ? undefined : 'privee';
}

function Grille({ d, photo, recu }: { d: Dashboard; photo: PhotoDeDashboard | undefined; recu: boolean }) {
  const { edition, lecture } = useDashboards();
  const zoom = usePreferences((p) => p.zoom);
  const cadre = useRef<HTMLDivElement>(null);
  const taille = useTaille(cadre);
  const [grande, setGrande] = useState<string | null>(null);
  const telephone = useTelephone();
  const layout = useMemo((): Layout => {
    if (!telephone) return d.tuiles.map((t) => ({ i: t.id, x: t.place.x, y: t.place.y, w: t.place.l, h: t.place.h, minW: 2, minH: t.genre === 'texte' ? 1 : 3 }));
    let y = 0;
    return [...d.tuiles].sort((a, b) => a.place.y - b.place.y || a.place.x - b.place.x).map((t) => {
      const h = t.genre === 'texte' ? hauteurDuTexte(t.texte ?? '') : t.graphique?.type === 'chiffre' || t.graphique?.type === 'jauge' ? 5 : Math.min(Math.max(t.place.h, 7), 11);
      const place = { i: t.id, x: 0, y, w: 12, h };
      y += h;
      return place;
    });
  }, [d.tuiles, telephone]);
  const noter = useCallback((l: Layout) => deplacer(new Map(l.map((p): [string, Place] => [p.i, { x: p.x, y: p.y, l: p.w, h: p.h }]))), []);
  const modifiable = edition && !lecture && !telephone;
  const agrandie = d.tuiles.find((t) => t.id === grande);
  useEffect(() => {
    if (!agrandie) return;
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && setGrande(null);
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, [agrandie]);
  return (
    <div className="grille" ref={cadre} data-edition={modifiable}>
      {taille && taille.l > 50 && (
        <GridLayout
          width={taille.l} layout={layout} gridConfig={{ cols: 12, rowHeight: CASE * zoom, margin: [ECART * zoom, ECART * zoom], containerPadding: [0, 0] }} compactor={verticalCompactor}
          // Un cadre déplacé par `transform` retiendrait les menus et les fenêtres de ses tuiles
          positionStrategy={absoluteStrategy}
          dragConfig={{ enabled: modifiable, handle: '.tuile-tete', cancel: '.tuile-actions' }} resizeConfig={{ enabled: modifiable, handles: ['se'] }}
          onDragStop={noter} onResizeStop={noter}
        >
          {d.tuiles.map((t) => <div key={t.id}><VueTuile tuile={t} photo={photoPour(t, photo, recu)} aLire={telephone} agrandir={t.genre === 'texte' ? undefined : () => setGrande(t.id)} /></div>)}
        </GridLayout>
      )}
      {agrandie && (
        <div className="tuile-grande" role="dialog" aria-label={agrandie.titre}>
          <VueTuile tuile={agrandie} photo={photoPour(agrandie, photo, recu)} grande />
          <button type="button" className="bouton icone tuile-fermer" onClick={() => setGrande(null)}><Croix /><Fermer /></button>
        </div>
      )}
    </div>
  );
}

const Fermer = () => <span className="cache">{useTextes().commun.fermer}</span>;

type Fenetre = { genre: 'requete'; pour: 'graphique' | 'tableau' } | { genre: 'variable'; variable: Variable | null } | { genre: 'supprimer' } | { genre: 'partage' };

/** `recu` : le dashboard vient d'un lien, avec ou sans la photo de ses données. */
function VueDashboard({ photo, recu = false }: { photo?: PhotoDeDashboard | undefined; recu?: boolean }) {
  const textes = useTextes();
  const t = textes.dashboards;
  const compte = useCompte((c) => c.compte);
  const { ouvert, etat, reglee, edition, presente, ia } = useDashboards();
  const [fenetre, setFenetre] = useState<Fenetre | null>(null);
  const fermer = () => setFenetre(null);

  const nom = ouvert?.nom;
  useEffect(() => {
    if (nom) document.title = `${nom} · blocky-db`;
    return () => void (document.title = 'blocky-db');
  }, [nom]);

  // Une page cachée n'a pas à interroger la base toutes les minutes
  const rythme = ouvert?.rythme ?? 0;
  useEffect(() => {
    if (!rythme || photo) return;
    const m = setInterval(() => document.visibilityState === 'visible' && relire(), rythme * 60_000);
    return () => clearInterval(m);
  }, [rythme, photo]);
  useEffect(() => {
    if (!presente) return;
    const sortie = () => document.fullscreenElement || useDashboards.setState({ presente: false });
    // Le plein écran a pu être refusé : Échap doit quand même rendre les menus
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.tuile-grande') && presenter(false);
    document.addEventListener('fullscreenchange', sortie);
    document.addEventListener('keydown', touche);
    return () => {
      document.removeEventListener('fullscreenchange', sortie);
      document.removeEventListener('keydown', touche);
    };
  }, [presente]);

  const telephone = useTelephone();
  useEffect(() => {
    if (telephone && edition) useDashboards.setState({ edition: false, reglee: null });
  }, [telephone, edition]);
  // Une tuile qu'on règle doit se voir, une fois la grille remise en place
  useEffect(() => {
    if (!reglee) return;
    const m = setTimeout(() => dessinees.get(reglee)?.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 260);
    return () => clearTimeout(m);
  }, [reglee]);

  if (etat === 'absent' || etat === 'erreur') {
    return (
      <main className="dashboards-vide">
        <p>{etat === 'erreur' ? t.illisible : compte ? t.absent : t.absentSansCompte}</p>
        {etat === 'absent' && !compte && <button type="button" className="bouton fort" onClick={() => useCompte.getState().ouvrir({ genre: 'connexion' })}>{textes.compte.connexion}</button>}
        <button type="button" className="bouton cadre" onClick={() => aller({ page: 'dashboards', id: null })}>{t.tousLesDashboards}</button>
      </main>
    );
  }
  if (!ouvert) return <main className="dashboards-vide" />;
  const tuile = ouvert.tuiles.find((x) => x.id === reglee);
  return (
    <main className="dashboard" data-presente={presente}>
      {presente ? (
        <div className="barre-presentation"><h1>{ouvert.nom}</h1><button type="button" className="bouton" onClick={() => presenter(false)}>{t.quitter}</button></div>
      ) : <Barre demander={setFenetre} photo={photo} />}
      {photo ? <FiltresFiges /> : <BarreDesFiltres regler={edition ? (variable) => setFenetre({ genre: 'variable', variable }) : undefined} />}
      <div className="dashboard-corps">
        <div className="dashboard-place">
          {ouvert.tuiles.length === 0 ? (
            <div className="dashboards-vide">
              <p>{t.vide}</p>
              {edition && (
                <span className="dashboards-gestes">
                  <button type="button" className="bouton fort" onClick={() => setFenetre({ genre: 'requete', pour: 'graphique' })}><Plus />{t.ajouterGraphique}</button>
                  <button type="button" className="bouton cadre" onClick={() => ouvrirLIa(true)}>{t.composerIa}</button>
                </span>
              )}
            </div>
          ) : <Grille d={ouvert} photo={photo} recu={recu} />}
        </div>
        {tuile && edition ? <ReglagesDeTuile key={tuile.id} tuile={tuile} /> : ia && !recu && !presente && !telephone && <PanneauIa key={ouvert.id} />}
      </div>
      {fenetre?.genre === 'requete' && <ChoisirUneRequete genre={fenetre.pour} fermer={fermer} />}
      {fenetre?.genre === 'variable' && <ReglerUneVariable variable={fenetre.variable} fermer={fermer} />}
      {fenetre?.genre === 'supprimer' && <SupprimerLeDashboard id={ouvert.id} nom={ouvert.nom} fermer={fermer} />}
      {fenetre?.genre === 'partage' && <PartagerLeDashboard fermer={fermer} />}
    </main>
  );
}

export default function PageDashboards() {
  const { route } = useRoute();
  const lien = usePartage((p) => (route.page === 'partage' ? p.dashboard : null));
  const { pret, compte } = useCompte();
  const langue = usePreferences((p) => p.langue);
  const { presente, aRelier } = useDashboards();
  const id = route.page === 'dashboards' ? route.id : null;
  useEffect(() => {
    if (pret) void chargerLaListe();
  }, [pret, compte?.email]);
  useEffect(() => {
    if (compte) void useBases.getState().charger();
  }, [compte?.email]);
  // L'exemple existe dans les deux langues
  useEffect(() => {
    if (!pret || !id) return;
    if (id === EXEMPLE && useDashboards.getState().ouvert?.quand === 0) useDashboards.setState({ ouvert: null });
    void ouvrirLeDashboard(id);
  }, [pret, id, langue]);
  return (
    <div className="page-dashboards" data-presente={presente}>
      {lien ? !presente && <EnteteDuLien /> : !presente && <Entete />}
      {lien ? <VueDashboard photo={lien.photo} recu /> : id ? <VueDashboard /> : <Liste />}
      {aRelier && <RelierLesBases d={aRelier} fermer={() => useDashboards.setState({ aRelier: null })} />}
    </div>
  );
}
