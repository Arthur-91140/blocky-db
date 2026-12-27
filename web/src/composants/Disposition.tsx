/** Panneaux libres : on les déplace par leur titre, on tire leurs bords, on les masque. */

import { DockviewReact } from 'dockview-react';
import type { IDockviewHeaderActionsProps, IDockviewPanelHeaderProps } from 'dockview-react';
import { useEffect, useState } from 'react';
import type { FunctionComponent } from 'react';
import { ActionsResultat, ResumeResultat } from '../resultats/Actions.tsx';
import { Resultats } from '../resultats/Resultats.tsx';
import { BarreGraphique, VuePanneauGraphique } from '../graphiques/Paresseux.tsx';
import { EditeurSql } from '../sql/EditeurSql.tsx';
import { ActionsSql } from '../sql/Actions.tsx';
import { ActionsIa, VueIa } from '../ia/Panneau.tsx';
import { ActionsBlocs } from '../blocs/Actions.tsx';
import { VueBlocs } from '../blocs/VueBlocs.tsx';
import { ActionsWireframe } from '../wireframe/Actions.tsx';
import { VueWireframe } from '../wireframe/VueWireframe.tsx';
import { VueSchema } from '../schema/VueSchema.tsx';
import { useDisposition } from '../etat/disposition.ts';
import type { Panneau } from '../etat/disposition.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { protegerActions, protegerPanneau } from './Filet.tsx';
import { Croix } from './Icones.tsx';

const COMPOSANTS: Record<Panneau, FunctionComponent> = {
  blocs: protegerPanneau(VueBlocs),
  wireframe: protegerPanneau(VueWireframe),
  schema: protegerPanneau(VueSchema),
  sql: protegerPanneau(EditeurSql),
  resultat: protegerPanneau(Resultats),
  graphique: protegerPanneau(VuePanneauGraphique),
  ia: protegerPanneau(VueIa),
};

const ACTIONS: Partial<Record<Panneau, FunctionComponent>> = {
  blocs: protegerActions(ActionsBlocs),
  wireframe: protegerActions(ActionsWireframe),
  sql: protegerActions(ActionsSql),
  resultat: protegerActions(ActionsResultat),
  graphique: protegerActions(BarreGraphique),
  ia: protegerActions(ActionsIa),
};
const RESUMES: Partial<Record<Panneau, FunctionComponent>> = { resultat: protegerActions(ResumeResultat) };

function Titre({ api }: IDockviewPanelHeaderProps) {
  const t = useTextes().panneaux;
  const nom = t[api.id as Panneau];
  return (
    <div className="panneau-titre">
      <span>{nom}</span>
      <button
        type="button"
        aria-label={t.masquer(nom)}
        title={t.masquer(nom)}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          api.close();
        }}
      >
        <Croix />
      </button>
    </div>
  );
}

/** Panneau affiché dans un groupe, suivi quand il change. */
function usePanneauActif({ api, activePanel }: IDockviewHeaderActionsProps): Panneau | undefined {
  const [id, setId] = useState(activePanel?.id);
  useEffect(() => {
    const suivi = api.onDidActivePanelChange((e) => setId(e.panel?.id));
    return () => suivi.dispose();
  }, [api]);
  return (activePanel?.id ?? id) as Panneau | undefined;
}

function BarreDroite(props: IDockviewHeaderActionsProps) {
  const id = usePanneauActif(props);
  const Actions = id && ACTIONS[id];
  return <div className="panneau-actions">{Actions && <Actions />}</div>;
}

function BarreGauche(props: IDockviewHeaderActionsProps) {
  const id = usePanneauActif(props);
  const Resume = id && RESUMES[id];
  return Resume ? <div className="panneau-resume"><Resume /></div> : null;
}

function Vide() {
  const t = useTextes();
  const reinitialiser = useDisposition((d) => d.reinitialiser);
  return (
    <div className="panneaux-vides">
      <p>{t.panneaux.aucun}</p>
      <button type="button" className="lien" onClick={reinitialiser}>{t.entete.dispositionOrigine}</button>
    </div>
  );
}

export function Disposition() {
  const brancher = useDisposition((d) => d.brancher);
  const sombre = usePreferences((p) => p.sombre);
  return (
    <DockviewReact
      theme={{ name: 'etabli', className: 'dockview-theme-etabli', colorScheme: sombre ? 'dark' : 'light', dndTabIndicator: 'line' }}
      components={COMPOSANTS}
      defaultTabComponent={Titre}
      rightHeaderActionsComponent={BarreDroite}
      leftHeaderActionsComponent={BarreGauche}
      watermarkComponent={Vide}
      disableFloatingGroups
      onReady={(e) => brancher(e.api)}
    />
  );
}
