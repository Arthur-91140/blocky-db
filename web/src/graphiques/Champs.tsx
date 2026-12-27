/** Les emplacements d'un graphique et ce qu'on y pose : par le menu, ou en faisant glisser une colonne. */

import { CALCULS, CYCLES, EMPLACEMENTS, LIGNE, PERIODES, champsDe, colonneDe } from '@blocky-db/graphiques';
import type { Champ, ColonneLue, Emplacement, Graphique, Role } from '@blocky-db/graphiques';
import { useState } from 'react';
import type { DragEvent } from 'react';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { Plus } from '../composants/Icones.tsx';
import { useTextes } from '../etat/preferences.ts';
import { IconeGenre } from './icones.tsx';
import { convient, deplacerChamp, emplacementDe, modifierChamp, placeNaturelle, poserChamp, preparer, retirerChamp } from './reglages.ts';

/** Ce qu'on tire : une colonne de la liste, ou un champ déjà posé. */
const TIRE = 'application/x-colonne';
interface Tire {
  colonne: string;
  de?: { role: Role; rang: number };
}
const lireTire = (e: DragEvent): Tire | null => {
  try {
    return JSON.parse(e.dataTransfer.getData(TIRE)) as Tire;
  } catch {
    return null;
  }
};

interface Props {
  g: Graphique;
  colonnes: readonly ColonneLue[];
  poser: (g: Graphique) => void;
}

/** Nom d'un emplacement, propre à ce type de graphique s'il le faut. */
export function useNomDeRole(g: Graphique): (role: Role) => string {
  const t = useTextes().graphiques;
  return (role) => t.roles[g.type]?.[role] ?? t.rolesCommuns[role]!;
}

export function useNomDeChamp(): (c: Champ) => string {
  const t = useTextes().graphiques;
  return (c) => {
    if (c.nom) return c.nom;
    if (c.colonne === LIGNE) return t.lignes;
    return c.calcul ? t.calculDe[c.calcul]!(c.colonne) : c.colonne;
  };
}

/** Tout ce qu'on peut faire d'un champ posé. */
function entreesDuChamp(g: Graphique, role: Role, rang: number, colonnes: readonly ColonneLue[], poser: Props['poser'], t: ReturnType<typeof useTextes>, renommer: () => void): Entree[] {
  const champ = champsDe(g, role)[rang]!;
  const e = emplacementDe(g.type, role)!;
  const c = colonneDe(colonnes, champ.colonne);
  const changer = (m: Parameters<typeof modifierChamp>[3]) => () => poser(modifierChamp(g, role, rang, m));
  const entrees: Entree[] = [];
  if ((e.accepte === 'mesure' || e.accepte === 'nombre') && champ.colonne !== LIGNE && g.type !== 'histogramme' && g.type !== 'boites') {
    if (c?.genre === 'nombre' || !c) entrees.push({ texte: t.graphiques.telQuel, choisie: champ.calcul === undefined, faire: changer({ calcul: undefined }) });
    const permis = c?.genre === 'nombre' || !c ? CALCULS : (['compte', 'distincts'] as const);
    entrees.push(...permis.map((calcul): Entree => ({ texte: t.graphiques.calculs[calcul]!, choisie: champ.calcul === calcul, faire: changer({ calcul }) })));
  }
  if ((e.accepte === 'dimension' || e.accepte === 'date') && c?.genre === 'date' && g.type !== 'calendrier') {
    const periodes = PERIODES.filter((p) => (p !== 'heure' && p !== 'minute') || c.forme === 'instant').filter((p) => c.forme !== 'mois' || ['annee', 'trimestre', 'mois'].includes(p));
    entrees.push(
      { texte: t.graphiques.dateTelleQuelle, choisie: champ.pas === undefined, faire: changer({ pas: undefined }) },
      ...periodes.map((pas): Entree => ({ texte: t.graphiques.pas[pas]!, choisie: champ.pas === pas, faire: changer({ pas }) })),
      { genre: 'titre', texte: t.graphiques.cycles },
      ...CYCLES.filter((p) => p === 'mois_annee' || (c.forme !== 'mois' && (p !== 'heure_jour' || c.forme === 'instant'))).map((pas): Entree => ({ texte: t.graphiques.pas[pas]!, choisie: champ.pas === pas, faire: changer({ pas }) })),
    );
  }
  if (e.accepte === 'dimension' && c?.genre === 'nombre' && c.min !== undefined && c.max !== undefined && c.max > c.min) {
    const large = 10 ** Math.floor(Math.log10((c.max - c.min) / 5));
    entrees.push(
      { texte: t.graphiques.sansTranche, choisie: champ.tranche === undefined, faire: changer({ tranche: undefined }) },
      ...[...new Set([large / 2, large, large * 2, large * 5])].map((n) => Number(n.toPrecision(6))).map((tranche): Entree => ({ texte: t.graphiques.parTranche(String(tranche)), choisie: champ.tranche === tranche, faire: changer({ tranche }) })),
    );
  }
  if (role === 'y' && (g.type === 'barres' || g.type === 'lignes' || g.type === 'aires')) {
    const defaut = g.type === 'barres' ? 'barres' : g.type === 'lignes' ? 'ligne' : 'aire';
    entrees.push(
      { genre: 'titre', texte: t.graphiques.trace },
      ...(['barres', 'ligne', 'aire'] as const).map((trace): Entree => ({ texte: t.graphiques.traces[trace]!, choisie: (champ.trace ?? defaut) === trace, faire: changer({ trace: trace === defaut ? undefined : trace }) })),
      { genre: 'filet' },
      { texte: t.graphiques.aDroite, choisie: champ.droite === true, faire: changer({ droite: champ.droite ? undefined : true }) },
    );
  }
  if (entrees.length) entrees.push({ genre: 'filet' });
  if (rang > 0) entrees.push({ texte: t.graphiques.avancer, faire: () => poser(deplacerChamp(g, { role, rang }, role, colonnes, rang - 1)) });
  entrees.push({ texte: `${t.commun.renommer}…`, faire: renommer }, { texte: t.graphiques.retirer, faire: () => poser(retirerChamp(g, role, rang)) });
  return entrees;
}

