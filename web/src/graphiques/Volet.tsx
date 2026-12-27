/** Réglages d'un graphique : un formulaire pour aller vite, ou trois onglets pour tout régler. */

import {
  CALCULS, EMPLACEMENTS, FAMILLES, LIGNE, METHODES, PERIODES, STYLES_NOMBRE, champsDe, colonneDe, premierChamp, sortiesDe,
} from '@blocky-db/graphiques';
import type { Axe, Calcul, ColonneLue, Emplacement, Famille, Format, FormatNombre, GenreRepere, Graphique, Limite, Pas, Repere, Type } from '@blocky-db/graphiques';
import { useEffect, useRef, useState } from 'react';
import { Chevron, Croix } from '../composants/Icones.tsx';
import { Menu } from '../composants/Menu.tsx';
import { create } from 'zustand';
import { ecrireLocal, lireLocal, useTextes } from '../etat/preferences.ts';
import { OngletChamps, useNomDeRole } from './Champs.tsx';
import { Bascule, Case, Choix, Ligne, Nombre, Texte } from './Formulaire.tsx';
import { IconeType } from './icones.tsx';
import { lireCouleurs } from './palette.ts';
import { avecFormat, avecReperes, avecType, convient, modifierChamp, peutReunir, poserChamp, preparer, retirerChamp } from './reglages.ts';

export interface PropsVolet {
  g: Graphique;
  colonnes: readonly ColonneLue[];
  poser: (g: Graphique) => void;
  propositions: readonly Graphique[];
  /** Séries dessinées et leur couleur. */
  teintes: readonly { nom: string; couleur: string }[];
  revenir?: (() => void) | undefined;
  retablir?: (() => void) | undefined;
  /** Oublie les réglages et revient à ce que le site propose. */
  repartir?: (() => void) | undefined;
  /** Requête que le graphique envoie à la base. */
  sql?: string | undefined;
  /** Remplace la requête par celle du graphique, regroupement compris. */
  ecrire?: (() => void) | undefined;
}

type Mode = 'simple' | 'avance';
type Onglet = 'champs' | 'format' | 'analyse';

/** Choix retenus d'un graphique à l'autre. */
export const useVolet = create<{ mode: Mode; onglet: Onglet; changer: (c: { mode?: Mode; onglet?: Onglet }) => void }>((set) => ({
  mode: lireLocal('volet-graphique') === 'avance' ? 'avance' : 'simple',
  onglet: 'champs',
  changer: (c) => {
    if (c.mode) ecrireLocal('volet-graphique', c.mode === 'simple' ? null : c.mode);
    set(c);
  },
}));

// ------------------------------------------------------------------ choix du type

