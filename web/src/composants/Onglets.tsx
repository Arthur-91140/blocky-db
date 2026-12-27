/** Requêtes ouvertes, et le bouton qui lance celle qu'on regarde. */

import { useEffect, useState } from 'react';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution, useExecutions } from '../etat/execution.ts';
import { effacerLesFermees, fermerLaRequete } from '../etat/fermeture.ts';
import { useTextes } from '../etat/preferences.ts';
import { aller } from '../etat/route.ts';
import { useSources } from '../etat/sources.ts';
import { Arret, Croix, Horloge, Lecture, Plus } from './Icones.tsx';
import { Menu } from './Menu.tsx';

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Une requête plus courte n'a pas besoin d'être arrêtée : le bouton ne change pas sous la souris. */
const AVANT_ARRET = 400;

/** Lance la requête, ou l'arrête si elle dure. */
function BoutonExecuter() {
  const t = useTextes();
  const actif = useDocuments((d) => d.actif);
  const donnees = useSources((s) => s.donnees);
  const execution = useExecution();
  const { lancer, arreter } = useExecutions();
  const [longue, setLongue] = useState<typeof execution>(undefined);
  const enCours = execution?.etat === 'encours';

  useEffect(() => {
    if (!enCours) return;
    const minuterie = setTimeout(() => setLongue(execution), AVANT_ARRET);
    return () => clearTimeout(minuterie);
  }, [enCours, execution]);

  if (enCours && longue === execution) {
    return (
      <button type="button" className="bouton cadre" onClick={() => arreter(actif)}>
        <Arret />
        {t.execution.arreter}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="bouton fort"
      disabled={enCours || !donnees}
      title={donnees ? undefined : t.partage.sansDonnees}
      // Un double clic sur « Arrêter » ne doit pas relancer la requête
      onClick={(e) => e.detail < 2 && void lancer()}
    >
      <Lecture />
      {enCours ? t.execution.enCours : t.execution.executer}
    </button>
  );
}

/** Les requêtes fermées, tant qu'il y en a. */
function MenuFermees() {
  const t = useTextes().onglets;
  const { fermes, rouvrir } = useDocuments();
  if (fermes.length === 0) return null;
  return (
    <Menu
      cote="droite"
      classe="bouton icone"
      etiquette={t.fermees}
      fleche={false}
      entrees={[
        { genre: 'titre', texte: t.fermees },
        ...fermes.map((o) => ({ texte: o.nom || t.sansTitre, aide: o.sql.replace(/\s+/g, ' ').trim().slice(0, 60), faire: () => rouvrir(o.id) })),
        { genre: 'filet' },
        { texte: t.effacerFermees, faire: effacerLesFermees },
      ]}
    >
      <span title={t.fermees}><Horloge /></span>
    </Menu>
  );
}

/** Une requête venue d'une tuile y retourne d'un clic. */
function RetourALaTuile() {
  const t = useTextes().dashboards;
  const o = useOnglet();
  const [enCours, setEnCours] = useState(false);
  if (!o.tuile) return null;
  const rendre = async () => {
    setEnCours(true);
    const { rendreALaTuile } = await import('../dashboards/editeur.ts');
    await rendreALaTuile(o).finally(() => setEnCours(false));
  };
  return (
    <>
      <button type="button" className="bouton" onClick={() => aller({ page: 'dashboards', id: o.tuile!.dashboard })}>{t.retour}</button>
      <button type="button" className="bouton cadre" disabled={enCours} onClick={() => void rendre()}>{t.mettreAJour}</button>
    </>
  );
}

export function Onglets() {
  const t = useTextes();
  const { onglets, actif, lecture, activer, ajouter, renommer } = useDocuments();
  const [renomme, setRenomme] = useState<string | null>(null);

  return (
    <div className="onglets">
      <div className="onglets-liste" role="tablist">
        {onglets.map((o) => {
          const nom = o.nom || t.onglets.sansTitre;
          if (renomme === o.id && !lecture) {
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
                title={lecture ? undefined : t.onglets.renommer}
                onClick={() => activer(o.id)}
                onDoubleClick={() => setRenomme(o.id)}
                onKeyDown={(e) => e.key === 'F2' && setRenomme(o.id)}
                onAuxClick={(e) => e.button === 1 && !lecture && fermerLaRequete(o.id)}
              >
                {nom}
              </button>
              {!lecture && (
                <button type="button" className="onglet-fermer" aria-label={t.onglets.fermer(nom)} onClick={() => fermerLaRequete(o.id)}>
                  <Croix />
                </button>
              )}
            </div>
          );
        })}
        {!lecture && (
          <button type="button" className="bouton icone" aria-label={t.onglets.nouveau} title={t.onglets.nouveau} onClick={() => ajouter()}>
            <Plus />
          </button>
        )}
      </div>
      {!lecture && <RetourALaTuile />}
      {!lecture && <MenuFermees />}
      <span className="doux onglets-raccourci">{MAC ? t.execution.raccourciMac : t.execution.raccourci}</span>
      <BoutonExecuter />
    </div>
  );
}