function Puce({ g, role, rang, colonnes, poser }: Props & { role: Role; rang: number }) {
  const t = useTextes();
  const champ = champsDe(g, role)[rang]!;
  const nommer = useNomDeChamp();
  const [renomme, setRenomme] = useState(false);
  const c = colonneDe(colonnes, champ.colonne);
  const absente = champ.colonne !== LIGNE && !c;
  if (renomme) {
    const valider = (nom: string) => {
      setRenomme(false);
      if (nom.trim() !== nommer(champ)) poser(modifierChamp(g, role, rang, { nom: nom.trim() || undefined }));
    };
    return (
      <input
        className="champ puce-nom" autoFocus defaultValue={nommer(champ)} aria-label={t.commun.renommer} maxLength={200} onFocus={(e) => e.target.select()} onBlur={(e) => valider(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') valider(e.currentTarget.value);
          if (e.key === 'Escape') setRenomme(false);
        }}
      />
    );
  }
  return (
    <span
      className="puce" data-absente={absente} title={absente ? t.graphiques.colonneDisparue(champ.colonne) : champ.nom ? champ.colonne : undefined}
      draggable onDragStart={(e) => e.dataTransfer.setData(TIRE, JSON.stringify({ colonne: champ.colonne, de: { role, rang } } satisfies Tire))}
    >
      <Menu classe="puce-bouton" flottant entrees={() => entreesDuChamp(g, role, rang, colonnes, poser, t, () => setRenomme(true))}>
        {c && <IconeGenre genre={c.genre} />}
        <span>{nommer(champ)}{champ.pas && <small className="doux"> · {t.graphiques.pas[champ.pas]!.toLowerCase()}</small>}{champ.tranche && <small className="doux"> · {t.graphiques.parTranche(String(champ.tranche)).toLowerCase()}</small>}</span>
      </Menu>
    </span>
  );
}

