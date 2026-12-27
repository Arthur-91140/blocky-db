/** Menu déroulant, utilisable au clavier. */

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Chevron, Cocher } from './Icones.tsx';

export type Entree =
  | { genre?: 'action'; texte: string; aide?: string; choisie?: boolean; inactive?: boolean; faire: () => void }
  | { genre: 'filet' }
  | { genre: 'titre'; texte: string };

interface Props {
  /** Contenu du bouton. */
  children: ReactNode;
  entrees: Entree[] | (() => Entree[]);
  etiquette?: string;
  /** Bord du bouton sur lequel le menu s'aligne. */
  cote?: 'gauche' | 'droite';
  classe?: string;
  fleche?: boolean;
}

export function Menu({ children, entrees, etiquette, cote = 'gauche', classe = 'bouton', fleche = true }: Props) {
  const [ouvert, setOuvert] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (!cadre.current?.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener('pointerdown', dehors, true);
    cadre.current?.querySelector<HTMLElement>('[role^=menuitem]:not(:disabled)')?.focus();
    return () => document.removeEventListener('pointerdown', dehors, true);
  }, [ouvert]);

  const fermer = () => {
    setOuvert(false);
    bouton.current?.focus();
  };

  const auClavier = (e: KeyboardEvent) => {
    if (!ouvert) return;
    const items = [...(cadre.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)') ?? [])];
    const rang = items.indexOf(document.activeElement as HTMLElement);
    const aller = (n: number) => items.at(n % items.length)?.focus();
    if (e.key === 'Escape') fermer();
    else if (e.key === 'ArrowDown') aller(rang + 1);
    else if (e.key === 'ArrowUp') aller(rang - 1);
    else if (e.key === 'Home') aller(0);
    else if (e.key === 'End') aller(-1);
    else if (e.key === 'Tab') return setOuvert(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const liste = ouvert ? (typeof entrees === 'function' ? entrees() : entrees) : [];
  return (
    <div className="menu" ref={cadre} onKeyDown={auClavier}>
      <button
        ref={bouton}
        type="button"
        className={classe}
        aria-label={etiquette}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        aria-controls={ouvert ? id : undefined}
        onClick={() => setOuvert(!ouvert)}
      >
        {children}
        {fleche && <Chevron />}
      </button>
      {ouvert && (
        <div className="menu-liste" data-cote={cote} role="menu" id={id} aria-label={etiquette}>
          {liste.map((e, k) => {
            if (e.genre === 'filet') return <hr key={k} />;
            if (e.genre === 'titre') return <div key={k} className="menu-titre">{e.texte}</div>;
            return (
              <button
                key={k}
                type="button"
                role={e.choisie === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={e.choisie}
                disabled={e.inactive}
                onClick={() => {
                  fermer();
                  e.faire();
                }}
              >
                {e.choisie !== undefined && <span className="menu-coche">{e.choisie && <Cocher />}</span>}
                <span>
                  {e.texte}
                  {e.aide && <small>{e.aide}</small>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
