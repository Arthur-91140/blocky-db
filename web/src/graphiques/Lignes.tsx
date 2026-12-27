/** Les lignes de la base derrière un point, dans une fenêtre. */

import type { ResultatLu } from '@blocky-db/graphiques';
import type { Resultat } from '@blocky-db/serveur/api';
import { useEffect, useState } from 'react';
import type { ErreurApi } from '../api.ts';
import { Dehors } from '../composants/Dehors.tsx';
import { Dialogue } from '../composants/Dialogue.tsx';
import { enErreurApi } from '../etat/execution.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { Tableau } from '../resultats/Resultats.tsx';
import type { Terrain } from './terrain.ts';
import { Souci } from './VueGraphique.tsx';

/** Le tableau du site veut aussi savoir combien de temps il a fallu : ici, peu importe. */
export const enResultat = (r: ResultatLu): Resultat => ({ colonnes: r.colonnes.map((c) => ({ ...c, table: null })), lignes: r.lignes as Resultat['lignes'], tronque: r.tronque, modifiees: null, duree: 0 });

export function LignesDerriere({ terrain, sql, titre, fermer }: { terrain: Terrain; sql: string; titre: string; fermer: () => void }) {
  const t = useTextes();
  const [lues, setLues] = useState<Resultat | null>(null);
  const [erreur, setErreur] = useState<ErreurApi | null>(null);
  useEffect(() => {
    const arret = new AbortController();
    if (!terrain.executer) return;
    terrain.executer(sql, arret.signal).then((r) => arret.signal.aborted || setLues(enResultat(r)), (e: unknown) => arret.signal.aborted || setErreur(enErreurApi(e)));
    return () => arret.abort();
  }, [sql, terrain]);
  return (
    <Dehors><Dialogue titre={titre} fermer={fermer} large>
      {!terrain.executer && <p>{t.graphiques.lignesFigees}</p>}
      {terrain.executer && !lues && !erreur && <p className="doux">{t.commun.chargement}</p>}
      {erreur && <Souci erreur={erreur} colonnes={terrain.depart.colonnes} depart={terrain.depart} />}
      {lues && (
        <>
          <p className="doux nombre">{t.resultat.lignes(nombre(lues.lignes.length), lues.lignes.length > 1)}</p>
          <div className="lignes-derriere"><Tableau resultat={lues} serre /></div>
        </>
      )}
    </Dialogue></Dehors>
  );
}
