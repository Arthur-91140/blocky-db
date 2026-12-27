/** Ce que sait faire le processus PostgreSQL. */

import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { CleEtrangere, TableSchema } from '@blocky-db/sql';
import type pg from 'pg';
import Cursor from 'pg-cursor';
import { TableauEcrit } from '../commun/ecriture.ts';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Cellule, Resultat } from '../commun/resultat.ts';
import { avecClient, oublier } from './clients.ts';
import type { Poste } from './clients.ts';
import { traduireErreurPg } from './erreurs.ts';
import type { CommandeArreter, CommandeExecuterPg, CommandePg, ReponsesPg } from './protocole.ts';
import { TYPES_CONNUS, enCellulePg } from './valeurs.ts';

/** Hors du fil principal : ce processus répond à plusieurs personnes à la fois. */
const comprimer = promisify(gzip);

type Prise = pg.Connection & {
  parse: (q: { text: string; name?: string }, encore: boolean) => void;
  describe: (q: { type: 'S' | 'P'; name?: string }, encore: boolean) => void;
  sync: () => void;
  sendCopyFail: (message: string) => void;
};

/** COPY attendrait des données que personne n'enverra. */
const sansCopie = (con: Prise) => con.sendCopyFail('COPY is not available here');

class Curseur extends Cursor<(string | null)[]> {
  handleCopyInResponse(con: Prise): void {
    sansCopie(con);
  }

  handleCopyData(): void {
    // Les données d'un COPY TO STDOUT n'ont pas de colonnes à montrer
  }
}

/** Fait analyser une instruction par le serveur, sans la lancer. */
class Analyse {
  private erreur: Error | null = null;
  private readonly texte: string;
  private readonly fini: (e: Error | null) => void;

  constructor(texte: string, fini: (e: Error | null) => void) {
    this.texte = texte;
    this.fini = fini;
  }

  submit(con: Prise): void {
    con.parse({ text: this.texte }, true);
    con.describe({ type: 'S' }, true);
    con.sync();
  }

  handleError(e: Error): void {
    this.erreur = e;
    this.fini(e);
  }

  handleReadyForQuery(): void {
    if (!this.erreur) this.fini(null);
  }

  handleRowDescription(): void {}
  handleEmptyQuery(): void {}
  handleCommandComplete(): void {}
  handleDataRow(): void {}
  handlePortalSuspended(): void {}
  handleCopyInResponse(con: Prise): void {
    sansCopie(con);
  }
  handleCopyData(): void {}
}

interface Champ {
  name: string;
  tableID: number;
  dataTypeID: number;
}
interface Lot {
  lignes: (string | null)[][];
  champs: Champ[];
  commande: string;
  touchees: number | null;
}

const lireLot = (c: Curseur, combien: number): Promise<Lot> =>
  new Promise((reussir, echouer) => {
    c.read(combien, (e, lignes, r) => {
      if (e) echouer(e);
      else reussir({ lignes, champs: (r?.fields ?? []) as Champ[], commande: r?.command ?? '', touchees: r?.rowCount ?? null });
    });
  });

/** Noms des types propres à ce serveur, comme ses énumérations, et des tables d'où viennent des colonnes homonymes. */
async function nommer(p: Poste, champs: Champ[]): Promise<{ type: (c: Champ) => string; table: (c: Champ) => string | null }> {
  const inconnus = [...new Set(champs.map((c) => c.dataTypeID))].filter((t) => !TYPES_CONNUS[t] && !p.types.has(t));
  const noms = champs.map((c) => c.name);
  const tables = noms.length === new Set(noms).size ? [] : [...new Set(champs.map((c) => c.tableID))].filter((t) => t > 0);
  const parTable = new Map<number, string>();
  if (inconnus.length || tables.length) {
    const { rows } = await p.client.query<{ genre: string; id: string; nom: string }>(
      `SELECT 't' AS genre, o::text AS id, format_type(o, NULL) AS nom FROM unnest($1::oid[]) o
       UNION ALL SELECT 'r', oid::text, relname FROM pg_catalog.pg_class WHERE oid = ANY ($2::oid[])`,
      [inconnus, tables],
    );
    for (const { genre, id, nom } of rows) (genre === 't' ? p.types : parTable).set(Number(id), nom);
  }
  return { type: (c) => TYPES_CONNUS[c.dataTypeID] ?? p.types.get(c.dataTypeID) ?? '', table: (c) => parTable.get(c.tableID) ?? null };
}

