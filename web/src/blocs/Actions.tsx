/** Actions du panneau des blocs : historique et échelle. */

import * as Blockly from 'blockly/core';
import { useEffect, useState } from 'react';
import { peutRetablir, peutRevenir, useDocuments } from '../etat/documents.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { copierSvg } from '../image/dessin.ts';
import type { Dessin } from '../image/fichier.ts';
import { MenuImage, prochaineImage } from '../image/MenuImage.tsx';
import { espaceCourant } from './VueBlocs.tsx';

/** Revenir et rétablir, communs aux blocs et au wireframe. */
export function Historique() {
  const t = useTextes().blocs;
  const { actif, lecture, revenir, retablir, version } = useDocuments();
  void version;
  if (lecture) return null;
  return (
    <>
      <button type="button" className="bouton" disabled={!peutRevenir(actif)} onClick={revenir}>{t.annuler}</button>
      <button type="button" className="bouton" disabled={!peutRetablir(actif)} onClick={retablir}>{t.retablir}</button>
    </>
  );
}

/** Les blocs sans leurs boutons d'ajout, qui n'ont de sens qu'à l'écran. */
async function dessinerBlocs(): Promise<Dessin | null> {
  const espace = espaceCourant.valeur;
  if (!espace) return null;
  Blockly.getSelected()?.unselect();
  await prochaineImage();
  const contenu = copierSvg(espace.getCanvas(), '.bloc-bouton');
  if (!contenu) return null;
  contenu.removeAttribute('transform');
  const { left, right, top, bottom } = espace.getBlocksBoundingBox();
  return { contenu: [contenu], cadre: { x: left, y: top, largeur: right - left, hauteur: bottom - top }, fond: '--fond' };
}

/** Échelle propre aux blocs, sans le zoom de l'affichage. */
function echelleActuelle(): number {
  const espace = espaceCourant.valeur;
  return espace ? espace.getScale() / espace.options.zoomOptions.startScale : 1;
}

/** Revient à 100 % autour du centre de la vue. `setScale` la décalerait en plus de la largeur de la palette. */
function reprendreLaTaille(): void {
  const espace = espaceCourant.valeur;
  if (espace) espace.zoomCenter(-Math.log(echelleActuelle()) / Math.log(espace.options.zoomOptions.scaleSpeed));
}

export function ActionsBlocs() {
  const t = useTextes().blocs;
  const [echelle, setEchelle] = useState(1);
  const vide = useDocuments((d) => d.lu.instructions.length === 0);
  useEffect(() => {
    const suivre = setInterval(() => setEchelle(echelleActuelle()), 300);
    return () => clearInterval(suivre);
  }, []);
  return (
    <>
      <Historique />
      <button type="button" className="bouton nombre" title={t.zoom} onClick={reprendreLaTaille}>
        {nombre(echelle, { style: 'percent' })}
      </button>
      <MenuImage vue="blocs" inactif={vide} dessiner={dessinerBlocs} />
    </>
  );
}
