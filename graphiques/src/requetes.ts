/**
 * Les requêtes qui nourrissent un graphique.
 *
 * Elles enveloppent celle de l'utilisateur sans y toucher :
 *   SELECT … FROM (sa requête) AS source GROUP BY …
 * La base calcule ainsi sur toutes les lignes, et non sur celles du tableau.
 */

import { binaire, copier, ecrireExpression, ecrireNom, ecrireRequete, ecrireTexte, estAgregat, libre, lire, nombre, parcourirExpressions, requeteALEtape, texte } from '@blocky-db/sql';
import type { Dialecte, Expression, Requete } from '@blocky-db/sql';
import { colonneDe } from './colonnes.ts';
import type { ColonneLue, Genre } from './colonnes.ts';
import { ecrireInstant, formeDuPas } from './dates.ts';
import type { Forme } from './dates.ts';
import { EMPLACEMENTS, LIGNE, champsDe, estCycle } from './description.ts';
import type { Calcul, Champ, Graphique, Pas, Role, Type } from './description.ts';
import type { Valeur } from './valeurs.ts';

export interface Depart {
  /** Une seule instruction de lecture, sans point-virgule. */
  sql: string;
  dialecte: Dialecte;
  colonnes: readonly ColonneLue[];
}

/** Ne garde que certaines lignes : clic sur un graphique, descente d'un niveau. */
export interface Filtre {
  colonne: string;
  pas?: Pas;
  tranche?: number;
  valeurs: Valeur[];
  /** Écarte ces valeurs au lieu de les garder. */
  sauf?: boolean;
}

/** Partie d'un axe, bornes comprises. Une date s'y compte en millisecondes. */
export interface Zone {
  colonne: string;
  de: number;
  a: number;
}

/** Ce qu'on regarde du graphique en ce moment. Rien de cela ne se garde. */
export interface Vue {
  /** Rang du champ montré, quand l'axe a plusieurs niveaux. */
  niveau?: number;
  filtres?: readonly Filtre[];
  zones?: readonly Zone[];
}

/** Une colonne de ce que la requête du graphique renvoie. */
export interface Sortie {
  role: Role;
  champ: Champ;
  genre: Genre;
  forme?: Forme;
  /** Calcul réellement fait, absent pour une valeur telle quelle. */
  calcul?: Calcul;
}

export interface Sorties {
  dimensions: Sortie[];
  mesures: Sortie[];
  regroupe: boolean;
}

export interface Lecture extends Sorties {
  sql: string;
}

/** Marque la catégorie qui réunit le reste, sans la confondre avec une valeur de la base. */
export const AUTRES = '\u0001autres';

const DIMENSIONS: readonly Role[] = ['x', 'vers', 'serie', 'detail', 'multiples'];
/** Tous les niveaux se dessinent à la fois ; ailleurs, on n'en voit qu'un. */
const TOUS_LES_NIVEAUX: ReadonlySet<Type> = new Set(['treemap', 'sunburst']);
/** Une seule valeur en sort, quel que soit le nombre de lignes. */
const UNE_VALEUR: ReadonlySet<Type> = new Set(['chiffre', 'jauge']);
const PAR_POINT: ReadonlySet<Type> = new Set(['nuage', 'bulles', 'points']);

const inconnue = (nom: string): ColonneLue => ({ nom, origine: nom, type: '', genre: 'texte', distinctes: 0, vides: 0, longueur: 0 });

/** Calcul possible sur cette colonne : on n'additionne pas des noms. */
function calculPermis(calcul: Calcul | undefined, champ: Champ, c: ColonneLue): Calcul | undefined {
  if (champ.colonne === LIGNE) return 'compte';
  if (!calcul || calcul === 'compte' || calcul === 'distincts' || c.genre === 'nombre') return calcul;
  return 'compte';
}

