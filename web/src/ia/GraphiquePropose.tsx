/** Graphique proposé par l'IA, décrit en une ligne ou deux : son type et ce qu'il montre. */

import { EMPLACEMENTS, champsDe, champsUtiles, lireGraphique } from '@blocky-db/graphiques';
import type { Champ, Graphique } from '@blocky-db/graphiques';
import type { Echange } from '@blocky-db/serveur/api';
import { useDisposition } from '../etat/disposition.ts';
import { useOnglet } from '../etat/documents.ts';
import { useExecution } from '../etat/execution.ts';
import { useGraphiques } from '../etat/graphiques.ts';
import { useTextes } from '../etat/preferences.ts';
import { nomDeSortie } from '../graphiques/formats.ts';
import { IconeType } from '../graphiques/icones.tsx';

/** Vrai si les deux donnent le même dessin, sans regarder l'ordre des réglages. */
export function memeGraphique(a: Graphique | null | undefined, b: Graphique): boolean {
  if (!a) return false;
  const trier = (x: unknown): unknown => (Array.isArray(x) ? x.map(trier) : x && typeof x === 'object' ? Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, trier(v)]) : x);
  return JSON.stringify(trier(champsUtiles(a))) === JSON.stringify(trier(champsUtiles(b)));
}

export function DescriptionDuGraphique({ g }: { g: Graphique }) {
  const textes = useTextes();
  const t = textes.graphiques;
  const nommer = (c: Champ) => `${nomDeSortie({ champ: c, ...(c.calcul ? { calcul: c.calcul } : {}) }, textes)}${c.pas ? ` (${t.pas[c.pas]!.toLowerCase()})` : ''}`;
  return (
    <div className="ia-graphique">
      <p><IconeType type={g.type} /><strong>{t.types[g.type]}</strong></p>
      <dl>
        {EMPLACEMENTS[g.type].flatMap(({ role }) => {
          const champs = champsDe(g, role);
          return champs.length ? [<div key={role}><dt className="doux">{t.roles[g.type]?.[role] ?? t.rolesCommuns[role]}</dt><dd>{champs.map(nommer).join(', ')}</dd></div>] : [];
        })}
      </dl>
    </div>
  );
}

/** Pose le graphique sous la requête ouverte, et le montre. */
export function usePoserLeGraphique(): (g: Graphique) => void {
  const { id } = useOnglet();
  const { poser, montrer } = useGraphiques();
  const detache = useDisposition((d) => d.visibles.includes('graphique'));
  return (g) => {
    poser(id, champsUtiles(g));
    if (!detache) montrer(id, true);
    useDisposition.getState().montrer('resultat');
  };
}

/** Proposition qui ne touche pas à la requête : seul son graphique change. */
export function PropositionDeGraphique({ graphique, cout }: { graphique: NonNullable<Echange['graphique']>; cout: string | null }) {
  const textes = useTextes();
  const t = textes.ia;
  const { id, graphique: actuel } = useOnglet();
  const { histoires, revenir } = useGraphiques();
  const poser = usePoserLeGraphique();
  const execution = useExecution();
  const appliquee = memeGraphique(lireGraphique(actuel), graphique.propose);
  return (
    <section className="ia-proposition" aria-label={t.proposition}>
      <header>
        <strong>{t.proposition}</strong>
        {graphique.erreur && <span className="formulaire-faute">{t.graphiqueRefuse}</span>}
      </header>
      {graphique.erreur && <p className="ia-origine">{graphique.erreur}</p>}
      <DescriptionDuGraphique g={graphique.propose} />
      <footer>
        {appliquee ? (
          <>
            <span className="ia-appliquee">{execution?.etat === 'fait' ? t.graphiqueApplique : t.graphiqueEnAttente}</span>
            {(histoires[id]?.passe.length ?? 0) > 0 && <button type="button" className="lien" onClick={() => revenir(id)}>{textes.commun.annuler}</button>}
          </>
        ) : (
          <button type="button" className="bouton fort" disabled={graphique.erreur !== null} onClick={() => poser(graphique.propose)}>{t.appliquer}</button>
        )}
        {cout && <span className="doux ia-note">{cout}</span>}
      </footer>
    </section>
  );
}
