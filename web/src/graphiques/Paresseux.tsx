/**
 * Ce que l'éditeur connaît des graphiques sans les charger : la bascule, les exports,
 * et des panneaux qui n'arrivent qu'à leur première ouverture.
 */

import { Suspense, lazy } from 'react';
import type { FunctionComponent } from 'react';
import type { Entree } from '../composants/Menu.tsx';
import { useCompte } from '../etat/compte.ts';
import { useDisposition } from '../etat/disposition.ts';
import { nomDeFichier, useOnglet } from '../etat/documents.ts';
import { dessine, place, useGraphiqueMontre, useGraphiques } from '../etat/graphiques.ts';
import { usePartage } from '../etat/partage.ts';
import { useTextes } from '../etat/preferences.ts';
import { Bascule } from './Formulaire.tsx';
import { enregistrerLesValeurs } from './valeurs.ts';

type Panneau = typeof import('./Panneau.tsx');

function aLaDemande<P extends object>(choisir: (m: Panneau) => FunctionComponent<P>): FunctionComponent<P> {
  const Charge = lazy(async () => ({ default: choisir(await import('./Panneau.tsx')) })) as unknown as FunctionComponent<P>;
  return (props) => <Suspense fallback={null}><Charge {...props} /></Suspense>;
}
export const VuePanneauGraphique = aLaDemande((m) => m.VuePanneauGraphique);
export const BarreGraphique = aLaDemande((m) => m.BarreGraphique);
export const ActionsGraphique = aLaDemande((m) => m.ActionsGraphique);

/** Entrées d'export propres au graphique. */
export function useExports(): Entree[] {
  const t = useTextes();
  const annoncer = useCompte((c) => c.annoncer);
  const image = async (format: 'png' | 'svg') => {
    const [c, cadre] = [dessine.current, place.current];
    if (!c || !cadre) return;
    try {
      const [{ imageDuGraphique }, { enregistrerDessin }] = await Promise.all([import('./image.ts'), import('../image/fichier.ts')]);
      await enregistrerDessin(await imageDuGraphique(c, cadre), `${nomDeFichier()}-${t.graphiques.graphique.toLowerCase()}`, format);
    } catch {
      annoncer(t.graphiques.imageRatee);
    }
  };
  return [
    { texte: t.image.png, faire: () => void image('png') }, { texte: t.image.svg, faire: () => void image('svg') },
    { texte: t.graphiques.valeursCsv, faire: () => dessine.current && enregistrerLesValeurs(dessine.current, `${nomDeFichier()}-valeurs`) },
  ];
}

/** Passe du tableau au graphique, dans le panneau Résultat. */
export function BasculeResultat() {
  const t = useTextes().graphiques;
  const { id } = useOnglet();
  const montrer = useGraphiques((g) => g.montrer);
  const montre = useGraphiqueMontre();
  const detache = useDisposition((d) => d.visibles.includes('graphique'));
  const photo = usePartage((p) => p.ouvert?.photo);
  // Une photo ne contient que ce qui était à l'écran : le tableau ou le graphique
  if (detache || photo) return null;
  return <Bascule nom={t.affichage} valeur={montre ? 'graphique' : 'tableau'} choix={[['tableau', t.tableau], ['graphique', t.graphique]]} changer={(v) => montrer(id, v === 'graphique')} />;
}