async function lancer(p: Poste, sql: string, { lignesMax, poidsMax, complet, enJson }: CommandeExecuterPg): Promise<Resultat> {
  const debut = performance.now();
  const curseur = p.client.query(new Curseur(sql, [], { rowMode: 'array' }));
  // Sans écouteur, une erreur arrivée entre deux lectures arrêterait le processus
  curseur.on('error', () => undefined);
  const lignes: Cellule[][] = [];
  const ecrit = enJson ? new TableauEcrit() : null;
  const lues = () => ecrit?.nombre ?? lignes.length;
  let poids = 0;
  let tronque = false;
  let lot: Lot;
  let combien = 60;
  do {
    lot = await lireLot(curseur, Math.min(combien, lignesMax + 1 - lues()));
    for (const l of lot.lignes) {
      if (lues() >= lignesMax || poids >= poidsMax) {
        tronque = true;
        break;
      }
      const ligne = l.map((v, k) => {
        const c = enCellulePg(v, lot.champs[k]!.dataTypeID, complet ? Infinity : undefined);
        poids += c.poids;
        return c.cellule;
      });
      if (ecrit) ecrit.ajouter(ligne);
      else lignes.push(ligne);
    }
    combien *= 5;
  } while (!tronque && lot.commande === '' && lot.lignes.length > 0);
  const duree = performance.now() - debut;
  await curseur.close();
  const noms = await nommer(p, lot.champs);
  const reste = {
    colonnes: lot.champs.map((c) => ({ nom: c.name, table: noms.table(c), type: noms.type(c) })),
    tronque, duree, modifiees: /^(INSERT|UPDATE|DELETE|MERGE|COPY)$/.test(lot.commande) ? lot.touchees : null,
  };
  return { ...reste, lignes, ...(ecrit && reste.colonnes.length ? { json: await comprimer(ecrit.finir(reste), { level: 4 }) } : {}) };
}

async function executer(p: Poste, c: CommandeExecuterPg, arret: AbortSignal): Promise<ReponsesPg['executer']> {
  const resultats: Resultat[] = [];
  let rang = 0;
  const reglages = `SET statement_timeout = ${c.delai}; SET idle_in_transaction_session_timeout = ${c.delai + 10_000}`;
  try {
    if (c.atomique) {
      // Une première lecture fige le mode : plus rien ne peut alors rendre la transaction modifiable
      await p.client.query(`${reglages}; BEGIN ${c.ecriture ? '' : 'READ ONLY'}; SELECT 1`);
    } else await p.client.query(reglages);
    for (; rang < c.instructions.length; rang++) {
      // Le serveur n'interrompt que ce qui tourne : entre deux instructions, c'est à nous de ne pas continuer
      if (arret.aborted) throw new ErreurMoteur('arret', 'stopped');
      resultats.push(await lancer(p, c.instructions[rang]!, c));
    }
    if (arret.aborted) throw new ErreurMoteur('arret', 'stopped');
    if (c.atomique) await p.client.query('COMMIT');
    else if ((await p.client.query<{ ouverte: string }>('SELECT now() <> statement_timestamp() AS ouverte')).rows[0]?.ouverte === 't') {
      throw new ErreurMoteur('transaction_ouverte', 'transaction left open');
    }
    return { resultats };
  } catch (e) {
    // VACUUM, CREATE DATABASE et quelques autres refusent de tourner dans une transaction
    if ((e as { code?: string }).code === '25001' && c.atomique && c.ecriture && c.instructions.length === 1) {
      await p.client.query('ROLLBACK');
      return executer(p, { ...c, atomique: false }, arret);
    }
    throw traduireErreurPg(e, { instruction: Math.min(rang, c.instructions.length - 1) }, c.delai);
  }
}

const TABLES_MAX = 500;

