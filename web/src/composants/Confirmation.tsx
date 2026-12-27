/** Demande confirmation avant une requête qui efface ou modifie tout. */

import { useDocuments } from '../etat/documents.ts';
import { useExecutions } from '../etat/execution.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { Dialogue, PREMIER } from './Dialogue.tsx';

export function Confirmation() {
  const t = useTextes();
  const { aConfirmer, confirmer, renoncer } = useExecutions();
  const dialecte = useDocuments((d) => d.dialecte);
  if (!aConfirmer) return null;
  const [premier] = aConfirmer.dangers;
  const titre = {
    tout_supprimer: t.danger.titreSupprimer,
    tout_modifier: t.danger.titreModifier,
    perdre_structure: t.danger.titreStructure,
  };
  return (
    <Dialogue titre={titre[premier!.genre](premier!.objet)} fermer={renoncer}>
      <ul className="danger">
        {aConfirmer.dangers.map((d, k) => (
          <li key={k}>
            {k > 0 && <strong>{titre[d.genre](d.objet)}</strong>}
            {d.lignes !== null && <p>{t.danger.lignes(nombre(d.lignes), d.lignes)}</p>}
            {d.genre !== 'perdre_structure' && <p>{t.danger.sansFiltre}</p>}
          </li>
        ))}
      </ul>
      <p className="doux">{dialecte === 'sqlite' ? t.danger.retourPossible : t.danger.retourImpossible}</p>
      <footer>
        <button type="button" className="bouton" {...PREMIER} onClick={renoncer}>{t.commun.annuler}</button>
        <button type="button" className="bouton danger-bouton" onClick={() => void confirmer()}>
          {premier!.genre === 'tout_modifier' ? t.danger.confirmerModifier : t.danger.confirmerSupprimer}
        </button>
      </footer>
    </Dialogue>
  );
}