/** Colonnes à proposer pour un emplacement. */
export function useEntreesDeColonnes(g: Graphique, e: Emplacement, colonnes: readonly ColonneLue[], choisir: (c: Champ) => void): Entree[] {
  const t = useTextes().graphiques;
  const possibles = colonnes.filter((c) => convient(e, { colonne: c.nom }, colonnes));
  return [
    ...(e.accepte === 'mesure' ? [{ texte: t.lignes, faire: () => choisir({ colonne: LIGNE, calcul: 'compte' }) }, { genre: 'filet' } as Entree] : []),
    ...possibles.map((c): Entree => ({ texte: c.nom, faire: () => choisir(preparer(g, e, c.nom, colonnes)) })),
    ...(possibles.length === 0 && e.accepte !== 'mesure' ? [{ genre: 'titre', texte: t.sansColonne[e.accepte]! } as Entree] : []),
  ];
}

function Puits({ g, e, colonnes, poser }: Props & { e: Emplacement }) {
  const t = useTextes().graphiques;
  const nom = useNomDeRole(g)(e.role);
  const champs = champsDe(g, e.role).slice(0, e.max);
  const [survol, setSurvol] = useState(false);
  const entrees = useEntreesDeColonnes(g, e, colonnes, (c) => poser(poserChamp(g, e.role, c)));
  const lacher = (ev: DragEvent) => {
    setSurvol(false);
    const tire = lireTire(ev);
    if (!tire) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (tire.de) poser(deplacerChamp(g, tire.de, e.role, colonnes));
    else if (convient(e, { colonne: tire.colonne }, colonnes)) poser(poserChamp(g, e.role, preparer(g, e, tire.colonne, colonnes)));
  };
  return (
    <div
      className="puits" data-survol={survol} data-manque={champs.length < e.min}
      onDragOver={(ev) => {
        if (!ev.dataTransfer.types.includes(TIRE)) return;
        ev.preventDefault();
        setSurvol(true);
      }}
      onDragLeave={(ev) => ev.currentTarget.contains(ev.relatedTarget as Node) || setSurvol(false)}
      onDrop={lacher}
    >
      <div className="puits-tete">
        <span>{nom}</span>
        {champs.length < e.max && <Menu cote="droite" flottant fleche={false} classe="bouton icone puits-plus" etiquette={t.ajouterA(nom)} entrees={entrees}><Plus /></Menu>}
      </div>
      {champs.map((c, rang) => <Puce key={`${c.colonne}:${rang}`} g={g} role={e.role} rang={rang} colonnes={colonnes} poser={poser} />)}
      {champs.length === 0 && <span className="puits-vide doux">{e.min > 0 ? t.requis : t.facultatif}</span>}
    </div>
  );
}

/** Colonnes du résultat, à cliquer ou à faire glisser. */
function Colonnes({ g, colonnes, poser }: Props) {
  const t = useTextes().graphiques;
  const [filtre, setFiltre] = useState('');
  const visibles = colonnes.filter((c) => c.nom.toLowerCase().includes(filtre.trim().toLowerCase()));
  const employees = new Set(Object.values(g.champs).flat().map((c) => c.colonne));
  return (
    <div className="colonnes-tirees">
      <div className="puits-tete"><span>{t.colonnes}</span></div>
      {colonnes.length > 12 && <input className="champ" type="search" placeholder={t.filtrerColonnes} aria-label={t.filtrerColonnes} value={filtre} onChange={(e) => setFiltre(e.target.value)} />}
      <ul>
        {visibles.map((c) => (
          <li key={c.nom}>
            <button
              type="button" data-employee={employees.has(c.nom)} title={t.poserColonne} draggable
              onDragStart={(e) => e.dataTransfer.setData(TIRE, JSON.stringify({ colonne: c.nom } satisfies Tire))}
              onClick={() => {
                const role = placeNaturelle(g, c);
                if (role) poser(poserChamp(g, role, preparer(g, emplacementDe(g.type, role)!, c.nom, colonnes)));
              }}
            >
              <IconeGenre genre={c.genre} />
              <span>{c.nom}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OngletChamps(p: Props) {
  return (
    <div className="champs">
      {EMPLACEMENTS[p.g.type].map((e) => <Puits key={e.role} {...p} e={e} />)}
      <Colonnes {...p} />
    </div>
  );
}