/** Ce que le graphique lit : ses dimensions, puis ses valeurs. */
export function sortiesDe(g: Graphique, colonnes: readonly ColonneLue[], { niveau = 0 }: Vue = {}): Sorties {
  const dimensions: Sortie[] = [];
  const mesures: Sortie[] = [];
  for (const { role, max, accepte } of EMPLACEMENTS[g.type]) {
    let poses = champsDe(g, role).slice(0, max);
    if (role === 'x' && max > 1 && !TOUS_LES_NIVEAUX.has(g.type) && poses.length) poses = [poses[Math.min(niveau, poses.length - 1)]!];
    for (const champ of poses) {
      const c = colonneDe(colonnes, champ.colonne) ?? inconnue(champ.colonne);
      if (accepte === 'mesure' || accepte === 'nombre') {
        const calcul = calculPermis(champ.calcul, champ, c);
        mesures.push({ role, champ, genre: calcul || c.genre !== 'date' ? 'nombre' : 'date', ...(calcul ? { calcul } : c.forme ? { forme: c.forme } : {}) });
      } else {
        const date = c.genre === 'date' && !estCycle(champ.pas);
        const forme = date ? (champ.pas && !estCycle(champ.pas) ? formeDuPas(champ.pas) : c.forme) : undefined;
        dimensions.push({ role, champ, genre: c.genre === 'date' && !date ? 'nombre' : c.genre, ...(forme ? { forme } : {}) });
      }
    }
  }
  if (g.type === 'histogramme' || g.type === 'boites') return { dimensions, mesures, regroupe: true };
  if (mesures.length === 0) mesures.push({ role: 'y', champ: { colonne: LIGNE, calcul: 'compte' }, genre: 'nombre', calcul: 'compte' });
  const regroupe = UNE_VALEUR.has(g.type) || g.limite !== undefined || mesures.some((m) => m.calcul) || dimensions.some((d) => d.champ.pas ?? d.champ.tranche);
  if (regroupe) {
    // Dès qu'on regroupe, une valeur sans calcul n'aurait plus de sens
    const defaut: Calcul = PAR_POINT.has(g.type) ? 'moyenne' : 'somme';
    for (const m of mesures) {
      const c = colonneDe(colonnes, m.champ.colonne) ?? inconnue(m.champ.colonne);
      m.calcul ??= calculPermis(defaut, m.champ, c)!;
      m.genre = 'nombre';
    }
  }
  dimensions.sort((a, b) => DIMENSIONS.indexOf(a.role) - DIMENSIONS.indexOf(b.role));
  return { dimensions, mesures, regroupe };
}

// ------------------------------------------------------------------ morceaux de SQL

/** Un nombre à virgule, même rond : entre deux entiers, les bases feraient une division entière. */
const decimal = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

const decaler = (sql: string) => sql.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n');

/** Vrai si toutes les colonnes se désignent par leur nom, sans doute possible. */
const nomsClairs = (colonnes: readonly ColonneLue[]) => colonnes.every((c) => c.nom === c.origine);

export class Ecrivain {
  readonly depart: Depart;
  private readonly pg: boolean;
  /** Ce qui remplace chaque colonne quand on écrit à l'intérieur de la requête, avant qu'elle ne porte ce nom. */
  private readonly operandes: ReadonlyMap<string, string> | null;

  constructor(depart: Depart, operandes: ReadonlyMap<string, string> | null = null) {
    this.depart = depart;
    this.pg = depart.dialecte === 'postgres';
    this.operandes = operandes;
  }

  nom(nom: string): string {
    return ecrireNom(nom, this.depart.dialecte);
  }

  /** Une colonne nue entre guillemets serait lue comme un texte par SQLite si elle n'existait pas. */
  colonne(nom: string): string {
    return this.operandes?.get(nom) ?? `source.${this.nom(nom)}`;
  }

  valeur(v: Valeur): string {
    if (v === null) return 'NULL';
    if (typeof v === 'boolean') return this.pg ? String(v).toUpperCase() : String(Number(v));
    return typeof v === 'number' ? String(v) : ecrireTexte(v);
  }

  /** La requête d'origine, à citer dans un WITH. `rang` numérote ses lignes. */
  cte(rang = false): string {
    const { sql, colonnes } = this.depart;
    const noms = nomsClairs(colonnes) ? '' : ` (${[...colonnes.map((c) => c.nom), ...(rang ? ['rang_requete'] : [])].map((n) => this.nom(n)).join(', ')})`;
    const corps = rang ? `SELECT requete.*, ROW_NUMBER() OVER () AS rang_requete\nFROM (\n${decaler(sql)}\n) AS requete` : sql;
    return `source${noms} AS (\n${decaler(corps)}\n)`;
  }

