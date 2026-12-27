/** Petits champs de réglage, tous de la même forme : un nom à gauche, sa valeur à droite. */

import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';

export function Ligne({ nom, children, pour, large = false }: { nom: string; children: ReactNode; pour?: string; large?: boolean }) {
  return (
    <div className="reglage" data-large={large}>
      <label htmlFor={pour}>{nom}</label>
      <div>{children}</div>
    </div>
  );
}

interface PropsChoix<T extends string> {
  nom: string;
  valeur: T;
  choix: readonly (readonly [T, string])[];
  changer: (v: T) => void;
  large?: boolean;
}

export function Choix<T extends string>({ nom, valeur, choix, changer, large = false }: PropsChoix<T>) {
  const id = useId();
  return (
    <Ligne nom={nom} pour={id} large={large}>
      <select id={id} className="champ" value={valeur} onChange={(e) => changer(e.target.value as T)}>
        {choix.map(([v, texte]) => <option key={v} value={v}>{texte}</option>)}
      </select>
    </Ligne>
  );
}

/** Texte enregistré en quittant le champ, pour ne pas redessiner à chaque lettre. */
export function Texte({ nom, valeur, changer, invite, max = 200, large = false }: { nom: string; valeur: string; changer: (v: string) => void; invite?: string; max?: number; large?: boolean }) {
  const id = useId();
  const [saisie, setSaisie] = useState(valeur);
  useEffect(() => setSaisie(valeur), [valeur]);
  const valider = () => saisie !== valeur && changer(saisie.trim());
  return (
    <Ligne nom={nom} pour={id} large={large}>
      <input id={id} className="champ" value={saisie} placeholder={invite} maxLength={max} onChange={(e) => setSaisie(e.target.value)} onBlur={valider} onKeyDown={(e) => e.key === 'Enter' && valider()} />
    </Ligne>
  );
}

/** Nombre facultatif. Vide, le graphique choisit lui-même. */
export function Nombre({ nom, valeur, changer, invite, min, max, entier = false }: { nom: string; valeur: number | undefined; changer: (v: number | undefined) => void; invite?: string; min?: number; max?: number; entier?: boolean }) {
  const id = useId();
  const [saisie, setSaisie] = useState(valeur === undefined ? '' : String(valeur));
  useEffect(() => setSaisie(valeur === undefined ? '' : String(valeur)), [valeur]);
  const valider = () => {
    const brut = saisie.trim().replace(',', '.').replace(/[\s\u202f\u00a0]/g, '');
    const n = Number(brut);
    if (brut === '') return valeur === undefined || changer(undefined);
    if (!Number.isFinite(n)) return setSaisie(valeur === undefined ? '' : String(valeur));
    const borne = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, entier ? Math.round(n) : n));
    setSaisie(String(borne));
    if (borne !== valeur) changer(borne);
  };
  return (
    <Ligne nom={nom} pour={id}>
      <input id={id} className="champ nombre" inputMode="decimal" value={saisie} placeholder={invite} onChange={(e) => setSaisie(e.target.value)} onBlur={valider} onKeyDown={(e) => e.key === 'Enter' && valider()} />
    </Ligne>
  );
}

export function Case({ nom, valeur, changer, aide }: { nom: string; valeur: boolean; changer: (v: boolean) => void; aide?: string }) {
  return (
    <label className="reglage-case">
      <input type="checkbox" checked={valeur} onChange={(e) => changer(e.target.checked)} />
      <span>{nom}{aide && <small className="doux">{aide}</small>}</span>
    </label>
  );
}

/** Deux ou trois boutons dont un seul est enfoncé. */
export function Bascule<T extends string>({ nom, valeur, choix, changer }: { nom: string; valeur: T; choix: readonly (readonly [T, string])[]; changer: (v: T) => void }) {
  return (
    <div className="bascule" role="radiogroup" aria-label={nom}>
      {choix.map(([v, texte]) => (
        <button key={v} type="button" role="radio" aria-checked={v === valeur} onClick={() => changer(v)}>{texte}</button>
      ))}
    </div>
  );
}
