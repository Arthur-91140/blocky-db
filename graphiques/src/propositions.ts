/** Propose des graphiques d'après les colonnes d'un résultat, le plus parlant d'abord. */

import { estAnnee, estIdentifiant, estMesure } from './colonnes.ts';
import type { ColonneLue } from './colonnes.ts';
import { pasConseille } from './dates.ts';
import { LIGNE } from './description.ts';
import type { Calcul, Champ, Graphique } from './description.ts';
import { cleDe, valeurDe } from './valeurs.ts';
import type { ResultatLu } from './valeurs.ts';

const NOMBRE: Champ = { colonne: LIGNE, calcul: 'compte' };
/** Au-delà, des couleurs ne se distinguent plus. */
const SERIES_MAX = 8;
const PROPOSITIONS_MAX = 8;

const LATITUDE = /^lat(?:itude)?$/i;
const LONGITUDE = /^(?:lon|lng|long|longitude)$/i;
const PAYS = /^(?:pays|country|nation|etat|state)$|(?:^|_)(?:pays|country)$/i;
/** Une moyenne ou un prix ne s'additionnent pas. */
const MOYENNE = /moy|avg|mean|median|prix|price|tarif|taux|rate|ratio|note|rating|pourcent|percent|age\b|temperature|duree|minutes|score/i;

const calculDe = (c: ColonneLue): Calcul => (MOYENNE.test(c.nom) ? 'moyenne' : 'somme');

