/** Requêtes ouvertes, et le bouton qui lance celle qu'on regarde. */

import { useState } from 'react';
import { useDocuments } from '../etat/documents.ts';
import { useExecution, useExecutions } from '../etat/execution.ts';
import { useTextes } from '../etat/preferences.ts';
import { Croix, Lecture, Plus } from './Icones.tsx';

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

export function Onglets() {
  const t = useTextes();
  const { onglets, actif, activer, ajouter, fermer, renommer } = useDocuments();
  const [renomme, setRenomme] = useState<string | null>(null);
  const execution = useExecution();
  const lancer = useExecutions((e) => e.lancer);
  const enCours = execution?.etat === 'encours';

  return (
    <div className="onglets">
      <div className="onglets-liste" role="tablist">
        {onglets.map((o) => {
          const nom = o.nom || t.onglets.sansTitre;
          if (renomme === o.id) {
            const valider = (valeur: string) => {
              renommer(o.id, valeur);
              setRenomme(null);
            };
            return (
              <input
                key={o.id}
                className="onglet-saisie"
                defaultValue={o.nom}
                aria-label={t.onglets.nom}
                autoFocus
                maxLength={80}
                size={Math.max(8, o.nom.length)}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => valider(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') valider(e.currentTarget.value);
                  if (e.key === 'Escape') setRenomme(null);
                }}
              />
            );
          }
          return (
            <div key={o.id} className="onglet" data-actif={o.id === actif}>
              <button
                type="button"
                role="tab"
                aria-selected={o.id === actif}
                title={t.onglets.renommer}
                onClick={() => activer(o.id)}
                onDoubleClick={() => setRenomme(o.id)}
                onKeyDown={(e) => e.key === 'F2' && setRenomme(o.id)}
                onAuxClick={(e) => e.button === 1 && fermer(o.id)}
              >
                {nom}
              </button>
              <button type="button" className="onglet-fermer" aria-label={t.onglets.fermer(nom)} onClick={() => fermer(o.id)}>
                <Croix />
              </button>
            </div>
          );
        })}
        <button type="button" className="bouton icone" aria-label={t.onglets.nouveau} title={t.onglets.nouveau} onClick={() => ajouter()}>
          <Plus />
        </button>
      </div>
      <span className="doux onglets-raccourci">{MAC ? t.execution.raccourciMac : t.execution.raccourci}</span>
      <button type="button" className="bouton fort" disabled={enCours} onClick={() => void lancer()}>
        <Lecture />
        {enCours ? t.execution.enCours : t.execution.executer}
      </button>
    </div>
  );
}
