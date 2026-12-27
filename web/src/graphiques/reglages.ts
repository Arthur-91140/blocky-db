/** Modifications d'un graphique : changer de type, poser une colonne, régler un détail. Rien ici ne touche à la page. */

import { EMPLACEMENTS, LIGNE, champsDe, colonneDe, estAnnee, estIdentifiant, estMesure, pasConseille } from '@blocky-db/graphiques';
import type { Calcul, Champ, ColonneLue, Emplacement, Format, Graphique, Repere, Role, Type } from '@blocky-db/graphiques';

/** Le même objet, sans les champs vidés. */
function sansVide<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0))) as T;
}

export const avecFormat = (g: Graphique, f: { [K in keyof Format]?: Format[K] | undefined }): Graphique => sansVide({ ...g, format: sansVide({ ...g.format, ...f }) as Format });

export const avecReperes = (g: Graphique, reperes: Repere[]): Graphique => {
  const { reperes: _, ...reste } = g;
  return reperes.length ? { ...reste, reperes } : reste;
};

// ------------------------------------------------------------------ ce qu'une colonne permet

/** Vrai si cette colonne a sa place dans cet emplacement. */
export function convient(e: Emplacement, champ: Pick<Champ, 'colonne' | 'calcul'>, colonnes: readonly ColonneLue[]): boolean {
  if (champ.colonne === LIGNE) return e.accepte === 'mesure';
  const c = colonneDe(colonnes, champ.colonne);
  // Une colonne disparue garde sa place : la requête la rendra peut-être de nouveau
  if (!c) return true;
  switch (e.accepte) {
    case 'dimension': return c.genre !== 'autre';
    case 'date': return c.genre === 'date';
    case 'mesure': return true;
    case 'nombre': return c.genre === 'nombre' || (c.genre === 'date' && (e.role === 'x' || e.role === 'y'));
  }
}

const calculNaturel = (c: ColonneLue): Calcul => (c.genre !== 'nombre' || estIdentifiant(c) ? 'distincts' : /moy|avg|mean|prix|price|taux|rate|ratio|note|score|age\b|duree|minutes/i.test(c.nom) ? 'moyenne' : 'somme');

/** Vrai si le graphique réunit déjà des lignes. */
const reunit = (g: Graphique) => Object.values(g.champs).flat().some((c) => c.calcul ?? c.pas ?? c.tranche);

/** Une colonne prête à entrer dans un emplacement, avec le calcul ou le regroupement qui lui va. */
export function preparer(g: Graphique, e: Emplacement, colonne: string, colonnes: readonly ColonneLue[]): Champ {
  if (colonne === LIGNE) return { colonne, calcul: 'compte' };
  const c = colonneDe(colonnes, colonne);
  if (!c) return { colonne };
  if (e.accepte === 'mesure') {
    const brut = champsDe(g, 'y').length > 0 && !reunit(g) && c.genre === 'nombre';
    return { colonne, ...(brut ? {} : { calcul: calculNaturel(c) }) };
  }
  if ((e.accepte === 'dimension' || e.accepte === 'date') && c.genre === 'date' && c.min !== undefined && c.max !== undefined) {
    const separe = reunit(g) || champsDe(g, 'y').length === 0 || e.role !== 'x';
    return { colonne, ...(separe ? { pas: g.type === 'calendrier' ? 'jour' : pasConseille(c.min, c.max, c.forme ?? 'jour', c.distinctes * 2) } : {}) };
  }
  // Un nombre qui prend des centaines de valeurs ne fait pas des catégories : on le coupe en tranches
  if (e.accepte === 'dimension' && c.genre === 'nombre' && !estAnnee(c) && c.distinctes > 40 && c.min !== undefined && c.max !== undefined && c.max > c.min) {
    const large = 10 ** Math.floor(Math.log10((c.max - c.min) / 8));
    return { colonne, tranche: [1, 2, 5, 10].map((n) => n * large).find((n) => (c.max! - c.min!) / n <= 20) ?? large * 10 };
  }
  return { colonne };
}

export const emplacementDe = (type: Type, role: Role): Emplacement | undefined => EMPLACEMENTS[type].find((e) => e.role === role);

