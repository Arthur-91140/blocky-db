import { useEffect } from 'react';
import { Confirmation } from './composants/Confirmation.tsx';
import { Disposition } from './composants/Disposition.tsx';
import { Entete } from './composants/Entete.tsx';
import { Onglets } from './composants/Onglets.tsx';
import { Tables } from './composants/Tables.tsx';
import { useDocuments } from './etat/documents.ts';
import { REQUETES_EXEMPLE } from './etat/exemples.ts';
import { usePreferences } from './etat/preferences.ts';
import { useSources } from './etat/sources.ts';

export function App() {
  const { cle, dialecte, etat, relire } = useSources();
  const langue = usePreferences((p) => p.langue);

  // La base d'exemple existe dans chaque langue, avec ses propres noms de tables
  useEffect(() => {
    void relire();
  }, [relire, langue]);

  useEffect(() => {
    if (etat !== 'pret') return;
    const exemple = cle === 'exemple';
    useDocuments.getState().ouvrir(exemple ? `exemple:${langue}` : cle, dialecte, exemple ? REQUETES_EXEMPLE[langue] : []);
  }, [cle, dialecte, etat, langue]);

  return (
    <div className="application">
      <Entete />
      <Tables />
      <main>
        <Onglets />
        <Disposition />
      </main>
      <Confirmation />
    </div>
  );
}