function ChoixDuType({ g, colonnes, poser, propositions }: PropsVolet) {
  const t = useTextes().graphiques;
  const [ouvert, setOuvert] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => cadre.current?.contains(e.target as Node) || setOuvert(false);
    document.addEventListener('pointerdown', dehors, true);
    return () => document.removeEventListener('pointerdown', dehors, true);
  }, [ouvert]);
  // Une proposition vient avec ses champs ; un autre type garde ceux qu'on a déjà choisis
  const prendre = (type: Type) => {
    setOuvert(false);
    if (type !== g.type) poser(avecType(g, type, colonnes));
  };
  const proposes = [...new Map(propositions.map((p) => [p.type, p])).values()].slice(0, 7);
  return (
    <div className="types" ref={cadre} onKeyDown={(e) => e.key === 'Escape' && ouvert && (e.stopPropagation(), setOuvert(false))}>
      {proposes.length > 1 && (
        <div className="types-proposes" role="group" aria-label={t.proposes}>
          {proposes.map((p) => (
            <button key={p.type} type="button" aria-pressed={p.type === g.type} title={t.types[p.type]} aria-label={t.types[p.type]} onClick={() => p.type !== g.type && poser(p)}><IconeType type={p.type} /></button>
          ))}
        </div>
      )}
      <button type="button" className="types-actuel" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        <IconeType type={g.type} />
        <span>{t.types[g.type]}</span>
        <Chevron />
      </button>
      {ouvert && (
        <div className="types-tous">
          {(Object.keys(FAMILLES) as Famille[]).map((f) => (
            <div key={f} role="group" aria-label={t.familles[f]}>
              <div className="menu-titre">{t.familles[f]}</div>
              <div className="types-grille">
                {FAMILLES[f].map((type) => (
                  <button key={type} type="button" aria-pressed={type === g.type} onClick={() => prendre(type)}><IconeType type={type} /><span>{t.types[type]}</span></button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ tri et limite

const TRI_AUTO = 'auto';

function Ordre({ g, colonnes, poser }: Pick<PropsVolet, 'g' | 'colonnes' | 'poser'>) {
  const t = useTextes().graphiques;
  const x = sortiesDe(g, colonnes).dimensions.find((d) => d.role === 'x');
  const triable = x && ['barres', 'lignes', 'aires', 'secteurs', 'radar', 'chaleur', 'entonnoir', 'boites', 'chandeliers'].includes(g.type);
  const limitable = x && ['barres', 'lignes', 'aires', 'secteurs', 'treemap', 'entonnoir', 'chaleur', 'radar', 'sankey', 'reseau'].includes(g.type);
  if (!triable && !limitable) return null;
  const temps = x.genre === 'date' || x.genre === 'nombre';
  const tri = g.tri ? `${g.tri.par}:${g.tri.sens}` : TRI_AUTO;
  const { tri: _, ...sansTri } = g;
  const { limite: _l, ...sansLimite } = g;
  const limiter = (l: Partial<Limite>) => poser({ ...g, limite: { n: 10, garder: temps ? 'dernieres' : 'grandes', autres: false, ...g.limite, ...l } });
  return (
    <>
      {triable && (
        <Choix
          nom={t.trier} valeur={tri}
          choix={[
            [TRI_AUTO, t.tris.auto], ['y:desc', t.tris.yDesc], ['y:asc', t.tris.yAsc], ['x:asc', temps ? t.tris.xAscTemps : t.tris.xAsc], ['x:desc', temps ? t.tris.xDescTemps : t.tris.xDesc], ['requete:asc', t.tris.requete],
          ]}
          changer={(v) => {
            const [par, sens] = v.split(':') as ['x' | 'y' | 'requete', 'asc' | 'desc'];
            poser(v === TRI_AUTO ? sansTri : { ...g, tri: { par, sens } });
          }}
        />
      )}
      {limitable && (
        <>
          <Choix
            nom={t.garder} valeur={g.limite?.garder ?? 'tout'}
            choix={[['tout', t.gardes.tout], ['grandes', t.gardes.grandes], ['petites', t.gardes.petites], ['premieres', t.gardes.premieres], ['dernieres', t.gardes.dernieres]]}
            changer={(v) => (v === 'tout' ? poser(sansLimite) : limiter({ garder: v as Limite['garder'] }))}
          />
          {g.limite && (
            <>
              <Nombre nom={t.combien} valeur={g.limite.n} min={1} max={1000} entier changer={(n) => limiter({ n: n ?? 10 })} />
              <Case nom={t.reunir} valeur={g.limite.autres} changer={(autres) => limiter({ autres })} {...(peutReunir(g) ? {} : { aide: t.reunirAide })} />
            </>
          )}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ mode simple

const AUCUNE = '\u0000';
/** Un champ simple ne montre pas tout : ces emplacements attendent le mode avancé. */
const RARES = new Set(['multiples', 'infobulle', 'detail']);

function ChampSimple({ g, colonnes, poser, e, rang }: Pick<PropsVolet, 'g' | 'colonnes' | 'poser'> & { e: Emplacement; rang: number }) {
  const t = useTextes().graphiques;
  const nom = useNomDeRole(g)(e.role);
  const champ = champsDe(g, e.role)[rang];
  const c = champ && colonneDe(colonnes, champ.colonne);
  const possibles = colonnes.filter((k) => convient(e, { colonne: k.nom }, colonnes));
  const ordre = e.max > 1 && e.max === e.min ? t.chandelier[rang] : undefined;
  const mesure = e.accepte === 'mesure' && champ && champ.colonne !== LIGNE;
  return (
    <>
      <Choix
        nom={ordre ?? (rang > 0 ? t.encore : nom)} valeur={champ?.colonne ?? AUCUNE}
        choix={[
          ...(champ && (e.min > rang) ? [] : [[AUCUNE, e.min > rang ? t.choisirColonne : t.sansColonneChoisie] as const]), ...(e.accepte === 'mesure' ? [[LIGNE, t.lignes] as const] : []),
          ...possibles.map((k) => [k.nom, k.nom] as const), ...(champ && !c && champ.colonne !== LIGNE ? [[champ.colonne, champ.colonne] as const] : []),
        ]}
        changer={(v) => poser(v === AUCUNE ? retirerChamp(g, e.role, rang) : poserChamp(g, e.role, preparer(g, e, v, colonnes), rang))}
      />
      {mesure && g.type !== 'boites' && (
        <Choix
          nom={t.calcul} valeur={champ.calcul ?? 'telquel'} choix={[...(c?.genre === 'nombre' || !c ? [['telquel', t.telQuel] as const] : []), ...(c?.genre === 'nombre' || !c ? CALCULS : (['compte', 'distincts'] as const)).map((k) => [k, t.calculs[k]!] as const)]}
          changer={(v) => poser(modifierChamp(g, e.role, rang, { calcul: v === 'telquel' ? undefined : (v as Calcul) }))}
        />
      )}
      {champ && c?.genre === 'date' && e.accepte !== 'nombre' && g.type !== 'calendrier' && (
        <Choix
          nom={t.regrouper} valeur={champ.pas ?? 'telquel'}
          choix={[['telquel', t.dateTelleQuelle], ...PERIODES.filter((p) => c.forme === 'instant' || (p !== 'heure' && p !== 'minute')).map((p) => [p, t.pas[p]!] as const), ['jour_semaine', t.pas.jour_semaine!], ...(c.forme === 'instant' ? [['heure_jour', t.pas.heure_jour!] as const] : [])]}
          changer={(v) => poser(modifierChamp(g, e.role, rang, { pas: v === 'telquel' ? undefined : (v as Pas) }))}
        />
      )}
    </>
  );
}

function Simple(p: PropsVolet) {
  const { g, colonnes, poser } = p;
  const t = useTextes().graphiques;
  return (
    <div className="volet-corps">
      <ChoixDuType {...p} />
      {EMPLACEMENTS[g.type].filter((e) => !RARES.has(e.role)).map((e) => {
        const poses = champsDe(g, e.role).length;
        const montres = Math.min(e.max, Math.max(e.min, poses, 1));
        return (
          <div key={e.role} className="volet-groupe">
            {Array.from({ length: montres }, (_, rang) => <ChampSimple key={rang} g={g} colonnes={colonnes} poser={poser} e={e} rang={rang} />)}
            {e.role === 'y' && e.max > e.min && poses > 0 && poses < e.max && (
              <button
                type="button" className="lien volet-plus"
                onClick={() => {
                  const libre = colonnes.find((c) => c.genre === 'nombre' && !champsDe(g, 'y').some((y) => y.colonne === c.nom));
                  poser(poserChamp(g, 'y', preparer(g, e, libre?.nom ?? LIGNE, colonnes)));
                }}
              >
                {t.ajouterValeur}
              </button>
            )}
          </div>
        );
      })}
      <div className="volet-groupe">
        <Ordre g={g} colonnes={colonnes} poser={poser} />
        <Texte nom={t.titre} valeur={g.format?.titre ?? ''} changer={(titre) => poser(avecFormat(g, { titre }))} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ mise en forme

const CARTESIENS: ReadonlySet<Type> = new Set(['barres', 'lignes', 'aires', 'nuage', 'bulles', 'histogramme', 'boites', 'chandeliers']);
const AVEC_LEGENDE: ReadonlySet<Type> = new Set(['barres', 'lignes', 'aires', 'secteurs', 'nuage', 'bulles', 'radar', 'histogramme', 'points']);
const AVEC_ETIQUETTES: ReadonlySet<Type> = new Set(['barres', 'lignes', 'aires', 'secteurs', 'nuage', 'bulles', 'chaleur', 'reseau']);
const UNE_TEINTE: ReadonlySet<Type> = new Set(['chaleur', 'calendrier', 'pays', 'entonnoir', 'jauge', 'boites', 'chiffre', 'reseau', 'histogramme']);

function Partie({ titre, children, ouverte = false }: { titre: string; children: React.ReactNode; ouverte?: boolean }) {
  return (
    <details className="partie" open={ouverte}>
      <summary><Chevron />{titre}</summary>
      <div>{children}</div>
    </details>
  );
}

function ReglageAxe({ a, changer, valeurs }: { a: Axe | undefined; changer: (a: Axe | undefined) => void; valeurs: boolean }) {
  const t = useTextes().graphiques.format;
  const avec = (c: { [K in keyof Axe]?: Axe[K] | undefined }) => {
    const suite = Object.fromEntries(Object.entries({ ...a, ...c }).filter(([, v]) => v !== undefined && v !== '' && v !== false)) as Axe;
    changer(Object.keys(suite).length ? suite : undefined);
  };
  return (
    <>
      <Texte nom={t.titreAxe} valeur={a?.titre ?? ''} invite={t.auto} changer={(titre) => avec({ titre: titre || undefined })} />
      {valeurs && (
        <>
          <Nombre nom={t.min} valeur={a?.min} invite={t.auto} changer={(min) => avec({ min })} />
          <Nombre nom={t.max} valeur={a?.max} invite={t.auto} changer={(max) => avec({ max })} />
          <Case nom={t.log} valeur={a?.log ?? false} changer={(log) => avec({ log })} />
          <Case nom={t.grille} valeur={!a?.sansGrille} changer={(v) => avec({ sansGrille: !v })} />
        </>
      )}
      <Case nom={t.inverse} valeur={a?.inverse ?? false} changer={(inverse) => avec({ inverse })} />
      <Case nom={t.montrerAxe} valeur={!a?.cache} changer={(v) => avec({ cache: !v })} />
    </>
  );
}

function ReglageNombre({ f, changer }: { f: FormatNombre | undefined; changer: (f: FormatNombre | undefined) => void }) {
  const t = useTextes().graphiques.format;
  const avec = (c: { [K in keyof FormatNombre]?: FormatNombre[K] | undefined }) => {
    const suite = Object.fromEntries(Object.entries({ ...f, ...c }).filter(([, v]) => v !== undefined && v !== '' && v !== 'auto')) as FormatNombre;
    changer(Object.keys(suite).length ? suite : undefined);
  };
  return (
    <>
      <Choix nom={t.style} valeur={f?.style ?? 'auto'} choix={STYLES_NOMBRE.map((s) => [s, t.styles[s]!] as const)} changer={(style) => avec({ style })} />
      {f?.style === 'monnaie' && <Texte nom={t.devise} valeur={f.devise ?? 'EUR'} max={3} changer={(d) => avec({ devise: /^[a-z]{3}$/i.test(d) ? d.toUpperCase() : undefined })} />}
      {f?.style !== 'duree' && f?.style !== 'entier' && <Nombre nom={t.decimales} valeur={f?.decimales} invite={t.auto} min={0} max={10} entier changer={(decimales) => avec({ decimales })} />}
      <Texte nom={t.avant} valeur={f?.avant ?? ''} max={20} changer={(avant) => avec({ avant })} />
      <Texte nom={t.apres} valeur={f?.apres ?? ''} max={20} changer={(apres) => avec({ apres })} />
    </>
  );
}

function Teintes({ actuelle, choisir, nom }: { actuelle: string; choisir: (c: string | undefined) => void; nom: string }) {
  const t = useTextes().graphiques.format;
  const palette = lireCouleurs().series;
  return (
    <div className="teinte">
      <span title={nom}>{nom}</span>
      <div role="radiogroup" aria-label={nom}>
        {palette.map((c, k) => <button key={c} type="button" role="radio" aria-checked={c.toLowerCase() === actuelle.toLowerCase()} aria-label={t.couleur(k + 1)} style={{ background: c }} onClick={() => choisir(c)} />)}
        <input type="color" value={actuelle} title={t.autreCouleur} aria-label={t.autreCouleur} onChange={(e) => choisir(e.target.value)} />
        <button type="button" className="bouton icone" title={t.couleurAuto} aria-label={t.couleurAuto} onClick={() => choisir(undefined)}><Croix /></button>
      </div>
    </div>
  );
}

function OngletFormat({ g, colonnes, poser, teintes }: PropsVolet) {
  const textes = useTextes().graphiques;
  const t = textes.format;
  const f = g.format ?? {};
  const mettre = (c: { [K in keyof Format]?: Format[K] | undefined }) => poser(avecFormat(g, c));
  const { type } = g;
  const { dimensions, mesures } = sortiesDe(g, colonnes);
  const courbes = type === 'barres' || type === 'lignes' || type === 'aires';
  const droite = courbes && mesures.some((m) => m.champ.droite);
  const plusieurs = dimensions.some((d) => d.role === 'serie') || champsDe(g, 'y').length > 1;
  const colorables = UNE_TEINTE.has(type) && teintes.length <= 1 ? [] : teintes.slice(0, 24);
  return (
    <div className="volet-corps">
      <Partie titre={t.titres} ouverte>
        <Texte nom={textes.titre} valeur={f.titre ?? ''} changer={(titre) => mettre({ titre })} />
        <Texte nom={t.sousTitre} valeur={f.sousTitre ?? ''} max={400} changer={(sousTitre) => mettre({ sousTitre })} />
      </Partie>
      {(courbes || type === 'secteurs' || type === 'histogramme' || type === 'jauge' || type === 'chiffre' || type === 'boites' || type === 'points') && (
        <Partie titre={textes.types[type]!} ouverte>
          {(type === 'barres' || type === 'boites') && <Choix nom={t.sens} valeur={f.couche === undefined ? 'auto' : f.couche ? 'couche' : 'debout'} choix={[['auto', t.auto], ['debout', t.debout], ['couche', t.couche]]} changer={(v) => mettre({ couche: v === 'auto' ? undefined : v === 'couche' })} />}
          {courbes && plusieurs && <Choix nom={t.empilement} valeur={f.empilement ?? (type === 'aires' ? 'empile' : 'cote')} choix={[['cote', t.empilements.cote], ['empile', t.empilements.empile], ['pourcent', t.empilements.pourcent]]} changer={(empilement) => mettre({ empilement })} />}
          {type !== 'barres' && courbes && (
            <>
              <Choix nom={t.courbe} valeur={f.courbe ?? 'droite'} choix={[['droite', t.courbes.droite], ['lisse', t.courbes.lisse], ['escalier', t.courbes.escalier]]} changer={(courbe) => mettre({ courbe })} />
              <Choix nom={t.marques} valeur={f.marques === undefined ? 'auto' : f.marques ? 'oui' : 'non'} choix={[['auto', t.auto], ['oui', textes.oui], ['non', textes.non]]} changer={(v) => mettre({ marques: v === 'auto' ? undefined : v === 'oui' })} />
              <Choix nom={t.manques} valeur={f.manques ?? 'auto'} choix={[['auto', t.auto], ['zero', t.manquesChoix.zero], ['trou', t.manquesChoix.trou], ['relie', t.manquesChoix.relie]]} changer={(manques) => mettre({ manques })} />
            </>
          )}
          {type === 'secteurs' && <Case nom={t.anneau} valeur={f.anneau ?? false} changer={(anneau) => mettre({ anneau: anneau || undefined })} />}
          {type === 'histogramme' && <Nombre nom={t.classes} valeur={f.classes} invite={t.auto} min={2} max={200} entier changer={(classes) => mettre({ classes })} />}
          {type === 'jauge' && (
            <>
              <Nombre nom={t.min} valeur={f.de} invite="0" changer={(de) => mettre({ de })} />
              <Nombre nom={t.max} valeur={f.a} invite={t.auto} changer={(a) => mettre({ a })} />
            </>
          )}
          {(type === 'jauge' || type === 'chiffre') && <Nombre nom={textes.objectif} valeur={f.objectif} changer={(objectif) => mettre({ objectif })} />}
          {type === 'chiffre' && <Choix nom={t.hausse} valeur={f.hausse ?? 'bonne'} choix={[['bonne', t.hausses.bonne], ['mauvaise', t.hausses.mauvaise], ['neutre', t.hausses.neutre]]} changer={(hausse) => mettre({ hausse })} />}
          {type === 'points' && <Choix nom={t.fond} valeur={f.fond ?? 'rues'} choix={[['rues', t.fonds.rues], ['contours', t.fonds.contours]]} changer={(fond) => mettre({ fond })} />}
          {type === 'points' && f.fond !== 'contours' && <p className="doux volet-note">{t.fondAide}</p>}
        </Partie>
      )}
      {AVEC_LEGENDE.has(type) && (
        <Partie titre={t.legende}>
          <Choix nom={t.place} valeur={f.legende ?? 'auto'} choix={(['auto', 'haut', 'bas', 'gauche', 'droite', 'sans'] as const).map((v) => [v, t.places[v]] as const)} changer={(legende) => mettre({ legende })} />
        </Partie>
      )}
      {(colorables.length > 0 || UNE_TEINTE.has(type)) && (
        <Partie titre={t.couleurs}>
          {UNE_TEINTE.has(type) && <Teintes nom={t.teinte} actuelle={lireCouleurs().series[f.teinte ?? 0]!} choisir={(c) => mettre({ teinte: c === undefined ? undefined : Math.max(0, lireCouleurs().series.indexOf(c)) || undefined })} />}
          {colorables.map(({ nom, couleur }) => (
            <Teintes
              key={nom} nom={nom} actuelle={f.couleurs?.[nom] ?? couleur}
              choisir={(c) => {
                const { [nom]: _, ...autres } = f.couleurs ?? {};
                mettre({ couleurs: c === undefined ? autres : { ...autres, [nom]: c } });
              }}
            />
          ))}
        </Partie>
      )}
      <Partie titre={t.valeurs}>
        <ReglageNombre f={f.valeurs} changer={(valeurs) => mettre({ valeurs })} />
        {AVEC_ETIQUETTES.has(type) && <Choix nom={t.etiquettes} valeur={f.etiquettes ?? 'auto'} choix={[['auto', t.auto], ['toutes', t.etiquettesChoix.toutes], ['sans', t.etiquettesChoix.sans]]} changer={(etiquettes) => mettre({ etiquettes })} />}
        {dimensions.some((d) => d.genre === 'date') && <Choix nom={t.dates} valeur={f.dates ?? 'auto'} choix={[['auto', t.auto], ['courtes', t.datesChoix.courtes], ['longues', t.datesChoix.longues], ['iso', t.datesChoix.iso]]} changer={(dates) => mettre({ dates })} />}
      </Partie>
      {(CARTESIENS.has(type) || type === 'chaleur') && (
        <>
          <Partie titre={t.axeX}><ReglageAxe a={f.axeX} changer={(axeX) => mettre({ axeX })} valeurs={['nuage', 'bulles', 'histogramme'].includes(type)} /></Partie>
          <Partie titre={t.axeY}><ReglageAxe a={f.axeY} changer={(axeY) => mettre({ axeY })} valeurs={type !== 'chaleur'} /></Partie>
        </>
      )}
      {droite && (
        <Partie titre={t.axeDroite}>
          <p className="doux volet-note">{t.axeDroiteAide}</p>
          <ReglageAxe a={f.axeDroite} changer={(axeDroite) => mettre({ axeDroite })} valeurs />
          <ReglageNombre f={f.valeursDroite} changer={(valeursDroite) => mettre({ valeursDroite })} />
        </Partie>
      )}
      {premierChamp(g, 'multiples') && EMPLACEMENTS[type].some((e) => e.role === 'multiples') && (
        <Partie titre={textes.rolesCommuns.multiples!}>
          <Nombre nom={t.parRangee} valeur={f.parRangee} invite={t.auto} min={1} max={8} entier changer={(parRangee) => mettre({ parRangee })} />
          <Case nom={t.echellesLibres} valeur={f.echellesLibres ?? false} changer={(v) => mettre({ echellesLibres: v || undefined })} aide={t.echellesLibresAide} />
        </Partie>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ analyse

const ANALYSABLES: ReadonlySet<Type> = new Set(['barres', 'lignes', 'aires', 'nuage', 'bulles']);
const NOUVEAUX: Record<GenreRepere, Repere> = {
  valeur: { genre: 'valeur', valeur: 0 }, bande: { genre: 'bande', de: 0, a: 0 }, moyenne: { genre: 'moyenne' }, mediane: { genre: 'mediane' }, min: { genre: 'min' }, max: { genre: 'max' },
  tendance: { genre: 'tendance', methode: 'lineaire' }, mobile: { genre: 'mobile', fenetre: 3 }, prevision: { genre: 'prevision', pas: 3 },
};

function OngletAnalyse({ g, colonnes, poser, teintes }: PropsVolet) {
  const t = useTextes().graphiques;
  const r = t.reperes;
  if (!ANALYSABLES.has(g.type)) return <div className="volet-corps"><p className="doux">{t.sansAnalyse}</p></div>;
  const reperes = g.reperes ?? [];
  const changer = (k: number, c: object) => poser(avecReperes(g, reperes.map((x, n) => (n === k ? (Object.fromEntries(Object.entries({ ...x, ...c }).filter(([, v]) => v !== undefined && v !== '')) as unknown as Repere) : x))));
  const x = sortiesDe(g, colonnes).dimensions.find((d) => d.role === 'x');
  const suite = g.type === 'nuage' || g.type === 'bulles' ? null : x && (x.genre === 'date' || x.genre === 'nombre');
  // Sans ordre dans le temps, ni moyenne mobile ni prévision n'ont de sens
  const possibles = (Object.keys(NOUVEAUX) as GenreRepere[]).filter((n) => (n !== 'mobile' && n !== 'prevision') || suite);
  return (
    <div className="volet-corps">
      {reperes.length === 0 && <p className="doux">{t.analyseVide}</p>}
      {reperes.map((q, k) => (
        <div key={k} className="volet-groupe repere">
          <div className="puits-tete">
            <span>{r.genres[q.genre]}</span>
            <button type="button" className="bouton icone" aria-label={`${t.retirer} : ${r.genres[q.genre]}`} title={t.retirer} onClick={() => poser(avecReperes(g, reperes.filter((_, n) => n !== k)))}><Croix /></button>
          </div>
          {q.genre === 'valeur' && <Nombre nom={r.hauteur} valeur={q.valeur} changer={(valeur) => changer(k, { valeur: valeur ?? 0 })} />}
          {q.genre === 'bande' && <><Nombre nom={r.de} valeur={q.de} changer={(de) => changer(k, { de: de ?? 0 })} /><Nombre nom={r.a} valeur={q.a} changer={(a) => changer(k, { a: a ?? 0 })} /></>}
          {(q.genre === 'valeur' || q.genre === 'bande') && <Texte nom={r.nom} valeur={q.nom ?? ''} changer={(nom) => changer(k, { nom })} />}
          {q.genre === 'tendance' && <Choix nom={r.methode} valeur={q.methode} choix={METHODES.map((m) => [m, r.methodes[m]!] as const)} changer={(methode) => changer(k, { methode })} />}
          {q.genre === 'mobile' && <Nombre nom={r.fenetre} valeur={q.fenetre} min={2} max={365} entier changer={(fenetre) => changer(k, { fenetre: fenetre ?? 3 })} />}
          {q.genre === 'prevision' && <Nombre nom={r.pas} valeur={q.pas} min={1} max={365} entier changer={(pas) => changer(k, { pas: pas ?? 3 })} />}
          {'serie' in q || !['valeur', 'bande'].includes(q.genre)
            ? teintes.length > 1 && g.format?.empilement === undefined && <Choix nom={r.serie} valeur={('serie' in q ? q.serie : undefined) ?? AUCUNE} choix={[[AUCUNE, r.toutes], ...teintes.map((s) => [s.nom, s.nom] as const)]} changer={(v) => changer(k, { serie: v === AUCUNE ? undefined : v })} />
            : null}
        </div>
      ))}
      <Menu classe="bouton cadre" flottant entrees={possibles.map((n) => ({ texte: r.genres[n]!, ...(r.aides[n] ? { aide: r.aides[n] } : {}), faire: () => poser(avecReperes(g, [...reperes, NOUVEAUX[n]])) }))}>{t.ajouterRepere}</Menu>
    </div>
  );
}

// ------------------------------------------------------------------ volet

export function Volet(p: PropsVolet) {
  const t = useTextes().graphiques;
  const { mode, onglet, changer } = useVolet();
  const [voirSql, setVoirSql] = useState(false);
  return (
    <aside className="volet" aria-label={t.reglages}>
      <div className="volet-tete">
        <Bascule nom={t.mode} valeur={mode} choix={[['simple', t.simple], ['avance', t.avance]]} changer={(m) => changer({ mode: m })} />
        <Menu
          cote="droite" flottant fleche={false} classe="bouton" etiquette={t.gestes}
          entrees={[
            { texte: t.revenir, inactive: !p.revenir, faire: () => p.revenir?.() }, { texte: t.retablir, inactive: !p.retablir, faire: () => p.retablir?.() }, { genre: 'filet' },
            ...(p.repartir ? [{ texte: t.repartir, faire: p.repartir }] : []), ...(p.sql ? [{ texte: voirSql ? t.cacherSql : t.voirSql, faire: () => setVoirSql(!voirSql) }] : []),
            ...(p.ecrire ? [{ texte: t.ecrireSql, aide: t.ecrireSqlAide, faire: p.ecrire }] : []),
          ]}
        >
          ⋯
        </Menu>
      </div>
      {mode === 'simple' ? <Simple {...p} /> : (
        <>
          <div className="volet-type"><ChoixDuType {...p} /></div>
          <div className="volet-onglets" role="tablist">
            {(['champs', 'format', 'analyse'] as const).map((o) => <button key={o} type="button" role="tab" aria-selected={o === onglet} onClick={() => changer({ onglet: o })}>{t.onglets[o]}</button>)}
          </div>
          {onglet === 'champs' && <div className="volet-corps"><OngletChamps {...p} /><div className="volet-groupe"><Ordre {...p} /></div></div>}
          {onglet === 'format' && <OngletFormat {...p} />}
          {onglet === 'analyse' && <OngletAnalyse {...p} />}
        </>
      )}
      {voirSql && p.sql && <Ligne nom={t.sqlDuGraphique} large><pre className="volet-sql">{p.sql}</pre></Ligne>}
    </aside>
  );
}