// ------------------------------------------------------------------ champs

const avecChamps = (g: Graphique, role: Role, champs: Champ[]): Graphique => {
  const { [role]: _, ...autres } = g.champs;
  return { ...g, champs: champs.length ? { ...autres, [role]: champs } : autres };
};

export function poserChamp(g: Graphique, role: Role, champ: Champ, rang?: number): Graphique {
  const e = emplacementDe(g.type, role);
  if (!e) return g;
  const champs = [...champsDe(g, role)];
  if (rang !== undefined) champs[rang] = champ;
  // Une seule place : la nouvelle colonne prend celle de l'ancienne
  else if (champs.length >= e.max) champs[e.max - 1] = champ;
  else champs.push(champ);
  return avecChamps(g, role, champs);
}

export const retirerChamp = (g: Graphique, role: Role, rang: number): Graphique => avecChamps(g, role, champsDe(g, role).filter((_, k) => k !== rang));

export function modifierChamp(g: Graphique, role: Role, rang: number, c: { [K in keyof Champ]?: Champ[K] | undefined }): Graphique {
  return avecChamps(g, role, champsDe(g, role).map((x, k) => (k === rang ? sansVide({ ...x, ...c }) as Champ : x)));
}

/** Déplace un champ d'un emplacement à l'autre, en l'y adaptant. */
export function deplacerChamp(g: Graphique, de: { role: Role; rang: number }, vers: Role, colonnes: readonly ColonneLue[], rang?: number): Graphique {
  const champ = champsDe(g, de.role)[de.rang];
  const e = emplacementDe(g.type, vers);
  if (!champ || !e || !convient(e, champ, colonnes)) return g;
  if (de.role === vers) {
    const champs = champsDe(g, vers).filter((_, k) => k !== de.rang);
    champs.splice(rang ?? champs.length, 0, champ);
    return avecChamps(g, vers, champs);
  }
  const depouille = retirerChamp(g, de.role, de.rang);
  const meme = emplacementDe(g.type, de.role)?.accepte === e.accepte;
  return poserChamp(depouille, vers, meme ? champ : { ...preparer(depouille, e, champ.colonne, colonnes), ...(champ.nom ? { nom: champ.nom } : {}) });
}

/** Où va une colonne sur laquelle on clique : d'abord ce qui manque, puis ce qui enrichit. */
export function placeNaturelle(g: Graphique, colonne: ColonneLue): Role | null {
  const libres = EMPLACEMENTS[g.type].filter((e) => champsDe(g, e.role).length < e.max && convient(e, { colonne: colonne.nom }, [colonne]));
  const mesure = estMesure(colonne);
  const va = (e: Emplacement) => (mesure ? e.accepte === 'mesure' || e.accepte === 'nombre' : e.accepte === 'dimension' || e.accepte === 'date');
  const vide = (e: Emplacement) => champsDe(g, e.role).length === 0;
  // Une deuxième mesure rejoint la première : on les compare avant de les cacher dans une infobulle
  const voisine = mesure ? libres.find((e) => e.role === 'y' && va(e)) : undefined;
  return (libres.find((e) => e.min > 0 && vide(e) && va(e)) ?? voisine ?? libres.find((e) => vide(e) && va(e)) ?? libres.find(va) ?? libres[0])?.role ?? null;
}

// ------------------------------------------------------------------ type

