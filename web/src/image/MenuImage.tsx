/** Menu « Exporter » des panneaux Blocs et Wireframe. */

import { Menu } from '../composants/Menu.tsx';
import { nomDeFichier, useDocuments } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';
import { enregistrerDessin } from './fichier.ts';
import type { Dessin } from './fichier.ts';

/** Laisse la page se redessiner après un changement. */
export const prochaineImage = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

interface Props {
  /** Complète le nom du fichier : « blocs » ou « wireframe ». */
  vue: string;
  inactif: boolean;
  dessiner: () => Promise<Dessin | null>;
}

export function MenuImage({ vue, inactif, dessiner }: Props) {
  const t = useTextes();
  const exporter = async (format: 'png' | 'svg') => {
    // Sans sélection : ni liseré, ni champs ouverts sur l'image
    useDocuments.getState().choisir(null, 'ouverture');
    const d = await dessiner();
    if (d) await enregistrerDessin(d, `${nomDeFichier()}-${vue}`, format);
  };
  return (
    <Menu
      cote="droite"
      entrees={[
        { texte: t.image.png, inactive: inactif, faire: () => void exporter('png') },
        { texte: t.image.svg, inactive: inactif, faire: () => void exporter('svg') },
      ]}
    >
      {t.resultat.exporter}
    </Menu>
  );
}