  /** `WITH` et `FROM` qui amènent la requête d'origine, avec d'autres étapes s'il en faut. */
  amener(etapes: string[] = [], rang = false): { avec: string; de: string } {
    if (etapes.length || rang || !nomsClairs(this.depart.colonnes)) return { avec: `WITH ${[this.cte(rang), ...etapes].join(', ')}\n`, de: 'FROM source' };
    return { avec: '', de: `FROM (\n${decaler(this.depart.sql)}\n) AS source` };
  }

  /** Date prête à être découpée, sans fuseau. */
  private date(nom: string): string {
    const c = colonneDe(this.depart.colonnes, nom) ?? inconnue(nom);
    const nue = this.colonne(nom);
    const complete = c.forme === 'mois' ? `${nue} || '-01'` : nue;
    if (this.pg) return /^timestamp$/i.test(c.type) ? nue : `CAST(${complete} AS timestamp)`;
    return c.decalage ? `substr(${complete}, 1, 19)` : complete;
  }

  /** Nombre sur lequel comparer : la valeur, ou les secondes écoulées pour une date. */
  mesurable(nom: string): string {
    if (colonneDe(this.depart.colonnes, nom)?.genre !== 'date') return this.colonne(nom);
    return this.pg ? `CAST(EXTRACT(EPOCH FROM ${this.date(nom)}) AS double precision)` : `unixepoch(${this.date(nom)}, 'subsec')`;
  }

  dimension({ colonne, pas, tranche }: Pick<Champ, 'colonne' | 'pas' | 'tranche'>): string {
    const genre = colonneDe(this.depart.colonnes, colonne)?.genre;
    if (pas && genre === 'date') return this.pg ? this.pasPg(this.date(colonne), pas) : this.pasSqlite(this.date(colonne), pas);
    if (tranche && genre === 'nombre') return `FLOOR(${this.colonne(colonne)} / ${decimal(tranche)}) * ${tranche}`;
    return this.colonne(colonne);
  }

  private pasSqlite(d: string, pas: Pas): string {
    switch (pas) {
      case 'annee': return `strftime('%Y-01-01', ${d})`;
      case 'trimestre': return `strftime('%Y-', ${d}) || printf('%02d', (strftime('%m', ${d}) - 1) / 3 * 3 + 1) || '-01'`;
      case 'mois': return `strftime('%Y-%m-01', ${d})`;
      case 'semaine': return `date(${d}, '-6 days', 'weekday 1')`;
      case 'jour': return `date(${d})`;
      case 'heure': return `strftime('%Y-%m-%d %H:00', ${d})`;
      case 'minute': return `strftime('%Y-%m-%d %H:%M', ${d})`;
      case 'mois_annee': return `CAST(strftime('%m', ${d}) AS INTEGER)`;
      case 'jour_semaine': return `(strftime('%w', ${d}) + 6) % 7 + 1`;
      case 'heure_jour': return `CAST(strftime('%H', ${d}) AS INTEGER)`;
    }
  }

  private pasPg(d: string, pas: Pas): string {
    const debut = (unite: string, forme = 'YYYY-MM-DD') => `to_char(date_trunc('${unite}', ${d}), '${forme}')`;
    switch (pas) {
      case 'annee': return debut('year');
      case 'trimestre': return debut('quarter');
      case 'mois': return debut('month');
      case 'semaine': return debut('week');
      case 'jour': return debut('day');
      case 'heure': return debut('hour', 'YYYY-MM-DD HH24:MI');
      case 'minute': return debut('minute', 'YYYY-MM-DD HH24:MI');
      case 'mois_annee': return `CAST(EXTRACT(MONTH FROM ${d}) AS integer)`;
      case 'jour_semaine': return `CAST(EXTRACT(ISODOW FROM ${d}) AS integer)`;
      case 'heure_jour': return `CAST(EXTRACT(HOUR FROM ${d}) AS integer)`;
    }
  }

  quantile(x: string, part: number): string {
    return this.pg ? `percentile_cont(${part}) WITHIN GROUP (ORDER BY ${x})` : part === 0.5 ? `median(${x})` : `percentile(${x}, ${part * 100})`;
  }

