/** Les nœuds du wireframe : tables, étapes et aperçu des données. */

import {
  LIENS, GENRES_JOINTURE, basculerColonne, changerGenre, copier, ecrireExpression, estCochee, etoile, retirerTable, sortie,
} from '@blocky-db/sql';
import type { ElementTri, Etape, Expression, GenreJointure, Jointure, Lien, Requete, Selection } from '@blocky-db/sql';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import { memo, useState } from 'react';
import type { ReactNode } from 'react';
import { Menu } from '../composants/Menu.tsx';
import { Croix } from '../composants/Icones.tsx';
import { useDocuments } from '../etat/documents.ts';
import type { Teinte } from '../etat/liens.ts';
import { nombre, textes, useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';
import { Tableau } from '../resultats/Resultats.tsx';
import { ChampExpression } from './ChampExpression.tsx';
import { sqlDeLEtape, useApercus } from './apercus.ts';
import { modifier, suggestionsDe, useWireframe } from './contexte.ts';
import { filles, requeteAutonome, suivre } from './niveaux.ts';

export type DonneesEtape = { etape: Etape };
export type NoeudEtape = Node<DonneesEtape>;

const COLONNES_MAX = 9;

const selectionDe = (r: Requete, e: Etape): Selection => r.selections[e.selection]!;
const ecrire = (e: Expression) => ecrireExpression(copier(e), schemaActuel().dialecte).replace(/\s+/g, ' ');

/** Nombre de lignes à la sortie d'une étape, s'il est déjà connu. */
function useTotal(e: Etape): number | null {
  const { niveau } = useWireframe();
  const instructions = useDocuments((d) => d.lu.instructions);
  const sql = sqlDeLEtape(requeteAutonome(instructions, niveau), e);
  return useApercus((a) => (sql ? (a.parSql[sql.lignes]?.total ?? null) : null));
}

// ------------------------------------------------------------------ tables

export const NoeudTable = memo(function NoeudTable({ data: { etape }, selected }: NodeProps<NoeudEtape>) {
  const t = useTextes().wireframe;
  const { niveau, requete, sources, ouvrir } = useWireframe();
  const [toutes, setToutes] = useState(false);
  const total = useTotal(etape);
  const s = selectionDe(requete, etape);
  const table = etape.jointure < 0 ? s?.source : s?.jointures[etape.jointure]?.table;
  const visible = sources[etape.selection]?.[etape.jointure + 1];
  const tables = useSources((x) => x.tables);
  if (!s || !table) return null;

  const schema = schemaActuel();
  const nom = visible?.nom ?? '';
  const connue = table.type === 'table' ? tables.find((x) => x.nom === table.nom) : undefined;
  const cte = table.type === 'table' && !connue ? requete.ctes.findIndex((c) => c.nom === table.nom) : -1;
  const interieur = table.type === 'table_requete'
    ? `${niveau}.selections.${etape.selection}.${etape.jointure < 0 ? 'source' : `jointures.${etape.jointure}.table`}.requete`
    : cte >= 0 ? `${niveau}.ctes.${cte}.requete` : null;
  const colonnes = visible?.colonnes ?? [];
  const liees = new Set(s.jointures.flatMap((j) => [...j.communes, ...(j.condition ? colonnesCitees(j.condition, nom) : [])]));
  const cochee = (c: string) => estCochee(s, { table: nom, colonne: c }, schema);
  // Les colonnes utiles restent visibles même quand la liste est réduite
  const montrees = toutes || colonnes.length <= COLONNES_MAX + 1 ? colonnes : colonnes.filter((c, k) => k < COLONNES_MAX || liees.has(c.nom));
  const lignes = total ?? connue?.lignes ?? null;

  return (
    <div className="etape etape-table" data-teinte="source" data-choisi={selected}>
      <header>
        <strong>{table.type === 'table' ? table.nom : table.type === 'table_requete' ? t.sousRequete : table.texte}</strong>
        {table.alias && <span>{table.alias}</span>}
        <span className="pousse" />
        {lignes !== null && <span className="nombre etape-compte">{nombre(lignes)}</span>}
        <button type="button" className="etape-retirer nodrag" aria-label={t.retirerTable(nom)} title={t.retirerTable(nom)} onClick={() => modifier(niveau, (r) => retirerTable(r, etape.selection, nom, schema))}>
          <Croix />
        </button>
      </header>
      {interieur && <button type="button" className="lien nodrag etape-ouvrir" onClick={() => ouvrir(interieur)}>{t.ouvrir}</button>}
      <ul>
        {montrees.map((c) => (
          <li key={c.nom} data-liee={liees.has(c.nom)}>
            <Handle id={`g:${c.nom}`} type="target" position={Position.Left} />
            <label className="nodrag">
              <input
                type="checkbox"
                checked={cochee(c.nom)}
                aria-label={t.afficher(c.nom)}
                onChange={() => modifier(niveau, (r) => basculerColonne(r, etape.selection, { table: nom, colonne: c.nom }, schema))}
              />
              {c.nom}
            </label>
            <Handle id={`c:${c.nom}`} type="source" position={Position.Right} title={t.relier} />
          </li>
        ))}
      </ul>
      {colonnes.length > COLONNES_MAX + 1 && (
        <button type="button" className="lien nodrag etape-ouvrir" onClick={() => setToutes(!toutes)}>
          {toutes ? t.moinsDeColonnes : t.autresColonnes(colonnes.length - montrees.length)}
        </button>
      )}
      <Handle id="sortie" type="source" position={Position.Right} isConnectable={false} className="attache-tete" />
    </div>
  );
});

/** Colonnes d'une table citées dans une condition. */
function colonnesCitees(e: Expression, table: string): string[] {
  if (e.type === 'logique') return e.termes.flatMap((x) => colonnesCitees(x, table));
  if (e.type === 'binaire') return [...colonnesCitees(e.gauche, table), ...colonnesCitees(e.droite, table)];
  return e.type === 'colonne' && e.table === table ? [e.nom] : [];
}

// ------------------------------------------------------------------ étapes

interface Cadre {
  etape: Etape;
  teinte: Teinte;
  titre: ReactNode;
  children: ReactNode;
  choisi: boolean;
  /** Deux entrées : une jointure ou une réunion. */
  double?: boolean;
  retirer?: (r: Requete) => void;
}

function CadreEtape({ etape, teinte, titre, children, choisi, double = false, retirer }: Cadre) {
  const t = useTextes().wireframe;
  const { niveau, attaches } = useWireframe();
  const total = useTotal(etape);
  const classe = (attache: string) => (attaches.has(`${etape.id}:${attache}`) ? '' : 'attache-cachee');
  return (
    <div className="etape" data-teinte={teinte} data-choisi={choisi}>
      <Handle id="a" type="target" position={Position.Left} isConnectable={false} className={classe('a')} style={{ top: double ? 40 : 46 }} />
      {double && <Handle id="b" type="target" position={Position.Left} isConnectable={false} className={classe('b')} style={{ top: 56 }} />}
      <Handle id="haut" type="target" position={Position.Top} isConnectable={false} className="attache-cachee" />
      <header>
        <strong>{titre}</strong>
        <span className="pousse" />
        {retirer && (
          <button type="button" className="etape-retirer nodrag" aria-label={t.retirerEtape} title={t.retirerEtape} onClick={() => modifier(niveau, retirer)}>
            <Croix />
          </button>
        )}
      </header>
      <div className="etape-corps">{children}</div>
      {total !== null && <footer className="nombre">{t.lignes(nombre(total), total)}</footer>}
      <Handle id="sortie" type="source" position={Position.Right} isConnectable={false} className={classe('sortie')} style={{ top: 46 }} />
      <Handle id="bas" type="source" position={Position.Bottom} isConnectable={false} className="attache-cachee" />
    </div>
  );
}

/** Bouton « Ouvrir » pour chaque sous-requête contenue dans une expression. */
function Ouvertures({ chemin }: { chemin: string }) {
  const t = useTextes().wireframe;
  const { niveau, requete, ouvrir } = useWireframe();
  const partie = suivre(requete, chemin);
  const dedans = partie ? filles(partie, `${niveau}.${chemin}`) : [];
  return dedans.map((f) => (
    <button key={f.niveau} type="button" className="lien nodrag" onClick={() => ouvrir(f.niveau)}>
      {t.ouvrir} {f.nom ?? t.sousRequete}
    </button>
  ));
}

function Texte({ e }: { e: Expression }) {
  const texte = ecrire(e);
  return <code title={texte.length > 24 ? texte : undefined}>{texte}</code>;
}

/** Conditions reliées par AND, une par ligne. */
const lignesDe = (e: Expression | null): Expression[] => (e === null ? [] : e.type === 'logique' && e.operateur === 'AND' ? e.termes : [e]);
const assembler = (lignes: Expression[]): Expression | null =>
  lignes.length > 1 ? { type: 'logique', operateur: 'AND', termes: lignes } : (lignes[0] ?? null);

interface PropsListe {
  elements: Expression[];
  poser: (r: Requete, elements: Expression[]) => void;
  choisi: boolean;
  ajout: string;
  suggestions: string[];
  apres?: (rang: number) => ReactNode;
}

/** Liste d'expressions : lisible au repos, modifiable quand l'étape est choisie. */
function ListeExpressions({ elements, poser, choisi, ajout, suggestions, apres }: PropsListe) {
  const t = useTextes();
  const { niveau } = useWireframe();
  const [neuf, setNeuf] = useState(false);
  const changer = (faire: (l: Expression[]) => Expression[]) => modifier(niveau, (r) => poser(r, faire(copier(elements))));
  if (!choisi) {
    return elements.map((e, k) => (
      <div key={k} className="etape-ligne">
        <Texte e={e} />
        {apres?.(k)}
      </div>
    ));
  }
  return (
    <>
      {elements.map((e, k) => (
        <div key={k} className="etape-ligne">
          <ChampExpression valeur={e} suggestions={suggestions} etiquette={t.wireframe.condition} changer={(x) => changer((l) => l.with(k, x))} />
          {apres?.(k)}
          <button type="button" className="etape-retirer nodrag" aria-label={t.commun.supprimer} onClick={() => changer((l) => l.toSpliced(k, 1))}>
            <Croix />
          </button>
        </div>
      ))}
      {neuf ? (
        <div className="etape-ligne">
          <ChampExpression
            valeur={null} suggestions={suggestions} etiquette={t.wireframe.condition} premier
            changer={(x) => {
              setNeuf(false);
              changer((l) => [...l, x]);
            }}
          />
        </div>
      ) : (
        <button type="button" className="lien nodrag" onClick={() => setNeuf(true)}>{ajout}</button>
      )}
    </>
  );
}

export const NoeudOperation = memo(function NoeudOperation({ data: { etape }, selected }: NodeProps<NoeudEtape>) {
  const t = useTextes();
  const { niveau, requete, sources } = useWireframe();
  const choisi = selected ?? false;
  /** Une étape choisie s'ouvre à la modification, sauf dans une requête partagée. */
  const edite = useDocuments((d) => !d.lecture) && choisi;
  const s = selectionDe(requete, etape);
  if (!s) return null;
  const suggestions = suggestionsDe(sources[etape.selection] ?? []);
  const dansSelection = (faire: (x: Selection) => void) => (r: Requete) => faire(selectionDe(r, etape));
  const cheminS = `selections.${etape.selection}`;

  switch (etape.genre) {
    case 'jointure': {
      const j = s.jointures[etape.jointure];
      if (!j) return null;
      const mot = j.naturelle ? `NATURAL ${j.genre === 'INNER' ? '' : `${j.genre} `}JOIN` : `${j.genre} JOIN`;
      const changer = (faire: (x: Jointure) => void) => modifier(niveau, (r) => faire(selectionDe(r, etape).jointures[etape.jointure]!));
      return (
        <CadreEtape
          etape={etape} teinte="source" choisi={choisi} double
          titre={
            <span className="nodrag">
              <Menu
                classe="etape-menu" etiquette={t.wireframe.genre}
                entrees={GENRES_JOINTURE.map((g) => ({ texte: `${g} JOIN`, aide: t.blocs.genres[g] ?? '', choisie: g === j.genre, faire: () => changer((x) => changerGenre(x, g as GenreJointure)) }))}
              >
                {mot}
              </Menu>
            </span>
          }
        >
          {j.communes.length > 0 && <code>USING ({j.communes.join(', ')})</code>}
          {j.condition && !edite && lignesDe(j.condition).map((e, k) => <div key={k} className="etape-ligne"><Texte e={e} /></div>)}
          {edite && j.communes.length === 0 && !j.naturelle && (
            <ListeExpressions
              elements={lignesDe(j.condition)} choisi suggestions={suggestions} ajout={t.blocs.condition}
              poser={(r, l) => {
                const x = selectionDe(r, etape).jointures[etape.jointure]!;
                x.condition = assembler(l);
                if (l.length === 0) changerGenre(x, 'CROSS');
                else if (x.genre === 'CROSS') x.genre = 'INNER';
              }}
            />
          )}
          {!j.condition && j.communes.length === 0 && !edite && <span className="doux">{t.wireframe.sansCondition}</span>}
          <Ouvertures chemin={`${cheminS}.jointures.${etape.jointure}.condition`} />
        </CadreEtape>
      );
    }

    case 'filtre':
    case 'filtreGroupe': {
      const cle = etape.genre;
      return (
        <CadreEtape etape={etape} teinte="filtre" choisi={choisi} titre={cle === 'filtre' ? 'WHERE' : 'HAVING'} retirer={dansSelection((x) => (x[cle] = null))}>
          <ListeExpressions elements={lignesDe(s[cle])} choisi={edite} suggestions={suggestions} ajout={t.blocs.condition} poser={(r, l) => (selectionDe(r, etape)[cle] = assembler(l))} />
          <Ouvertures chemin={`${cheminS}.${cle}`} />
        </CadreEtape>
      );
    }

    case 'groupes':
      return (
        <CadreEtape etape={etape} teinte="groupe" choisi={choisi} titre="GROUP BY" retirer={dansSelection((x) => (x.groupes = []))}>
          <ListeExpressions elements={s.groupes} choisi={edite} suggestions={suggestions} ajout={t.blocs.groupe} poser={(r, l) => (selectionDe(r, etape).groupes = l)} />
        </CadreEtape>
      );

    case 'colonnes':
      return (
        <CadreEtape etape={etape} teinte="select" choisi={choisi} titre={s.distinct ? 'SELECT DISTINCT' : 'SELECT'}>
          {edite ? (
            <>
              <ListeExpressions
                elements={s.colonnes.map((c) => c.expression)} choisi suggestions={['*', ...suggestions]} ajout={t.blocs.colonne}
                poser={(r, l) => {
                  const x = selectionDe(r, etape);
                  // Les noms suivent leur colonne quand on en retire une
                  const alias = l.length < x.colonnes.length ? x.colonnes.filter((c) => l.some((e) => ecrire(e) === ecrire(c.expression))).map((c) => c.alias) : x.colonnes.map((c) => c.alias);
                  x.colonnes = l.length ? l.map((e, k) => sortie(e, alias[k] ?? null)) : [sortie(etoile())];
                }}
                apres={(k) => (
                  <input
                    key={`${k}:${s.colonnes[k]?.alias ?? ''}`} className="champ nodrag etape-champ etape-alias" defaultValue={s.colonnes[k]?.alias ?? ''} placeholder={t.wireframe.alias}
                    aria-label={t.wireframe.alias} onKeyDown={(e) => (e.stopPropagation(), e.key === 'Enter' && e.currentTarget.blur())}
                    onBlur={(e) => {
                      const nom = e.target.value.trim() || null;
                      if (nom !== (s.colonnes[k]?.alias ?? null)) modifier(niveau, (r) => (selectionDe(r, etape).colonnes[k]!.alias = nom));
                    }}
                  />
                )}
              />
              <label className="nodrag etape-option">
                <input type="checkbox" checked={s.distinct} onChange={(e) => modifier(niveau, dansSelection((x) => (x.distinct = e.target.checked)))} />
                {t.wireframe.distinct}
              </label>
            </>
          ) : (
            s.colonnes.slice(0, 7).map((c, k) => <div key={k} className="etape-ligne">{c.alias ? <code>{c.alias}</code> : <Texte e={c.expression} />}</div>)
          )}
          {!edite && s.colonnes.length > 7 && <span className="doux">{t.wireframe.autresColonnes(s.colonnes.length - 7)}</span>}
          <Ouvertures chemin={`${cheminS}.colonnes`} />
        </CadreEtape>
      );

    case 'lien':
      return (
        <CadreEtape
          etape={etape} teinte="select" choisi={choisi} double
          titre={
            <span className="nodrag">
              <Menu classe="etape-menu" entrees={LIENS.filter((l) => !/^(INTERSECT|EXCEPT) ALL$/.test(l)).map((l) => ({ texte: l, aide: t.blocs.liens[l] ?? '', choisie: l === s.lien, faire: () => modifier(niveau, dansSelection((x) => (x.lien = l as Lien))) }))}>
                {s.lien}
              </Menu>
            </span>
          }
          retirer={(r) => void r.selections.splice(etape.selection, 1)}
        >
          <span className="doux">{t.blocs.liens[s.lien ?? 'UNION']}</span>
        </CadreEtape>
      );

    case 'tri':
      return (
        <CadreEtape etape={etape} teinte="tri" choisi={choisi} titre="ORDER BY" retirer={(r) => (r.tri = [])}>
          <ListeExpressions
            elements={requete.tri.map((x) => x.expression)} choisi={edite} ajout={t.blocs.colonne}
            suggestions={[...requete.selections[0]!.colonnes.map((c) => c.alias).filter((a) => a !== null), ...suggestions]}
            poser={(r, l) => (r.tri = l.map((e, k): ElementTri => ({ type: 'tri', sens: r.tri[k]?.sens ?? null, nuls: r.tri[k]?.nuls ?? null, expression: e })))}
            apres={(k) => {
              const sens = requete.tri[k]?.sens ?? 'ASC';
              return (
                <button
                  type="button" className="lien nodrag etape-sens" title={t.wireframe.sens}
                  onClick={() => modifier(niveau, (r) => (r.tri[k]!.sens = sens === 'DESC' ? 'ASC' : 'DESC'))}
                >
                  {sens === 'DESC' ? t.wireframe.decroissant : t.wireframe.croissant}
                </button>
              );
            }}
          />
        </CadreEtape>
      );

    case 'limite':
      return (
        <CadreEtape
          etape={etape} teinte="tri" choisi={choisi} titre="LIMIT"
          retirer={(r) => {
            r.limite = null;
            r.decalage = null;
          }}
        >
          {edite && requete.limite ? (
            <ChampExpression valeur={requete.limite} suggestions={[]} etiquette="LIMIT" changer={(e) => modifier(niveau, (r) => (r.limite = e))} />
          ) : (
            <code>{[requete.limite && ecrire(requete.limite), requete.decalage && `OFFSET ${ecrire(requete.decalage)}`].filter((x) => x).join(' ')}</code>
          )}
        </CadreEtape>
      );

    default:
      return null;
  }
});

// ------------------------------------------------------------------ aperçu

const NOMS: Partial<Record<Etape['genre'], string>> = {
  jointure: 'JOIN', filtre: 'WHERE', groupes: 'GROUP BY', filtreGroupe: 'HAVING', colonnes: 'SELECT', lien: 'UNION', tri: 'ORDER BY', limite: 'LIMIT',
};

export function nomDeLEtape(r: Requete, e: Etape): string {
  if (e.genre !== 'table') return NOMS[e.genre] ?? '';
  const s = selectionDe(r, e);
  const table = e.jointure < 0 ? s?.source : s?.jointures[e.jointure]?.table;
  return table?.alias ?? (table?.type === 'table' ? table.nom : textes().wireframe.sousRequete);
}

export const NoeudApercu = memo(function NoeudApercu({ data: { etape } }: NodeProps<NoeudEtape>) {
  const t = useTextes();
  const { niveau, requete, choisir } = useWireframe();
  const instructions = useDocuments((d) => d.lu.instructions);
  const { dialecte, tables } = useSources();
  const sql = sqlDeLEtape(requeteAutonome(instructions, niveau), etape);
  const apercu = useApercus((a) => (sql ? a.parSql[sql.lignes] : undefined));
  if (!sql) return null;
  const nom = nomDeLEtape(requete, etape);
  const { lignes, total, erreur } = apercu ?? { lignes: null, total: null, erreur: null };
  const faute = erreur && expliquer(erreur, { sql: sql.lignes, dialecte, schema: { dialecte, tables } });
  // Une colonne introuvable, ici, vient presque toujours de la requête extérieure
  const dependante = erreur && niveau.split('.').filter((p) => p === 'requete').length > 1 && /no such column|42703|42P01/.test(`${erreur.detail.origine ?? ''} ${erreur.message}`);
  return (
    <section className="apercu nodrag nowheel" aria-label={etape.genre === 'table' ? nom : t.wireframe.apres(nom)}>
      <header>
        <strong>{etape.genre === 'table' ? nom : t.wireframe.apres(nom)}</strong>
        <span className="doux nombre">
          {lignes ? (total !== null && total > lignes.lignes.length ? t.wireframe.sur(t.resultat.lignes(nombre(lignes.lignes.length), lignes.lignes.length > 1), nombre(total)) : t.resultat.lignes(nombre(lignes.lignes.length), lignes.lignes.length > 1)) : !erreur && t.wireframe.calcul}
        </span>
        <span className="pousse" />
        <button type="button" className="bouton" onClick={() => choisir('')}>{t.commun.fermer}</button>
      </header>
      <Handle id="gauche" type="target" position={Position.Left} isConnectable={false} className="attache-cachee" style={{ top: 46 }} />
      <Handle id="haut" type="target" position={Position.Top} isConnectable={false} className="attache-cachee" />
      {lignes && <Tableau resultat={lignes} serre />}
      {faute && <p className="apercu-faute">{dependante ? t.wireframe.sansApercu : faute.titre}</p>}
    </section>
  );
});

export const TYPES_DE_NOEUDS = { table: NoeudTable, operation: NoeudOperation, apercu: NoeudApercu };
