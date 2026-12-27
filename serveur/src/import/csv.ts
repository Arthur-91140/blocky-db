/**
 * Lecture de fichiers CSV : encodage, séparateur et guillemets devinés.
 *
 * Tout se lit en flux. Un fichier de 200 Mo ne tient pas dans la mémoire
 * accordée à un processus d'exécution.
 */

import { closeSync, openSync, readSync } from 'node:fs';

const SEPARATEURS = [',', ';', '\t', '|'];
const MORCEAU = 256 * 1024;

/** Contenu d'un fichier texte, morceau par morceau. La marque d'ordre des octets est retirée. */
export function* morceaux(fichier: string, encodage: string): Generator<string> {
  const decodeur = new TextDecoder(encodage, { fatal: encodage === 'utf-8' });
  const tampon = Buffer.allocUnsafe(MORCEAU);
  const f = openSync(fichier, 'r');
  try {
    for (let lus = readSync(f, tampon); lus > 0; lus = readSync(f, tampon)) yield decodeur.decode(tampon.subarray(0, lus), { stream: true });
    yield decodeur.decode();
  } finally {
    closeSync(f);
  }
}

/** UTF-8 si tout le fichier s'y prête, sinon l'encodage d'Excel sous Windows. */
export function devinerEncodage(fichier: string): string {
  const debut = Buffer.alloc(2);
  const f = openSync(fichier, 'r');
  readSync(f, debut);
  closeSync(f);
  if (debut[0] === 0xff && debut[1] === 0xfe) return 'utf-16le';
  if (debut[0] === 0xfe && debut[1] === 0xff) return 'utf-16be';
  try {
    for (const _ of morceaux(fichier, 'utf-8'));
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}

/** Découpe un texte CSV en lignes de champs. Les lignes vides sont ignorées. */
export function* lireCsv(texte: Iterable<string>, separateur: string): Generator<string[]> {
  let ligne: string[] = [];
  let champ = '';
  /** `apres` : on vient de lire un guillemet dans un champ cité, qui le ferme ou annonce son double. */
  let etat: 'debut' | 'libre' | 'cite' | 'apres' = 'debut';
  for (const m of texte) {
    let i = 0;
    while (i < m.length) {
      if (etat === 'cite') {
        const fin = m.indexOf('"', i);
        champ += fin < 0 ? m.slice(i) : m.slice(i, fin);
        if (fin < 0) break;
        etat = 'apres';
        i = fin + 1;
        continue;
      }
      const c = m[i]!;
      if (c === '"' && etat !== 'libre') {
        if (etat === 'apres') champ += '"';
        etat = 'cite';
        i++;
      } else if (c === separateur) {
        ligne.push(champ);
        champ = '';
        etat = 'debut';
        i++;
      } else if (c === '\n' || c === '\r') {
        // Entre \r et \n, la ligne est vide : elle ne compte pas
        if (ligne.length > 0 || etat !== 'debut') {
          ligne.push(champ);
          yield ligne;
          ligne = [];
          champ = '';
          etat = 'debut';
        }
        i++;
      } else {
        let fin = i + 1;
        while (fin < m.length && m[fin] !== separateur && m[fin] !== '\n' && m[fin] !== '\r') fin++;
        champ += m.slice(i, fin);
        etat = 'libre';
        i = fin;
      }
    }
  }
  if (ligne.length > 0 || etat !== 'debut') {
    ligne.push(champ);
    yield ligne;
  }
}

/** Le séparateur qui découpe les premières lignes en un même nombre de champs, le plus grand possible. */
export function devinerSeparateur(debut: string): string {
  let meilleur = ',';
  let score = 0;
  for (const s of SEPARATEURS) {
    const lignes = [...lireCsv([debut], s)].slice(0, 30);
    // La dernière a pu être coupée
    if (lignes.length > 2) lignes.pop();
    const largeur = lignes[0]?.length ?? 1;
    if (largeur < 2) continue;
    const regulieres = lignes.filter((l) => l.length === largeur).length / lignes.length;
    const points = regulieres * 100 + Math.min(largeur, 50);
    if (points > score) [meilleur, score] = [s, points];
  }
  return meilleur;
}
