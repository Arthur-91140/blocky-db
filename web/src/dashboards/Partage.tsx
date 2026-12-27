/** Partage d'un dashboard, et page de celui qu'on a reçu. */

import { useEffect } from 'react';
import { Marque } from '../composants/Icones.tsx';
import { MenusGeneraux } from '../composants/Entete.tsx';
import { montrerLeDashboard, useDashboards } from '../etat/dashboards.ts';
import { creerLeLienDuDashboard, usePartage } from '../etat/partage.ts';
import { useTextes } from '../etat/preferences.ts';
import { estExemple } from '../etat/sources.ts';
import { Partager, peser } from '../partage/Fenetre.tsx';
import { accueillir } from './fichier.ts';
import { compterDans, photographier } from './photo.ts';

export function PartagerLeDashboard({ fermer }: { fermer: () => void }) {
  const textes = useTextes();
  const t = textes.partage;
  const d = useDashboards((x) => x.ouvert)!;
  const lues = d.tuiles.filter((x) => x.source);
  const privees = lues.filter((x) => !estExemple(x.source!));
  // La base d'exemple est la même pour tous : ses tuiles n'ont pas besoin de photo
  const photo = privees.length ? photographier() : null;
  const nommer = (id: string) => {
    const x = d.tuiles.find((y) => y.id === id)!;
    return x.titre || textes.dashboards.genres[x.genre]!;
  };
  return (
    <Partager
      titre={t.titreDashboard} fermer={fermer}
      parts={photo ? Object.entries(photo.tuiles).map(([id, p]) => ({ nom: nommer(id), lignes: compterDans(p), valeurs: 'donnees' in p })) : []}
      creer={async (avec) => {
        if (avec && photo) peser(Object.entries(photo.tuiles).map(([id, p]) => ({ nom: nommer(id), photo: p })), t.tropLourde);
        return creerLeLienDuDashboard(d, avec ? photo : null);
      }}
    >
      {(avec) => [t.visibleDashboard, ...(avec ? [t.photoJointe] : [...(privees.length < lues.length ? [t.exempleVivant] : []), ...(privees.length ? [t.tuilesPrivees(privees.length)] : [])])].join(' ')}
    </Partager>
  );
}

/** En-tête d'un dashboard reçu par un lien. */
export function EnteteDuLien() {
  const t = useTextes().partage;
  const dashboard = usePartage((p) => p.dashboard);
  useEffect(() => {
    if (!dashboard) return;
    montrerLeDashboard(dashboard.dashboard, 0, true);
    const { photo } = dashboard;
    if (photo) useDashboards.setState({ luLe: photo.quand, valeurs: photo.valeurs, choix: photo.choix });
  }, [dashboard]);
  return (
    <header className="entete">
      <a className="entete-marque" href="/" aria-label={useTextes().dashboards.versEditeur}><Marque /><span>blocky-db</span></a>
      <span className="doux entete-note">{t.dashboardRecu}</span>
      <button type="button" className="bouton cadre entete-copie" onClick={() => dashboard && void accueillir(dashboard.dashboard)}>{t.enCopie}</button>
      <span className="pousse" />
      <MenusGeneraux />
    </header>
  );
}