  mesure({ champ, calcul }: Pick<Sortie, 'champ' | 'calcul'>): string {
    if (champ.colonne === LIGNE) return 'COUNT(*)';
    const c = this.colonne(champ.colonne);
    switch (calcul) {
      case undefined: return c;
      case 'compte': return `COUNT(${c})`;
      case 'distincts': return `COUNT(DISTINCT ${c})`;
      case 'somme': return `SUM(${c})`;
      case 'moyenne': return `AVG(${c})`;
      case 'mediane': return this.quantile(c, 0.5);
      case 'min': return `MIN(${c})`;
      case 'max': return `MAX(${c})`;
      case 'ecart_type':
        // SQLite n'a pas d'écart type
        return this.pg ? `stddev_samp(${c})` : `CASE WHEN COUNT(${c}) > 1 THEN sqrt(MAX(0.0, (SUM(${c} * ${c}) - 1.0 * SUM(${c}) * SUM(${c}) / COUNT(${c})) / (COUNT(${c}) - 1))) END`;
    }
  }

  filtre({ valeurs, sauf, ...champ }: Filtre): string {
    // Une tranche se désigne par son rang : sa borne, multipliée, ne tomberait pas toujours juste
    const { tranche } = champ;
    const d = tranche ? `FLOOR(${this.colonne(champ.colonne)} / ${decimal(tranche)})` : this.dimension(champ);
    const pleines = valeurs.filter((v) => v !== null).map((v) => (tranche ? Math.round(Number(v) / tranche) : v));
    const vide = pleines.length < valeurs.length;
    const parmi = pleines.length === 1 ? `${d} = ${this.valeur(pleines[0]!)}` : `${d} IN (${pleines.map((v) => this.valeur(v)).join(', ')})`;
    if (!sauf) return pleines.length === 0 ? `${d} IS NULL` : vide ? `(${parmi} OR ${d} IS NULL)` : parmi;
    const hors = pleines.length === 1 ? `${d} <> ${this.valeur(pleines[0]!)}` : `${d} NOT IN (${pleines.map((v) => this.valeur(v)).join(', ')})`;
    // Sans cela, une case vide ne serait ni gardée ni écartée
    return pleines.length === 0 ? `${d} IS NOT NULL` : vide ? hors : `(${hors} OR ${d} IS NULL)`;
  }

  zone({ colonne, de, a }: Zone): string {
    const c = colonneDe(this.depart.colonnes, colonne);
    if (c?.genre !== 'date') return `${this.colonne(colonne)} BETWEEN ${de} AND ${a}`;
    if (this.pg) return `${this.date(colonne)} BETWEEN '${iso(de)}' AND '${iso(a)}'`;
    return `${this.mesurable(colonne)} BETWEEN ${de / 1000} AND ${a / 1000}`;
  }

  conditions({ filtres = [], zones = [] }: Vue, autres: string[] = []): string {
    const toutes = [...filtres.map((f) => this.filtre(f)), ...zones.map((z) => this.zone(z)), ...autres];
    return toutes.length ? `\nWHERE ${toutes.join('\n  AND ')}` : '';
  }
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 23).replace('T', ' ');

// ------------------------------------------------------------------ requêtes

/** Nom donné à chaque colonne lue. Il ne sert qu'à relire la requête. */
function alias(sorties: readonly Sortie[], nommer: (s: Sortie) => string): string[] {
  const pris = new Set<string>();
  return sorties.map((s) => {
    const base = nommer(s);
    let nom = base;
    for (let n = 2; pris.has(nom.toLowerCase()); n++) nom = `${base}_${n}`;
    pris.add(nom.toLowerCase());
    return nom;
  });
}

const PREFIXES: Record<Calcul, string> = {
  compte: 'nombre', distincts: 'distincts', somme: 'somme', moyenne: 'moyenne', mediane: 'mediane', min: 'min', max: 'max', ecart_type: 'ecart_type',
};
const nomTechnique = ({ champ, calcul }: Sortie): string => {
  if (champ.nom) return champ.nom;
  if (champ.colonne === LIGNE) return 'nombre';
  return calcul ? `${PREFIXES[calcul]}_${champ.colonne}` : champ.colonne;
};

