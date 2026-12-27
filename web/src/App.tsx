import { Suspense, lazy, useEffect } from 'react';
import { Annonce } from './composants/Annonce.tsx';
import { Confirmation } from './composants/Confirmation.tsx';
import { Disposition } from './composants/Disposition.tsx';
import { Entete } from './composants/Entete.tsx';
import { FenetresBases } from './composants/MenuBases.tsx';
import { Onglets } from './composants/Onglets.tsx';
import { Tables } from './composants/Tables.tsx';
import { FenetresCompte } from './comptes/Fenetres.tsx';
import { traiterLArrivee } from './comptes/arrivee.ts';
import { synchroniserLesRequetes } from './etat/classeurs.ts';
import { avecCompte, useCompte } from './etat/compte.ts';
import { useDocuments } from './etat/documents.ts';
import { useExecutions } from './etat/execution.ts';
import { ouvrirLesRequetes, usePartage } from './etat/partage.ts';
import { textes, usePreferences } from './etat/preferences.ts';
import { useSources } from './etat/sources.ts';
import { useRoute } from './etat/route.ts';
import { surveillerLaSaisie } from './etat/validation.ts';
import { FenetresIa } from './ia/Fenetres.tsx';
import { FenetreImport } from './import/Fenetre.tsx';
import { FenetrePartage } from './partage/Fenetre.tsx';
import { FenetresPostgres } from './postgres/Fenetres.tsx';

/** La grille et les graphiques ne pèsent que sur ceux qui ouvrent un dashboard. */
const PageDashboards = lazy(() => import('./dashboards/Page.tsx'));

export function App() {
  const { cle, dialecte, etat, relire } = useSources();
  const langue = usePreferences((p) => p.langue);
  const fenetre = useCompte((c) => c.fenetre);
  const { attendu, ouvert, dashboard } = usePartage();
  const lecture = useDocuments((d) => d.lecture);
  const page = useRoute((r) => r.route.page);
  const editeur = page === 'editeur' || (page === 'partage' && !dashboard);

  useEffect(() => {
    void usePartage.getState().arriver();
    void useCompte.getState().charger().then(traiterLArrivee);
  }, []);

  // La base d'exemple existe dans chaque langue, avec ses propres noms de tables
  useEffect(() => {
    if (!attendu) void relire();
  }, [relire, langue, attendu]);

  useEffect(ouvrirLesRequetes, [cle, dialecte, etat, langue, ouvert]);

  useEffect(surveillerLaSaisie, []);
  useEffect(synchroniserLesRequetes, []);

  // Ctrl + Entrée lance la requête, où que l'on soit
  useEffect(() => {
    if (!editeur) return;
    const lancer = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      void useExecutions.getState().lancer();
    };
    document.addEventListener('keydown', lancer);
    return () => document.removeEventListener('keydown', lancer);
  }, [editeur]);

  // Un fichier lâché n'importe où sur la page s'importe
  useEffect(() => {
    const survoler = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const lacher = (e: DragEvent) => {
      const fichier = e.dataTransfer?.files[0];
      if (!fichier) return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) avecCompte(textes().compte.importer, () => useCompte.getState().ouvrir({ genre: 'import', fichier }));
    };
    addEventListener('dragover', survoler);
    addEventListener('drop', lacher);
    return () => {
      removeEventListener('dragover', survoler);
      removeEventListener('drop', lacher);
    };
  }, []);

  return (
    <>
      {attendu ? <p className="application-attente doux">{textes().commun.chargement}</p> : editeur ? (
        <div className="application" data-lecture={lecture}>
          <Entete />
          <Tables />
          <main>
            <Onglets />
            <Disposition />
          </main>
        </div>
      ) : <Suspense fallback={null}><PageDashboards /></Suspense>}
      <Confirmation />
      <FenetresCompte />
      <FenetresBases />
      <FenetresPostgres />
      <FenetresIa />
      {fenetre?.genre === 'import' && <FenetreImport {...(fenetre.fichier ? { fichier: fenetre.fichier } : {})} />}
      {fenetre?.genre === 'partage' && <FenetrePartage />}
      <Annonce />
    </>
  );
}
