/** Liste des tables de la base, avec leurs colonnes. */

import type { TableSchema } from '@blocky-db/sql';
import { ajouterTable, copier, ecrireNom, requete } from '@blocky-db/sql';
import { useMemo, useState } from 'react';
import { useDocuments } from '../etat/documents.ts';
import { useExecutions } from '../etat/execution.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';
import { Chevron, Cle, Lignes, Plus } from './Icones.tsx';

/** Ajoute la table à la requête affichée ; en commence une si la page est blanche. */
export function ajouterALaRequete(table: TableSchema): void {
  const { lu, poser } = useDocuments.getState();
  const instructions = copier(lu.instructions);
  const premiere = instructions.find((i) => i.type === 'lecture');
  const cible = premiere ?? { type: 'lecture' as const, requete: requete() };
  if (!premiere) instructions.push(cible);
  ajouterTable(cible.requete, 0, table, schemaActuel());
  poser(instructions, 'wireframe');
}

function voirLeContenu(table: TableSchema): void {
  const { dialecte } = useSources.getState();
  const nom = [table.schema, table.nom].filter((p) => p !== null).map((p) => ecrireNom(p, dialecte)).join('.');
  useDocuments.getState().ajouter(table.nom, `SELECT *\nFROM ${nom}\nLIMIT 100;`);
  void useExecutions.getState().lancer();
}

/** Type court et lisible, dans les minuscules de la maquette. */
export const typeCourt = (type: string): string =>
  type.toLowerCase().replace('character varying', 'varchar').replace(/^character\b/, 'char').replace(/(time(?:stamp)?)(\(\d\))? without time zone/, '$1$2').replace(/(time(?:stamp)?)(\(\d\))? with time zone/, '$1tz$2');

function Table({ table, ouverte, basculer }: { table: TableSchema; ouverte: boolean; basculer: () => void }) {
  const t = useTextes().tables;
  const lecture = useDocuments((d) => d.lecture);
  /** PostgreSQL ne connaît que l'ordre de grandeur. */
  const estime = useSources((s) => s.dialecte === 'postgres');
  const nom = table.schema ? `${table.schema}.${table.nom}` : table.nom;
  return (
    <li>
      <div className="table-ligne">
        <button
          type="button"
          className="table-nom"
          aria-expanded={ouverte}
          onClick={basculer}
          draggable
          onDragStart={(e) => e.dataTransfer.setData('application/x-table', `${table.schema ?? ''}.${table.nom}`)}
        >
          <Chevron />
          <span>{nom}</span>
          <span className="doux nombre table-nombre">{table.genre === 'vue' ? t.vue : table.lignes !== null && `${estime ? '~' : ''}${nombre(table.lignes)}`}</span>
        </button>
        {!lecture && (
          <span className="table-actions">
            <button type="button" className="bouton icone" title={t.voir(nom)} aria-label={t.voir(nom)} onClick={() => voirLeContenu(table)}>
              <Lignes />
            </button>
            <button type="button" className="bouton icone" title={t.ajouter(nom)} aria-label={t.ajouter(nom)} onClick={() => ajouterALaRequete(table)}>
              <Plus />
            </button>
          </span>
        )}
      </div>
      {ouverte && (
        <ul className="colonnes">
          {table.colonnes.map((c) => {
            const lien = table.cles.find((k) => k.colonnes.includes(c.nom));
            return (
              <li key={c.nom} title={lien ? t.renvoie(`${lien.table}.${lien.cibles[lien.colonnes.indexOf(c.nom)] ?? 'id'}`) : undefined}>
                <span className="colonne-nom">{c.nom}</span>
                {c.cle && (
                  <span className="doux" title={t.cle}>
                    <Cle />
                    <span className="cache">{t.cle}</span>
                  </span>
                )}
                <span className="doux colonne-type">{lien ? `→ ${lien.table}` : typeCourt(c.type)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

export function Tables() {
  const t = useTextes();
  const { tables, etat, erreur, dialecte, relire } = useSources();
  const [ouvertes, setOuvertes] = useState<ReadonlySet<string>>(new Set());
  const [filtre, setFiltre] = useState('');
  const visibles = useMemo(() => tables.filter((x) => x.nom.toLowerCase().includes(filtre.trim().toLowerCase())), [tables, filtre]);

  const basculer = (cle: string) => {
    const suite = new Set(ouvertes);
    if (!suite.delete(cle)) suite.add(cle);
    setOuvertes(suite);
  };

  return (
    <nav className="tables" aria-label={t.tables.titre}>
      <div className="tables-tete">
        <span className="doux">{etat === 'chargement' ? t.commun.chargement : t.tables.nombre(tables.length)}</span>
      </div>
      {tables.length > 12 && (
        <input className="champ tables-filtre" type="search" value={filtre} placeholder={t.tables.filtrer} aria-label={t.tables.filtrer} onChange={(e) => setFiltre(e.target.value)} />
      )}
      {etat === 'erreur' && (
        <div className="tables-vide">
          <p>{erreur ? expliquer(erreur, { sql: '', dialecte, schema: schemaActuel() }).titre : t.tables.echec}</p>
          <button type="button" className="lien" onClick={() => void relire()}>{t.commun.reessayer}</button>
        </div>
      )}
      {etat === 'pret' && tables.length === 0 && <p className="tables-vide doux">{t.tables.aucune}</p>}
      {etat === 'pret' && tables.length > 0 && visibles.length === 0 && <p className="tables-vide doux">{t.tables.sansResultat}</p>}
      <ul className="tables-liste">
        {visibles.map((x) => {
          const cle = `${x.schema ?? ''}.${x.nom}`;
          return <Table key={cle} table={x} ouverte={ouvertes.has(cle)} basculer={() => basculer(cle)} />;
        })}
      </ul>
    </nav>
  );
}
