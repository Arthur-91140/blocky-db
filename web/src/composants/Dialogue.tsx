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

export function Dialogue({ titre, children, fermer, large = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useTextes();
  useEffect(() => {
    ref.current?.showModal();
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
