/** Couleurs des graphiques, lues dans la feuille de style. */

export interface Couleurs {
  series: string[];
  fond: string;
  plan: string;
  survol: string;
  texte: string;
  doux: string;
  ligne: string;
  douce: string;
  fil: string;
  bien: string;
  mal: string;
}

export const TEINTES = 12;
/** Au-delà, deux teintes se confondent trop facilement : un tireté s'y ajoute. */
export const TEINTES_SURES = 8;

/** Sert quand la feuille de style n'est pas encore là. */
const DEFAUT: Couleurs = {
  series: ['#d946ef', '#0d9488', '#ea580c', '#0891b2', '#ef4444', '#8b5cf6', '#16a34a', '#6366f1', '#a16207', '#0284c7', '#e11d48', '#65a30d'],
  fond: '#ffffff', plan: '#f7f8f8', survol: '#eff1f1', texte: '#15191a', doux: '#5b6466', ligne: '#d6dada', douce: '#e9ecec', fil: '#7c8688', bien: '#15803d', mal: '#c62828',
};

/** La construction du site abrège `#ffffff` en `#fff` : les mélanges ont besoin des six chiffres. */
const enSixChiffres = (c: string): string => (/^#[0-9a-f]{3}$/i.test(c) ? `#${[...c.slice(1)].map((x) => x + x).join('')}` : c);

export function lireCouleurs(): Couleurs {
  const s = getComputedStyle(document.documentElement);
  const lire = (nom: string, defaut: string) => {
    const lue = enSixChiffres(s.getPropertyValue(`--${nom}`).trim());
    return /^#[0-9a-f]{6}$/i.test(lue) ? lue : defaut;
  };
  return {
    series: DEFAUT.series.map((c, k) => lire(`donnee-${k + 1}`, c)),
    fond: lire('fond', DEFAUT.fond), plan: lire('plan', DEFAUT.plan), survol: lire('survol', DEFAUT.survol), texte: lire('texte', DEFAUT.texte),
    doux: lire('texte-doux', DEFAUT.doux), ligne: lire('ligne', DEFAUT.ligne), douce: lire('ligne-douce', DEFAUT.douce), fil: lire('fil', DEFAUT.fil),
    bien: lire('bien', DEFAUT.bien), mal: lire('mal', DEFAUT.mal),
  };
}

// ------------------------------------------------------------------ mélanges

type Triplet = [number, number, number];

const lineaire = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const ecran = (c: number) => Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));

/** Espace OKLab : un pas y représente le même écart pour l'œil, d'un bout à l'autre. */
function enLab(hexa: string): Triplet {
  const [r, v, b] = [1, 3, 5].map((k) => lineaire(Number.parseInt(hexa.slice(k, k + 2), 16) / 255)) as Triplet;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * v + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * v + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * v + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function enHexa([clarte, a, b]: Triplet): string {
  const l = (clarte + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (clarte - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (clarte - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.round(ecran(c) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Mélange deux couleurs ; `part` est celle de la seconde. */
export function melanger(a: string, b: string, part: number): string {
  const [x, y] = [enLab(a), enLab(b)];
  return enHexa(x.map((v, k) => v + (y[k]! - v) * part) as Triplet);
}

/** Échelle d'une seule teinte : presque le fond pour rien, et de plus en plus marquée. */
export function echelle(teinte: string, { fond, texte }: Pick<Couleurs, 'fond' | 'texte'>, pas = 7): string[] {
  return Array.from({ length: pas }, (_, k) => {
    const t = k / (pas - 1);
    return t <= 0.6 ? melanger(fond, teinte, 0.12 + (0.88 * t) / 0.6) : melanger(teinte, texte, ((t - 0.6) / 0.4) * 0.55);
  });
}

/** Échelle à deux sens, de part et d'autre d'un gris neutre. */
export function divergente({ series, fond, texte, fil }: Couleurs): string[] {
  const [moins, plus] = [series[1]!, series[2]!];
  const milieu = melanger(fond, fil, 0.18);
  return [melanger(moins, texte, 0.35), moins, melanger(milieu, moins, 0.45), milieu, melanger(milieu, plus, 0.45), plus, melanger(plus, texte, 0.35)];
}

/** Encre lisible sur une surface colorée. */
export const encreSur = (hexa: string): string => (enLab(hexa)[0] > 0.66 ? '#15191a' : '#ffffff');

export const transparente = (hexa: string, opacite: number): string => `${hexa}${Math.round(opacite * 255).toString(16).padStart(2, '0')}`;
