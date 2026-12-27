/** Saisie d'une expression SQL sur une ligne, avec les colonnes en suggestion. */

import { ErreurSql, copier, ecrireExpression, lireExpression } from '@blocky-db/sql';
import type { Expression } from '@blocky-db/sql';
import { useEffect, useId, useState } from 'react';
import { expliquerLecture } from '../langue/erreurs.ts';
import { useSources } from '../etat/sources.ts';

interface Props {
  valeur: Expression | null;
  changer: (e: Expression) => void;
  suggestions: string[];
  etiquette: string;
  /** Ouvre avec le curseur dedans, pour une ligne qu'on vient d'ajouter. */
  premier?: boolean;
}

export function ChampExpression({ valeur, changer, suggestions, etiquette, premier = false }: Props) {
  const dialecte = useSources((s) => s.dialecte);
  const ecrite = valeur ? ecrireExpression(copier(valeur), dialecte).replace(/\s+/g, ' ') : '';
  const [texte, setTexte] = useState(ecrite);
  const [faute, setFaute] = useState<string | null>(null);
  const id = useId();
  useEffect(() => {
    setTexte(ecrite);
    setFaute(null);
  }, [ecrite]);

  const valider = () => {
    if (texte.trim() === ecrite) return setFaute(null);
    if (!texte.trim()) return setTexte(ecrite);
    try {
      changer(lireExpression(texte, { dialecte }));
      setFaute(null);
    } catch (e) {
      if (!(e instanceof ErreurSql)) throw e;
      setFaute(expliquerLecture(e));
    }
  };

  return (
    <>
      <input
        className="champ nodrag etape-champ"
        value={texte}
        list={id}
        aria-label={etiquette}
        aria-invalid={faute !== null}
        title={faute ?? undefined}
        autoFocus={premier}
        spellCheck={false}
        onChange={(e) => setTexte(e.target.value)}
        onBlur={valider}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') valider();
          if (e.key === 'Escape') {
            setTexte(ecrite);
            setFaute(null);
          }
        }}
      />
      <datalist id={id}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      {faute && <p className="etape-faute">{faute}</p>}
    </>
  );
}