export interface OptionsLecture {
  /** Texte de la catégorie qui réunit le reste. */
  autres?: string;
  nommer?: (s: Sortie) => string;
}

/** La requête d'un graphique ordinaire : une ligne par combinaison de ses dimensions, ou une par ligne de départ. */
export function ecrireLecture(depart: Depart, g: Graphique, vue: Vue = {}, { autres = AUTRES, nommer = nomTechnique }: OptionsLecture = {}): Lecture {
  const e = new Ecrivain(depart);
  const sorties = sortiesDe(g, depart.colonnes, vue);
  const { dimensions, mesures, regroupe } = sorties;
  const toutes = [...dimensions, ...mesures];
  const noms = alias(toutes, nommer);
  const liste = (expressions: string[]) =>
    expressions.map((x, k) => (x === e.colonne(noms[k]!) ? x : `${x} AS ${e.nom(noms[k]!)}`)).join(',\n       ');

  if (!regroupe) {
    const { avec, de } = e.amener();
    const lues = toutes.map((s) => (s.calcul ? e.mesure(s) : e.dimension(s.champ)));
    return { ...sorties, sql: `${avec}SELECT ${liste(lues)}\n${de}${e.conditions(vue)}` };
  }

  const cles = dimensions.map((d) => e.dimension(d.champ));
  const valeurs = mesures.map((m) => e.mesure(m));
  const parRang = g.tri?.par === 'requete' && dimensions.length > 0;
  const etapes: string[] = [];
  const plus: string[] = [];
  const x = cles[0];
  if (g.limite && x !== undefined) {
    const { n, garder, autres: reunir } = g.limite;
    const ordre = { grandes: `${valeurs[0]} DESC NULLS LAST, 1`, petites: `${valeurs[0]} ASC NULLS LAST, 1`, premieres: '1', dernieres: '1 DESC' }[garder];
    etapes.push(`gardes AS (\n${decaler(`SELECT ${x} AS valeur\nFROM source${e.conditions(vue, [`${x} IS NOT NULL`])}\nGROUP BY 1\nORDER BY ${ordre}\nLIMIT ${n}`)}\n)`);
    const dedans = `${x} IN (SELECT valeur FROM gardes)`;
    if (reunir) cles[0] = `CASE WHEN ${dedans} THEN CAST(${x} AS TEXT) ELSE ${ecrireTexte(autres)} END`;
    else plus.push(dedans);
  }
  const { avec, de } = e.amener(etapes, parRang);
  const lues = liste([...cles, ...valeurs]) + (parRang ? ',\n       MIN(source.rang_requete) AS rang_requete' : '');
  const groupes = cles.length ? `\nGROUP BY ${cles.map((_, k) => k + 1).join(', ')}` : '';
  return { ...sorties, sql: `${avec}SELECT ${lues}\n${de}${e.conditions(vue, plus)}${groupes}` };
}

/** Le même regroupement, trié et présenté pour devenir la requête de l'utilisateur. */
export function ecrirePourLaRequete(depart: Depart, g: Graphique, vue: Vue, options: Required<OptionsLecture>): string {
  const { sql, dimensions, mesures, regroupe } = ecrireLecture(depart, { ...g, ...(g.tri?.par === 'requete' ? { tri: { par: 'x', sens: 'asc' } } : {}) }, vue, options);
  if (!regroupe || dimensions.length === 0) return `${sql};`;
  const parValeur = g.tri ? g.tri.par === 'y' : dimensions[0]!.genre === 'texte';
  const sens = (g.tri?.sens ?? (parValeur ? 'desc' : 'asc')) === 'desc' ? ' DESC' : '';
  const ordre = parValeur && mesures.length ? `${dimensions.length + 1}${sens}` : [`1${sens}`, ...dimensions.slice(1).map((_, k) => k + 2)].join(', ');
  return `${sql}\nORDER BY ${ordre};`;
}

