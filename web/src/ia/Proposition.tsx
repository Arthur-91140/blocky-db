/** Requête proposée par l'IA : ce qu'elle change, et de quoi l'adopter. */

import type { Echange } from '@blocky-db/serveur/api';
import { useMemo, useState } from 'react';
import { peutRevenir, useDocuments, useOnglet } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';
import { comparer } from './comparaison.ts';
import type { Ligne } from './comparaison.ts';

const SIGNES = { ajoutee: '+', retiree: '−', gardee: '' } as const;

function UneLigne({ ligne }: { ligne: Ligne }) {
  const t = useTextes().ia;
  if (ligne.genre === 'pli') return <div className="ia-ligne" data-genre="pli"><span className="ia-signe" /><span>{t.inchangees(ligne.nombre)}</span></div>;
  return (
    <div className="ia-ligne" data-genre={ligne.genre}>
      <span className="ia-signe" aria-hidden="true">{SIGNES[ligne.genre]}</span>
      {ligne.genre !== 'gardee' && <span className="cache">{ligne.genre === 'ajoutee' ? t.ajoutee : t.retiree}</span>}
      <code>{ligne.morceaux.map((m, k) => (m.teinte ? <span key={k} className={`sql-${m.teinte}`}>{m.texte}</span> : m.texte))}</code>
    </div>
  );
}

export function Proposition({ proposition, cout }: { proposition: NonNullable<Echange['proposition']>; cout: string | null }) {
  const textes = useTextes();
  const t = textes.ia;
  const { dialecte, actif, remplacer, revenir, ajouter } = useDocuments();
  const { sql } = useOnglet();
  const [copie, setCopie] = useState(false);
  const lignes = useMemo(() => comparer(proposition.avant, proposition.sql, dialecte), [proposition, dialecte]);
  const appliquee = sql.trim() === proposition.sql.trim();
  return (
    <section className="ia-proposition" aria-label={t.proposition}>
      <header>
        <strong>{t.proposition}</strong>
        <span className={proposition.etat === 'refusee' ? 'formulaire-faute' : 'doux'}>{t.etats[proposition.etat]}</span>
      </header>
      {proposition.erreur && <p className="ia-origine">{proposition.erreur}</p>}
      <div className="ia-code" tabIndex={0}>{lignes.map((l, k) => <UneLigne key={k} ligne={l} />)}</div>
      <footer>
        {appliquee ? (
          <>
            <span className="ia-appliquee">{t.appliquee}</span>
            {peutRevenir(actif) && <button type="button" className="lien" onClick={revenir}>{textes.commun.annuler}</button>}
          </>
        ) : (
          <>
            <button type="button" className="bouton fort" onClick={() => remplacer(proposition.sql)}>{t.appliquer}</button>
            <button type="button" className="bouton" onClick={() => ajouter('', proposition.sql)}>{t.nouvelOnglet}</button>
            <button
              type="button" className="bouton"
              onClick={() =>
                void navigator.clipboard.writeText(proposition.sql).then(() => {
                  setCopie(true);
                  setTimeout(() => setCopie(false), 1500);
                })
              }
            >
              {copie ? textes.sql.copie : textes.sql.copier}
            </button>
          </>
        )}
        {cout && <span className="doux ia-note">{cout}</span>}
      </footer>
    </section>
  );
}
