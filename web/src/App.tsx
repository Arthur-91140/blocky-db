import { useEffect } from 'react';
import { Confirmation } from './composants/Confirmation.tsx';
import { Disposition } from './composants/Disposition.tsx';
import { Entete } from './composants/Entete.tsx';
import { Onglets } from './composants/Onglets.tsx';
import { Tables } from './composants/Tables.tsx';
import { FenetresCompte } from './comptes/Fenetres.tsx';
import { traiterLArrivee } from './comptes/arrivee.ts';
import { useCompte } from './etat/compte.ts';
import { useDocuments } from './etat/documents.ts';
import { REQUETES_EXEMPLE } from './etat/exemples.ts';
import { useExecutions } from './etat/execution.ts';
import { usePreferences } from './etat/preferences.ts';
import { useSources } from './etat/sources.ts';
import { surveillerLaSaisie } from './etat/validation.ts';

export function App() {
  const { cle, dialecte, etat, relire } = useSources();
  const langue = usePreferences((p) => p.langue);
  const annonce = useCompte((c) => c.annonce);

  useEffect(() => {
    void useCompte.getState().charger().then(traiterLArrivee);
  }, []);

  // La base d'exemple existe dans chaque langue, avec ses propres noms de tables
  useEffect(() => {
    void relire();
  }, [relire, langue]);

  useEffect(() => {
    if (etat !== 'pret') return;
    const exemple = cle === 'exemple';
    useDocuments.getState().ouvrir(exemple ? `exemple:${langue}` : cle, dialecte, exemple ? REQUETES_EXEMPLE[langue] : []);
  }, [cle, dialecte, etat, langue]);

  useEffect(surveillerLaSaisie, []);

  // Ctrl + Entrée lance la requête, où que l'on soit
  useEffect(() => {
    const lancer = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      void useExecutions.getState().lancer();
    };
    document.addEventListener('keydown', lancer);
    return () => document.removeEventListener('keydown', lancer);
  }, []);

  return (
    <div className="application">
      <Entete />
      <Tables />
      <main>
        <Onglets />
        <Disposition />
      </main>
      <Confirmation />
      <FenetresCompte />
      {annonce && <p className="annonce" role="status">{annonce}</p>}
    </div>
  );
}