/** Expression derrière chaque colonne d'une requête simple. Une valeur agrégée ou calculée sur une fenêtre n'en a pas. */
function operandesDe({ sql, dialecte, colonnes }: Depart): { requete: Requete; operandes: Map<string, string> } | null {
  try {
    const instructions = lire(sql, { dialecte });
    const [instruction] = instructions;
    if (instructions.length !== 1 || instruction?.type !== 'lecture' || instruction.requete.selections.length !== 1) return null;
    const s = instruction.requete.selections[0]!;
    if (!s.source || s.colonnes.some((c) => c.expression.type === 'etoile') || s.colonnes.length !== colonnes.length) return null;
    const operandes = new Map<string, string>();
    s.colonnes.forEach(({ expression }, k) => {
      let simple = true;
      parcourirExpressions(expression, (e) => {
        if (e.type === 'fonction' && (estAgregat(e.nom) || e.fenetre)) simple = false;
      });
      const texte = ecrireExpression(copier(expression), dialecte);
      if (simple) operandes.set(colonnes[k]!.nom, expression.type === 'colonne' ? texte : `(${texte})`);
    });
    return { requete: instruction.requete, operandes };
  } catch {
    return null;
  }
}

/**
 * Fait entrer des filtres dans une requête qui se limite : « les dix jeux les plus
 * joués », filtrée sur un pays, doit donner les dix de ce pays, et non ce qu'il reste
 * de la première liste. Rend la requête et les filtres qui n'ont pas pu y entrer.
 */
export function faireEntrer(depart: Depart, filtres: readonly Filtre[]): { sql: string; reste: Filtre[] } {
  const dehors = { sql: depart.sql, reste: [...filtres] };
  if (filtres.length === 0) return dehors;
  const lue = operandesDe(depart);
  if (!lue || (!lue.requete.limite && !lue.requete.decalage)) return dehors;
  const entrent = filtres.filter((f) => lue.operandes.has(f.colonne));
  if (entrent.length === 0) return dehors;
  const e = new Ecrivain(depart, lue.operandes);
  const requete = copier(lue.requete);
  const s = requete.selections[0]!;
  const conditions = entrent.map((f): Expression => libre(`(${e.filtre(f)})`));
  s.filtre = { type: 'logique', operateur: 'AND', termes: [...(s.filtre ? [s.filtre] : []), ...conditions] };
  return { sql: ecrireRequete(requete, depart.dialecte), reste: filtres.filter((f) => !entrent.includes(f)) };
}

/** La même requête, dont on ne garde que certaines lignes. */
export function ecrireFiltree(depart: Depart, vue: Vue): string {
  const e = new Ecrivain(depart);
  const conditions = e.conditions(vue);
  if (!conditions) return depart.sql;
  const { avec, de } = e.amener();
  return `${avec}SELECT *\n${de}${conditions}`;
}

const enNoeud = (v: Valeur): Expression =>
  v === null ? { type: 'constante', valeur: 'NULL' } : typeof v === 'boolean' ? { type: 'constante', valeur: v ? 'TRUE' : 'FALSE' } : typeof v === 'number' ? nombre(v) : texte(v);

/**
 * Quand la requête regroupe déjà ses lignes, celles qu'on cherche sont d'avant le
 * GROUP BY : derrière « Portal : 41 parties », il y a 41 parties, et non une ligne
 * qui dit 41. Rend null si la requête ne se laisse pas remonter ainsi.
 */
function ecrireOrigine({ sql, dialecte, colonnes }: Depart, { filtres = [], zones = [] }: Vue): string | null {
  if (filtres.length === 0 || zones.length || filtres.some((f) => f.pas || f.tranche || f.sauf)) return null;
  try {
    const [instruction] = lire(sql, { dialecte });
    if (instruction?.type !== 'lecture' || instruction.requete.selections.length !== 1) return null;
    const { requete } = instruction;
    const s = requete.selections[0]!;
    if (s.groupes.length === 0 || !s.source || s.colonnes.some((c) => c.expression.type === 'etoile')) return null;
    const conditions = filtres.map(({ colonne, valeurs }): Expression => {
      const expression = s.colonnes[colonnes.findIndex((c) => c.nom === colonne)]?.expression;
      let agrege = expression === undefined;
      parcourirExpressions(expression, (e) => {
        if (e.type === 'fonction' && (estAgregat(e.nom) || e.fenetre)) agrege = true;
      });
      if (agrege) throw new Error('valeur calculée par le regroupement');
      const termes = valeurs.map((v): Expression =>
        v === null ? { type: 'est_nul', expression: copier(expression!), negation: false } : binaire(copier(expression!), '=', enNoeud(v)),
      );
      return termes.length === 1 ? termes[0]! : { type: 'logique', operateur: 'OR', termes };
    });
    const genre = s.filtre ? 'filtre' : s.jointures.length ? 'jointure' : 'table';
    const origine = requeteALEtape(requete, { id: '', genre, selection: 0, jointure: s.jointures.length - 1 }, dialecte);
    const cible = origine.selections[0]!;
    cible.filtre = { type: 'logique', operateur: 'AND', termes: [...(cible.filtre ? [cible.filtre] : []), ...conditions] };
    return ecrireRequete(origine, dialecte);
  } catch {
    return null;
  }
}

