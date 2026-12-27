/** Prépare un script : le découpe et dit ce qu'il fait, sans l'exécuter. */

import { decouperEnInstructions, lire, nature } from '@blocky-db/sql';
import type { Dialecte, Nature } from '@blocky-db/sql';

export interface Script {
  instructions: { texte: string; nature: Nature }[];
  ecrit: boolean;
  /** Le script ouvre ou ferme lui-même ses transactions. */
  gereSesTransactions: boolean;
}

function natureDe(texte: string, dialecte: Dialecte): Nature {
  try {
    const lue = lire(texte, { dialecte, tolerant: true })[0];
    if (lue) return nature(lue, dialecte);
  } catch {
    // Illisible pour nous : on se fie au premier mot, le moteur aura le dernier
  }
  return nature({ type: 'instruction_libre', texte }, dialecte);
}

export function preparer(sql: string, dialecte: Dialecte): Script {
  let morceaux: { texte: string }[];
  try {
    morceaux = decouperEnInstructions(sql, dialecte);
  } catch {
    // Guillemet jamais refermé, par exemple : le moteur dira lui-même ce qui ne va pas
    return { instructions: [{ texte: sql, nature: 'lecture' }], ecrit: false, gereSesTransactions: false };
  }
  const instructions = morceaux.map(({ texte }) => ({ texte, nature: natureDe(texte, dialecte) }));
  return {
    instructions,
    ecrit: instructions.some((i) => i.nature === 'ecriture' || i.nature === 'structure'),
    gereSesTransactions: instructions.some((i) => i.nature === 'transaction'),
  };
}