/** Change de type en gardant tout ce qui peut l'être, et complète ce qui manque. */
export function avecType(g: Graphique, type: Type, colonnes: readonly ColonneLue[]): Graphique {
  if (type === g.type) return g;
  const places = EMPLACEMENTS[type];
  const champs: Graphique['champs'] = {};
  const pris = new Set<Champ>();
  const anciens = Object.entries(g.champs) as [Role, Champ[]][];
  for (const e of places) {
    const avant = emplacementDe(g.type, e.role);
    // Un nombre lu point par point et une catégorie n'ont pas le même sens, même au même endroit
    const gardes = champsDe(g, e.role).filter((c) => convient(e, c, colonnes) && !(e.accepte === 'nombre' && avant?.accepte === 'dimension') && !(e.accepte === 'dimension' && avant?.accepte === 'nombre')).slice(0, e.max);
    if (gardes.length === 0) continue;
    champs[e.role] = gardes;
    for (const c of gardes) pris.add(c);
  }
  const suite: Graphique = { ...g, type, champs };
  const restants = anciens.flatMap(([, l]) => l).filter((c) => !pris.has(c));
  const employees = () => new Set(Object.values(suite.champs).flat().map((c) => c.colonne));
  for (const e of places) {
    while (champsDe(suite, e.role).length < e.min) {
      const ancien = restants.find((c) => c.colonne !== LIGNE && convient(e, c, colonnes) && (e.accepte === 'mesure' || e.accepte === 'nombre' ? estNombre(colonnes, c.colonne) : !estNombre(colonnes, c.colonne)));
      const deja = employees();
      const colonne = ancien?.colonne ?? choisir(e, colonnes, deja);
      if (colonne === undefined) break;
      if (ancien) restants.splice(restants.indexOf(ancien), 1);
      const neuf = preparer(suite, e, colonne, colonnes);
      suite.champs = { ...suite.champs, [e.role]: [...champsDe(suite, e.role), { ...neuf, ...(ancien?.nom ? { nom: ancien.nom } : {}) }] };
    }
  }
  // Le nom qui servait de catégorie désigne maintenant chaque point
  if (type === 'nuage' || type === 'bulles' || type === 'points') {
    const nom = restants.find((c) => colonneDe(colonnes, c.colonne)?.genre === 'texte');
    if (nom && champsDe(suite, 'detail').length === 0) suite.champs = { ...suite.champs, detail: [{ colonne: nom.colonne, ...(nom.nom ? { nom: nom.nom } : {}) }] };
    // Regrouper par point ou n'en rien faire : un seul champ calculé ne suffit pas à décider pour les autres
    if (!champsDe(suite, 'detail').length) suite.champs = sansCalculs(suite.champs);
  }
  if (type === 'calendrier') suite.champs = { ...suite.champs, x: champsDe(suite, 'x').map((c) => ({ ...c, pas: 'jour' as const })) };
  if (type === 'calendrier' || type === 'pays') suite.champs = { ...suite.champs, y: champsDe(suite, 'y').map((c) => (c.calcul || c.colonne === LIGNE ? c : { ...c, calcul: calculNaturel(colonneDe(colonnes, c.colonne)!) })) };
  return suite;
}

const estNombre = (colonnes: readonly ColonneLue[], nom: string) => {
  const c = colonneDe(colonnes, nom);
  return c !== undefined && c.genre === 'nombre' && !estAnnee(c);
};

const sansCalculs = (champs: Graphique['champs']): Graphique['champs'] =>
  Object.fromEntries(Object.entries(champs).map(([role, l]) => [role, l.map(({ calcul: _, ...c }) => c)]));

/** Colonne qui remplit un emplacement resté vide : de préférence une qu'on ne voit pas encore. */
function choisir(e: Emplacement, colonnes: readonly ColonneLue[], deja: ReadonlySet<string>): string | undefined {
  const possibles = colonnes.filter((c) => convient(e, { colonne: c.nom }, colonnes));
  const note = (c: ColonneLue) => {
    const nombreux = e.accepte === 'dimension' && c.distinctes > 60 ? 1 : 0;
    const contre = (e.accepte === 'mesure' || e.accepte === 'nombre' ? !estMesure(c) : c.genre === 'nombre' && !estAnnee(c)) ? 2 : 0;
    const coordonnee = (e.role === 'latitude' && !/^lat/i.test(c.nom)) || (e.role === 'longitude' && !/^(?:lon|lng)/i.test(c.nom)) ? 8 : 0;
    return (deja.has(c.nom) ? 4 : 0) + contre + nombreux + coordonnee;
  };
  const meilleure = possibles.sort((a, b) => note(a) - note(b))[0];
  if (e.accepte === 'mesure' && (!meilleure || !estMesure(meilleure))) return LIGNE;
  return meilleure?.nom;
}

/** Vrai si « Autres » a un sens : réunir des moyennes déjà faites n'en donnerait pas la moyenne. */
export const peutReunir = (g: Graphique): boolean => champsDe(g, 'y').every((c) => c.calcul !== undefined);