/** Les lignes qui se cachent derrière un point du graphique. */
export function ecrireDetail(depart: Depart, vue: Vue): string {
  const origine = ecrireOrigine(depart, vue);
  if (origine) return origine;
  const e = new Ecrivain(depart);
  const { avec, de } = e.amener();
  return `${avec}SELECT *\n${de}${e.conditions(vue)}`;
}

// ------------------------------------------------------------------ histogrammes et boîtes

/** Nombre, bornes et quartiles d'une colonne, pour choisir la largeur des tranches. */
export function ecrireBornes(depart: Depart, colonne: string, vue: Vue): string {
  const e = new Ecrivain(depart);
  const c = e.colonne(colonne);
  const { avec, de } = e.amener();
  return `${avec}SELECT COUNT(${c}), MIN(${c}), MAX(${c}), ${e.quantile(c, 0.25)}, ${e.quantile(c, 0.75)}\n${de}${e.conditions(vue)}`;
}

/** Nombre de lignes par tranche. Le rang plutôt que la borne : une multiplication par 0,1 n'est jamais exacte. */
export function ecrireHistogramme(depart: Depart, g: Graphique, vue: Vue, largeur: number): string {
  const e = new Ecrivain(depart);
  const { dimensions, mesures } = sortiesDe(g, depart.colonnes, vue);
  const c = e.colonne(mesures[0]!.champ.colonne);
  const { avec, de } = e.amener();
  const cles = [`CAST(FLOOR(${c} / ${decimal(largeur)}) AS BIGINT)`, ...dimensions.map((d) => e.dimension(d.champ))];
  return `${avec}SELECT ${cles.join(', ')}, COUNT(*)\n${de}${e.conditions(vue, [`${c} IS NOT NULL`])}\nGROUP BY ${cles.map((_, k) => k + 1).join(', ')}`;
}

/** Écart au-delà duquel une valeur est montrée à part, en largeurs de boîte (Tukey). */
export const MOUSTACHE = 1.5;

/** Les cinq repères de chaque boîte, puis les valeurs hors des moustaches. */
export function ecrireBoites(depart: Depart, g: Graphique, vue: Vue): { boites: string; ecartes: string } {
  const e = new Ecrivain(depart);
  const { dimensions, mesures } = sortiesDe(g, depart.colonnes, vue);
  const v = e.colonne(mesures[0]!.champ.colonne);
  const d = dimensions[0] ? e.dimension(dimensions[0].champ) : "''";
  const etapes = [
    `points AS (\n${decaler(`SELECT ${d} AS boite, ${v} AS v\nFROM source${e.conditions(vue, [`${v} IS NOT NULL`])}`)}\n)`,
    `quartiles AS (\n${decaler(`SELECT boite, ${e.quantile('v', 0.25)} AS q1, ${e.quantile('v', 0.5)} AS q2, ${e.quantile('v', 0.75)} AS q3, COUNT(*) AS n, AVG(v) AS moyenne\nFROM points\nGROUP BY boite`)}\n)`,
  ];
  const { avec } = e.amener(etapes);
  const lien = 'FROM points\nJOIN quartiles ON quartiles.boite IS NOT DISTINCT FROM points.boite';
  const dedans = `v BETWEEN q1 - ${MOUSTACHE} * (q3 - q1) AND q3 + ${MOUSTACHE} * (q3 - q1)`;
  return {
    boites: `${avec}SELECT points.boite, MIN(CASE WHEN ${dedans} THEN v END), MIN(q1), MIN(q2), MIN(q3), MAX(CASE WHEN ${dedans} THEN v END), MIN(n), MIN(moyenne)\n${lien}\nGROUP BY points.boite`,
    ecartes: `${avec}SELECT points.boite, v\n${lien}\nWHERE NOT (${dedans})`,
  };
}

