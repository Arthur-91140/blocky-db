/** Fenêtre modale, sur l'élément natif du navigateur. */

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useTextes } from '../etat/preferences.ts';
import { Croix } from './Icones.tsx';

interface Props {
  titre: string;
  children: ReactNode;
  fermer: () => void;
  large?: boolean;
}

/**
 * À poser sur l'élément à cibler. `autoFocus` seul ne suffit pas : React l'applique
 * avant l'ouverture de la fenêtre, qui donne ensuite le focus à sa croix.
 */
export const PREMIER = { autoFocus: true, 'data-premier': true } as const;

export function Dialogue({ titre, children, fermer, large = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useTextes();
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>('[data-premier]')?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialogue"
      data-large={large}
      aria-labelledby="dialogue-titre"
      onClose={fermer}
      onPointerDown={(e) => {
        // Un clic sur le voile, donc hors du cadre, ferme la fenêtre
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="dialogue-corps">
        <header>
          <h2 id="dialogue-titre">{titre}</h2>
          <button type="button" className="bouton icone" aria-label={t.commun.fermer} onClick={() => ref.current?.close()}>
            <Croix />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