/** Tables, vues, colonnes et clés, en une seule question au serveur. */
const SCHEMA = `
WITH t AS (
  SELECT c.oid, c.relname, c.relkind, c.reltuples, n.nspname, pg_catalog.pg_table_is_visible(c.oid) AS visible
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'v', 'm', 'p', 'f') AND NOT c.relispartition AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
    AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
  ORDER BY NOT pg_catalog.pg_table_is_visible(c.oid), n.nspname, c.relname LIMIT ${TABLES_MAX}
)
SELECT json_build_object(
  'tables', (SELECT json_agg(json_build_object(
      'id', t.oid::text, 'schema', CASE WHEN t.visible THEN NULL ELSE t.nspname END, 'nom', t.relname,
      'genre', CASE WHEN t.relkind IN ('v', 'm') THEN 'vue' ELSE 'table' END,
      'lignes', CASE WHEN t.relkind <> 'v' AND t.reltuples >= 0 THEN t.reltuples::bigint END)) FROM t),
  'colonnes', (SELECT json_agg(json_build_object(
      'table', a.attrelid::text, 'nom', a.attname, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod), 'obligatoire', a.attnotnull,
      'cle', EXISTS (SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY (i.indkey))) ORDER BY a.attrelid, a.attnum)
    FROM pg_catalog.pg_attribute a JOIN t ON t.oid = a.attrelid WHERE a.attnum > 0 AND NOT a.attisdropped),
  'cles', (SELECT json_agg(json_build_object(
      'table', k.conrelid::text, 'vers', k.confrelid::text,
      'colonnes', (SELECT json_agg(a.attname ORDER BY x.rang) FROM unnest(k.conkey) WITH ORDINALITY x (num, rang) JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.num),
      'cibles', (SELECT json_agg(a.attname ORDER BY x.rang) FROM unnest(k.confkey) WITH ORDINALITY x (num, rang) JOIN pg_catalog.pg_attribute a ON a.attrelid = k.confrelid AND a.attnum = x.num)) ORDER BY k.conname)
    FROM pg_catalog.pg_constraint k JOIN t ON t.oid = k.conrelid WHERE k.contype = 'f' AND k.conparentid = 0)
)::text AS schema`;

interface SchemaBrut {
  tables: (Pick<TableSchema, 'schema' | 'nom' | 'genre' | 'lignes'> & { id: string })[] | null;
  colonnes: { table: string; nom: string; type: string; obligatoire: boolean; cle: boolean }[] | null;
  cles: { table: string; vers: string; colonnes: string[]; cibles: string[] }[] | null;
}

async function lireSchema(p: Poste, delai: number): Promise<TableSchema[]> {
  const reponses = (await p.client.query(`SET statement_timeout = ${delai}; ${SCHEMA}`)) as unknown as { rows: { schema: string }[] }[];
  const brut = JSON.parse(reponses[1]!.rows[0]!.schema) as SchemaBrut;
  const tables = (brut.tables ?? []).map(({ id, ...t }) => ({ id, table: { ...t, colonnes: [], cles: [] } as TableSchema }));
  const parId = new Map(tables.map((t) => [t.id, t.table]));
  for (const { table, ...c } of brut.colonnes ?? []) parId.get(table)?.colonnes.push(c);
  for (const k of brut.cles ?? []) {
    const vers = parId.get(k.vers);
    if (vers) parId.get(k.table)?.cles.push({ colonnes: k.colonnes, table: vers.nom, cibles: k.cibles } satisfies CleEtrangere);
  }
  return tables.map((t) => t.table);
}

export async function repondrePg(c: Exclude<CommandePg, CommandeArreter>, localPermis: boolean, arret: AbortSignal): Promise<ReponsesPg[keyof ReponsesPg]> {
  if (c.action === 'oublier') {
    oublier(c.cle);
    return { fait: true };
  }
  return avecClient(c.acces, c.delai, localPermis, arret, async (p) => {
    try {
      switch (c.action) {
        case 'essayer':
          return { version: (await p.client.query<{ server_version: string }>('SHOW server_version')).rows[0]!.server_version };
        case 'executer':
          return await executer(p, c, arret);
        case 'schema':
          return { tables: await lireSchema(p, c.delai) };
        case 'valider':
          for (const [k, texte] of c.instructions.entries()) {
            const e = await new Promise<Error | null>((fini) => p.client.query(new Analyse(texte, fini) as unknown as pg.Submittable));
            if (e) throw traduireErreurPg(e, { instruction: k });
          }
          return { valide: true };
      }
    } catch (e) {
      throw traduireErreurPg(e, {}, c.delai);
    }
  });
}