// ------------------------------------------------------------------ résumés

/** Tranches d'une courbe résumée : au moins une par pixel sur un grand écran. */
export const TRANCHES = 2000;
export const TRANCHES_NUAGE = { x: 240, y: 140 };

/** Trop de points pour être envoyés : minimum, moyenne et maximum de chaque tranche, et le nombre de lignes. */
export function ecrireResume(depart: Depart, g: Graphique, vue: Vue, tranches = TRANCHES): string {
  const e = new Ecrivain(depart);
  const { dimensions, mesures } = sortiesDe(g, depart.colonnes, vue);
  const x = e.mesurable(dimensions[0]!.champ.colonne);
  const separent = dimensions.slice(1).map((d) => e.dimension(d.champ));
  const etapes = [
    `points AS (\n${decaler(`SELECT ${[`${x} AS t`, ...separent.map((s, k) => `${s} AS s${k}`), ...mesures.map((m, k) => `${e.mesure({ champ: m.champ })} AS y${k}`)].join(', ')}\nFROM source${e.conditions(vue, [`${e.colonne(dimensions[0]!.champ.colonne)} IS NOT NULL`])}`)}\n)`,
    'bornes AS (\n  SELECT MIN(t) AS de, MAX(t) AS a FROM points\n)',
  ];
  const { avec } = e.amener(etapes);
  const s = separent.map((_, k) => `s${k}`);
  const resumes = mesures.flatMap((_, k) => [`MIN(y${k})`, `AVG(y${k})`, `MAX(y${k})`]);
  const rang = `CAST(FLOOR(${tranches}.0 * (t - de) / NULLIF(a - de, 0)) AS INTEGER)`;
  return `${avec}SELECT ${[rang, ...s, 'MIN(t)', 'MAX(t)', 'COUNT(*)', ...resumes].join(', ')}\nFROM points CROSS JOIN bornes\nGROUP BY ${[1, ...s.map((_, k) => k + 2)].join(', ')}\nORDER BY 1`;
}

/** Trop de points pour un nuage : combien il y en a dans chaque case d'une grille. */
export function ecrireDensite(depart: Depart, g: Graphique, vue: Vue, { x: nx, y: ny } = TRANCHES_NUAGE): string {
  const e = new Ecrivain(depart);
  const { mesures } = sortiesDe(g, depart.colonnes, vue);
  const [cx, cy] = ['x', 'y'].map((r) => mesures.find((m) => m.role === r) ?? mesures.find((m) => m.role === (r === 'x' ? 'longitude' : 'latitude'))) as [Sortie, Sortie];
  const plein = [cx, cy].map((m) => `${e.colonne(m.champ.colonne)} IS NOT NULL`);
  const etapes = [
    `points AS (\n${decaler(`SELECT ${e.mesurable(cx.champ.colonne)} AS px, ${e.mesurable(cy.champ.colonne)} AS py\nFROM source${e.conditions(vue, plein)}`)}\n)`,
    'bornes AS (\n  SELECT MIN(px) AS x0, MAX(px) AS x1, MIN(py) AS y0, MAX(py) AS y1 FROM points\n)',
  ];
  const { avec } = e.amener(etapes);
  const rang = (v: string, de: string, a: string, n: number) => `CAST(FLOOR(${n - 0.001} * (${v} - ${de}) / NULLIF(${a} - ${de}, 0)) AS INTEGER)`;
  return `${avec}SELECT ${rang('px', 'x0', 'x1', nx)}, ${rang('py', 'y0', 'y1', ny)}, COUNT(*), MIN(x0), MAX(x1), MIN(y0), MAX(y1)\nFROM points CROSS JOIN bornes\nGROUP BY 1, 2`;
}

/** Texte d'une borne de zone, comme la base l'écrirait. */
export const ecrireBorne = (t: number, forme: Forme): string => ecrireInstant(t, forme);
