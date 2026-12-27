/** Découpe un long script SQL en morceaux exécutables, sans le garder en entier en mémoire. */

/** Taille à partir de laquelle un morceau part, dès que l'instruction en cours est finie. */
const ASSEZ = 1024 * 1024;

const FERMETURES: Record<string, string> = { "'": "'", '"': '"', '`': '`', '[': ']', '--': '\n', '/*': '*/' };
const DECLENCHEUR = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*create\s+(?:temp(?:orary)?\s+)?trigger$/i;
const BLANC = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*$/;

/**
 * Place juste après la dernière instruction complète, ou 0.
 *
 * Le corps d'un déclencheur contient des points-virgules : comme SQLite, on
 * attend alors la suite « ; END ; ».
 */
export function finDesInstructions(texte: string): number {
  const motif = /['"`[;]|--|\/\*|\b(?:trigger|end)\b/gi;
  let fin = 0;
  let declencheur = false;
  let point = -1;
  let end = -1;
  for (let m = motif.exec(texte); m; m = motif.exec(texte)) {
    const signe = m[0].toLowerCase();
    if (signe === ';') {
      if (!declencheur || (end >= 0 && BLANC.test(texte.slice(end, m.index)))) {
        fin = motif.lastIndex;
        declencheur = false;
      }
      point = motif.lastIndex;
      end = -1;
    } else if (signe === 'trigger') {
      declencheur ||= m.index - fin < 10_000 && DECLENCHEUR.test(texte.slice(fin, motif.lastIndex));
    } else if (signe === 'end') {
      if (declencheur && point > fin && BLANC.test(texte.slice(point, m.index))) end = motif.lastIndex;
    } else {
      // Un guillemet doublé ferme puis rouvre aussitôt : le résultat est le même
      const ferme = FERMETURES[signe]!;
      const suite = texte.indexOf(ferme, motif.lastIndex);
      if (suite < 0) break;
      motif.lastIndex = suite + ferme.length;
    }
  }
  return fin;
}

export function* decouperScript(texte: Iterable<string>, assez = ASSEZ): Generator<string> {
  let reste = '';
  let seuil = assez;
  for (const m of texte) {
    reste += m;
    if (reste.length < seuil) continue;
    const fin = finDesInstructions(reste);
    if (fin > 0) yield reste.slice(0, fin);
    reste = reste.slice(fin);
    // Une instruction très longue ne doit pas être relue à chaque morceau
    seuil = Math.max(assez, reste.length * 2);
  }
  if (reste.trim()) yield reste;
}