export function proposer(r: ResultatLu, colonnes: readonly ColonneLue[]): Graphique[] {
  if (r.lignes.length === 0) return [];
  const mesures = colonnes.filter((c) => estMesure(c) && c.distinctes > 0);
  const dates = colonnes.filter((c) => c.genre === 'date' && c.distinctes > 0);
  const annees = colonnes.filter(estAnnee);
  const textes = colonnes.filter((c) => (c.genre === 'texte' || c.genre === 'booleen') && c.distinctes > 0 && !estIdentifiant(c));
  const [m0] = mesures;
  const propositions: Graphique[] = [];
  const poser = (type: Graphique['type'], champs: Graphique['champs'], reste: Omit<Graphique, 'type' | 'champs'> = {}) => propositions.push({ type, champs, ...reste });

  /** Plusieurs lignes ont les mêmes valeurs dans ces colonnes : il faut les réunir. */
  const repete = (...noms: ColonneLue[]): boolean => {
    const rangs = noms.map((n) => colonnes.indexOf(n));
    const vues = new Set<string>();
    return r.lignes.some((l) => {
      const cle = rangs.map((k) => cleDe(valeurDe(l[k]))).join('\u0000');
      if (vues.has(cle)) return true;
      vues.add(cle);
      return false;
    });
  };
  const mesure = (c: ColonneLue, reunir: boolean): Champ => ({ colonne: c.nom, ...(reunir ? { calcul: calculDe(c) } : {}) });
  const autres = (reunir: boolean, sauf = 1) => mesures.slice(sauf, sauf + 4).map((c) => mesure(c, reunir));
  const enPlus = (champs: Champ[]) => (champs.length ? { infobulle: champs } : {});
  /** Des lignes à réunir se comptent, sauf si leur mesure s'additionne : un prix moyen n'est pas ce qu'on cherche d'abord. */
  const compter = (reunir: boolean) => !m0 || (reunir && calculDe(m0) === 'moyenne');
  /** Une part doit pouvoir s'ajouter aux autres pour faire un tout. */
  const quantite = (reunir: boolean): Champ => (compter(reunir) ? NOMBRE : mesure(m0!, reunir));

  if (r.lignes.length === 1 && !r.tronque) {
    for (const m of mesures.slice(0, 4)) poser('chiffre', { y: [{ colonne: m.nom }] });
    return propositions;
  }

  const [lat, lon] = [colonnes.find((c) => c.genre === 'nombre' && LATITUDE.test(c.nom)), colonnes.find((c) => c.genre === 'nombre' && LONGITUDE.test(c.nom))];
  if (lat && lon) {
    const reste = mesures.find((c) => c !== lat && c !== lon);
    poser('points', { latitude: [{ colonne: lat.nom }], longitude: [{ colonne: lon.nom }], ...(reste ? { taille: [{ colonne: reste.nom }] } : {}), ...(textes[0] ? { detail: [{ colonne: textes[0].nom }] } : {}) });
  }

  // Une évolution dans le temps se lit d'abord comme telle
  const temps = dates[0] ?? annees[0];
  const serie = textes.find((c) => c.distinctes > 1 && c.distinctes <= SERIES_MAX);
  if (temps && temps.distinctes > 1) {
    // Il faut assez de lignes pour que chaque série ait sa courbe, et non quelques points perdus
    const dense = serie && r.lignes.length >= (m0 ? 0.6 * Math.min(temps.distinctes, 100) : 60) * serie.distinctes;
    const separee = serie && dense && repete(temps) ? serie : undefined;
    const reunir = repete(temps, ...(separee ? [separee] : [])) || !m0;
    const pas = temps.genre === 'date' && reunir ? { pas: pasConseille(temps.min!, temps.max!, temps.forme!, r.lignes.length / (separee?.distinctes ?? 1)) } : {};
    const x: Champ = { colonne: temps.nom, ...pas };
    const semblables = m0 && !separee ? mesures.filter((c) => echelle(c) / echelle(m0) < 10 && echelle(m0) / echelle(c) < 10).slice(0, 4) : mesures.slice(0, 1);
    const y = compter(reunir) ? [NOMBRE] : semblables.filter((c) => !reunir || calculDe(c) === 'somme').map((c) => mesure(c, reunir));
    const champs = { x: [x], y, ...(separee ? { serie: [{ colonne: separee.nom }] } : {}), ...(compter(reunir) && m0 && !separee ? enPlus(autres(reunir, 0)) : {}) };
    poser('lignes', champs);
    poser('barres', { ...champs, y: y.slice(0, 1) }, separee ? { format: { empilement: 'empile' } } : {});
    if (temps.genre === 'date' && temps.forme !== 'mois' && temps.max! - temps.min! > 60 * 86_400_000) poser('calendrier', { x: [{ colonne: temps.nom, pas: 'jour' }], y: [quantite(true)] });
    if (temps.genre === 'date' && temps.forme === 'instant' && reunir) {
      poser('chaleur', { x: [{ colonne: temps.nom, pas: 'heure_jour' }], serie: [{ colonne: temps.nom, pas: 'jour_semaine' }], y: [NOMBRE] });
    }
  }

  // Le texte qui distingue le mieux les lignes, sans en faire une liste illisible
  const nom = textes.filter((c) => c.distinctes > 1).sort((a, b) => Number(a.distinctes > 60) - Number(b.distinctes > 60) || colonnes.indexOf(a) - colonnes.indexOf(b))[0];
  if (nom) {
    const second = textes.find((c) => c !== nom && c.distinctes > 1 && c.distinctes <= SERIES_MAX);
    const croise = second && repete(nom) ? second : undefined;
    const reunir = repete(nom, ...(croise ? [croise] : [])) || !m0;
    const y = [quantite(reunir)];
    const champs = { x: [{ colonne: nom.nom }], y, ...(croise ? { serie: [{ colonne: croise.nom }] } : {}), ...enPlus(autres(reunir, compter(reunir) ? 0 : 1)) };
    if (PAYS.test(nom.nom)) poser('pays', { x: [{ colonne: nom.nom }], y: [quantite(repete(nom))] });
    poser('barres', champs, croise ? { format: { empilement: 'empile' } } : {});
    if (croise) poser('chaleur', { x: [{ colonne: nom.nom }], serie: [{ colonne: croise.nom }], y });
    const positives = !m0 || (m0.min ?? 0) >= 0;
    if (nom.distinctes <= 6 && positives) poser('secteurs', { x: [{ colonne: nom.nom }], y: [quantite(repete(nom))] });
    if (nom.distinctes > 6 && positives) poser('treemap', { x: [{ colonne: nom.nom }], y: [quantite(repete(nom))] });
  }

  const [m1, m2] = [mesures[1], mesures[2]];
  if (m0 && m1 && r.lignes.length > 4) {
    const champs = {
      x: [{ colonne: m0.nom }], y: [{ colonne: m1.nom }], ...(serie ? { serie: [{ colonne: serie.nom }] } : {}), ...(nom && nom !== serie ? { detail: [{ colonne: nom.nom }] } : {}),
    };
    poser('nuage', champs);
    if (m2 && (m2.min ?? 0) >= 0) poser('bulles', { ...champs, taille: [{ colonne: m2.nom }] });
  }
  if (m0 && m0.distinctes > 12) {
    poser('histogramme', { x: [{ colonne: m0.nom }] });
    if (nom && nom.distinctes <= 20 && repete(nom)) poser('boites', { x: [{ colonne: nom.nom }], y: [{ colonne: m0.nom }] });
  }
  if (propositions.length === 0 && m0) poser('barres', { x: [{ colonne: (annees[0] ?? colonnes[0]!).nom }], y: [mesure(m0, repete(annees[0] ?? colonnes[0]!))] });
  // Rien à mesurer, rien à compter par nom : il reste le nombre de lignes
  if (propositions.length === 0) poser('chiffre', { y: [NOMBRE] });
  return propositions.slice(0, PROPOSITIONS_MAX);
}

const echelle = (c: ColonneLue) => Math.max(Math.abs(c.min ?? 0), Math.abs(c.max ?? 0)) || 1;
