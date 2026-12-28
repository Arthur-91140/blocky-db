/** Ce que sait faire un processus d'exécution. Rien ici ne rend la main : c'est Ateliers qui l'interrompt au besoin. */

import type { CleEtrangere, ColonneSchema, TableSchema } from '@blocky-db/sql';
import type { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { TableauEcrit } from '../commun/ecriture.ts';
import { ErreurMoteur, enCellule } from '../commun/resultat.ts';
import type { Cellule, Resultat } from '../commun/resultat.ts';
import { devinerEncodage, morceaux } from '../import/csv.ts';
import { decouperScript } from '../import/decoupage.ts';
import { decrire, verser } from '../import/tableaux.ts';
import { changeLesDefinitions, changerLesDefinitions, ouvreLesDefinitions } from './definition.ts';
import { ouvrir, traduireErreur } from './gardien.ts';
import type { BaseGardee } from './gardien.ts';
import type { Commande, CommandeExecuter, CommandeScript, CommandeVerser, Reponses } from './protocole.ts';

/** Compression des grands tableaux : au-delà, le temps passé ne se rattrape plus en transport. */
const NIVEAU = 4;

const enNom = (nom: string) => `"${nom.replaceAll('"', '""')}"`;

function lancer(db: DatabaseSync, sql: string, { lignesMax, poidsMax, complet, enJson }: CommandeExecuter): Resultat {
  const debut = performance.now();
  const s = db.prepare(sql);
  const colonnes = s.columns().map((c) => ({ nom: c.name, table: c.table, type: c.type ?? '' }));
  const avant = Number(Object.values(db.prepare('SELECT total_changes()').get()!)[0]);
  const lignes: Cellule[][] = [];
  const ecrit = enJson && colonnes.length ? new TableauEcrit() : null;
  let tronque = false;

  if (colonnes.length === 0) s.run();
  else {
    s.setReturnArrays(true);
    s.setReadBigInts(true);
    let poids = 0;
    for (const brute of s.iterate() as Iterable<unknown>) {
      if ((ecrit?.nombre ?? lignes.length) >= lignesMax || poids >= poidsMax) {
        tronque = true;
        break;
      }
      const ligne = (brute as unknown[]).map((v) => {
        const c = enCellule(v, complet ? Infinity : undefined);
        poids += c.poids;
        return c.cellule;
      });
      if (ecrit) ecrit.ajouter(ligne);
      else lignes.push(ligne);
    }
  }
  const modifiees = Number(Object.values(db.prepare('SELECT total_changes()').get()!)[0]) - avant;
  const lecture = /^\s*(?:select|with|values|explain|pragma)\b/i.test(sql) && modifiees === 0;
  const reste = { colonnes, tronque, modifiees: lecture ? null : modifiees, duree: performance.now() - debut };
  return { ...reste, lignes, ...(ecrit ? { json: gzipSync(ecrit.finir(reste), { level: NIVEAU }) } : {}) };
}

const sansTableau = (modifiees: number | null, duree = 0): Resultat => ({ colonnes: [], lignes: [], tronque: false, modifiees, duree });

/** Exécute une instruction après l'autre, en prenant à part celles qui changent les définitions des tables. */
function suivre(base: BaseGardee, c: CommandeExecuter): (sql: string) => Resultat {
  let ouvertes = false;
  return (sql) => {
    const reglage = c.ecriture ? ouvreLesDefinitions(sql) : null;
    if (reglage !== null) {
      ouvertes = reglage;
      return sansTableau(null);
    }
    if (!ouvertes || !changeLesDefinitions(sql)) return lancer(base.db, sql, c);
    const debut = performance.now();
    const tables = changerLesDefinitions(base, sql);
    return sansTableau(tables, performance.now() - debut);
  };
}

function executer(c: CommandeExecuter): Reponses['executer'] {
  const base = ouvrir(c.fichier, { ecriture: c.ecriture, tailleMax: c.tailleMax });
  const { db, refus, fermer } = base;
  const passer = suivre(base, c);
  const resultats: Resultat[] = [];
  let rang = 0;
  try {
    if (c.atomique) db.exec('BEGIN');
    for (; rang < c.instructions.length; rang++) resultats.push(passer(c.instructions[rang]!));
    if (c.atomique) db.exec('COMMIT');
    else if (db.isTransaction) throw new ErreurMoteur('transaction_ouverte', 'transaction left open');
    return { resultats };
  } catch (e) {
    throw traduireErreur(e, refus(), { instruction: Math.min(rang, c.instructions.length - 1) });
  } finally {
    // Fermer annule d'office ce qui n'a pas été validé
    fermer();
  }
}

export function lireSchema(db: DatabaseSync): TableSchema[] {
  const liste = db.prepare('PRAGMA table_list').all() as { schema: string; name: string; type: string }[];
  return liste
    .filter((t) => t.schema === 'main' && t.type !== 'shadow' && !t.name.startsWith('sqlite_'))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((t) => {
      const infos = db.prepare(`PRAGMA table_xinfo(${enNom(t.name)})`).all() as {
        name: string; type: string; notnull: number; pk: number; hidden: number;
      }[];
      const colonnes: ColonneSchema[] = infos
        .filter((k) => k.hidden !== 1)
        .map((k) => ({ nom: k.name, type: k.type, cle: k.pk > 0, obligatoire: k.notnull === 1 }));
      const liens = db.prepare(`PRAGMA foreign_key_list(${enNom(t.name)})`).all() as {
        id: number; seq: number; table: string; from: string; to: string | null;
      }[];
      const cles = new Map<number, CleEtrangere>();
      for (const l of liens.sort((a, b) => a.id - b.id || a.seq - b.seq)) {
        const cle = cles.get(l.id) ?? { colonnes: [], table: l.table, cibles: [] };
        cle.colonnes.push(l.from);
        if (l.to !== null) cle.cibles.push(l.to);
        cles.set(l.id, cle);
      }
      let lignes: number | null = null;
      if (t.type === 'table' && liste.length <= 200) {
        lignes = Number(Object.values(db.prepare(`SELECT COUNT(*) FROM ${enNom(t.name)}`).get()!)[0]);
      }
      return { schema: null, nom: t.name, genre: t.type === 'view' ? 'vue' : 'table', colonnes, cles: [...cles.values()], lignes };
    });
}

function schema(fichier: string): Reponses['schema'] {
  const { db, refus, fermer } = ouvrir(fichier, { ecriture: false });
  try {
    return { tables: lireSchema(db) };
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

function verifier(fichier: string): Reponses['verifier'] {
  const { db, refus, fermer } = ouvrir(fichier, { ecriture: true });
  try {
    const bilan = Object.values(db.prepare('PRAGMA quick_check(1)').get()!)[0];
    if (bilan !== 'ok') throw new ErreurMoteur('fichier', String(bilan));
    db.setAuthorizer(null);
    // Un seul fichier par base : pas de journal WAL à côté
    db.exec('PRAGMA journal_mode = DELETE');
    return { tables: lireSchema(db).length };
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

function valider(fichier: string, instructions: string[]): Reponses['valider'] {
  const { db, refus, fermer } = ouvrir(fichier, { ecriture: false });
  let rang = 0;
  try {
    let ouvertes = false;
    for (; rang < instructions.length; rang++) {
      const sql = instructions[rang]!;
      const reglage = ouvreLesDefinitions(sql);
      ouvertes = reglage ?? ouvertes;
      // Un changement de définition ne se contrôle qu'en l'exécutant
      if (reglage === null && !(ouvertes && changeLesDefinitions(sql))) db.prepare(sql);
    }
    return { valide: true };
  } catch (e) {
    throw traduireErreur(e, refus(), { instruction: rang });
  } finally {
    fermer();
  }
}

function reparer(fichier: string): Reponses['reparer'] {
  const { db, refus, fermer } = ouvrir(fichier, { ecriture: true });
  try {
    // La première lecture suffit : SQLite rejoue alors son journal d'annulation
    db.prepare('SELECT COUNT(*) FROM sqlite_schema').get();
    return { fait: true };
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

function script(c: CommandeScript): Reponses['script'] {
  const { db, refus, fermer } = ouvrir(c.fichier, { ecriture: true, tailleMax: c.tailleMax, neuve: true });
  try {
    for (const m of decouperScript(morceaux(c.script, devinerEncodage(c.script)))) db.exec(m);
    // Un export de SQLite ouvre et ferme déjà sa transaction
    if (db.isTransaction) db.exec('COMMIT');
    return { tables: lireSchema(db).length };
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

async function verserDans(c: CommandeVerser): Promise<Reponses['verser']> {
  const { db, refus, fermer } = ouvrir(c.fichier, { ecriture: true, tailleMax: c.tailleMax });
  try {
    return { lignes: await verser(db, c.tableau, c.tables) };
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

export async function repondre(c: Commande): Promise<Reponses[keyof Reponses]> {
  switch (c.action) {
    case 'executer':
      return executer(c);
    case 'schema':
      return schema(c.fichier);
    case 'verifier':
      return verifier(c.fichier);
    case 'valider':
      return valider(c.fichier, c.instructions);
    case 'reparer':
      return reparer(c.fichier);
    case 'script':
      return script(c);
    case 'decrire':
      return { feuilles: await decrire(c.tableau, c.langue) };
    case 'verser':
      return verserDans(c);
  }
}
