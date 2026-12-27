/** Requête proposée par l'IA : ce qu'elle change, et de quoi l'adopter. */

import { champsUtiles } from '@blocky-db/graphiques';
import type { Echange } from '@blocky-db/serveur/api';
import { useMemo, useState } from 'react';
import { peutRevenir, useDocuments, useOnglet } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';
import { comparer } from './comparaison.ts';
import type { Ligne } from './comparaison.ts';
import { DescriptionDuGraphique, usePoserLeGraphique } from './GraphiquePropose.tsx';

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

interface Props {
  proposition: NonNullable<Echange['proposition']>;
  /** Graphique proposé avec la requête : les deux s'appliquent ensemble. */
  graphique?: Echange['graphique'];
  cout: string | null;
}

export function Proposition({ proposition, graphique, cout }: Props) {
  const textes = useTextes();
  const t = textes.ia;
  const { dialecte, actif, remplacer, revenir, ajouter } = useDocuments();
  const { sql } = useOnglet();
  const [copie, setCopie] = useState(false);
  const lignes = useMemo(() => comparer(proposition.avant, proposition.sql, dialecte), [proposition, dialecte]);
  const poser = usePoserLeGraphique();
  const dessin = graphique && !graphique.erreur ? graphique.propose : null;
  const appliquee = sql.trim() === proposition.sql.trim();
  const appliquer = () => {
    remplacer(proposition.sql);
    if (dessin) poser(dessin);
  };
  const enOnglet = () => {
    ajouter('', proposition.sql);
    if (dessin) useDocuments.getState().dessiner(useDocuments.getState().actif, champsUtiles(dessin));
  };
  return (
    <section className="ia-proposition" aria-label={t.proposition}>
      <header>
        <strong>{t.proposition}</strong>
        <span className={proposition.etat === 'refusee' ? 'formulaire-faute' : 'doux'}>{t.etats[proposition.etat]}</span>
      </header>
      {proposition.erreur && <p className="ia-origine">{proposition.erreur}</p>}
      <div className="ia-code" tabIndex={0}>{lignes.map((l, k) => <UneLigne key={k} ligne={l} />)}</div>
      {dessin && <DescriptionDuGraphique g={dessin} />}
      <footer>
        {appliquee ? (
          <>
            <span className="ia-appliquee">{t.appliquee}</span>
            {peutRevenir(actif) && <button type="button" className="lien" onClick={revenir}>{textes.commun.annuler}</button>}
          </>
        ) : (
          <>
            <button type="button" className="bouton fort" onClick={appliquer}>{t.appliquer}</button>
            <button type="button" className="bouton" onClick={enOnglet}>{t.nouvelOnglet}</button>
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
