/** Actions du panneau des blocs : historique et échelle. */

import { useEffect, useState } from 'react';
import { peutRetablir, peutRevenir, useDocuments } from '../etat/documents.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { espaceCourant } from './VueBlocs.tsx';

/** Revenir et rétablir, communs aux blocs et au wireframe. */
export function Historique() {
  const t = useTextes().blocs;
  const { actif, revenir, retablir, version } = useDocuments();
  void version;
  return (
    <>
      <button type="button" className="bouton" disabled={!peutRevenir(actif)} onClick={revenir}>{t.annuler}</button>
      <button type="button" className="bouton" disabled={!peutRetablir(actif)} onClick={retablir}>{t.retablir}</button>
    </>
  );
}

export function ActionsBlocs() {
  const t = useTextes().blocs;
  const [echelle, setEchelle] = useState(1);
  useEffect(() => {
    const suivre = setInterval(() => setEchelle(espaceCourant.valeur?.getScale() ?? 1), 300);
    return () => clearInterval(suivre);
  }, []);
  return (
    <>
      <Historique />
      <button type="button" className="bouton nombre" title={t.zoom} onClick={() => espaceCourant.valeur?.setScale(1)}>
        {nombre(echelle, { style: 'percent' })}
      </button>
    </>
  );
}
