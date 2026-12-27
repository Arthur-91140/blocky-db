/** Les variables d'un dashboard, en haut de la page, et les points choisis sur ses tuiles. */

import type { Filtre, Valeur, Variable } from '@blocky-db/graphiques';
import { cleDe, valeurDe } from '@blocky-db/graphiques';
import { useEffect, useId, useRef, useState } from 'react';
import { Chevron } from '../composants/Icones.tsx';
import { choisir, donner, useDashboards } from '../etat/dashboards.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { ecrireCategorie } from '../graphiques/formats.ts';
import { Reglages } from '../graphiques/icones.tsx';
import { instructionRelancable, lireValeurs } from '../graphiques/terrain.ts';

const CHOIX_MAX = 1000;

interface Choix {
  choix: Valeur[] | null;
  /** La requête en donne plus que la liste n'en montre. */
  coupes: boolean;
  echec: boolean;
}
const RATES: Choix = { choix: null, coupes: false, echec: true };

/** Choix d'une liste, lus une fois par ouverture du dashboard. */
function useChoix(v: Variable, ouvert: boolean): Choix {
  const fraicheur = useDashboards((d) => d.fraicheur);
  const [etat, setEtat] = useState<Choix>({ choix: null, coupes: false, echec: false });
  useEffect(() => {
    if (!ouvert || !v.choix) return;
    let vivant = true;
    const { source, dialecte, sql } = v.choix;
    const relancable = instructionRelancable(sql, dialecte, 0);
    if (!relancable) return setEtat(RATES);
    lireValeurs(source, relancable, String(fraicheur), undefined, CHOIX_MAX).then(
      (r) => vivant && setEtat({ choix: [...new Map(r.lignes.map((l) => valeurDe(l[0])).filter((x) => x !== null).map((x) => [cleDe(x), x])).values()], coupes: r.lignes.length >= CHOIX_MAX, echec: false }),
      () => vivant && setEtat(RATES),
    );
    return () => void (vivant = false);
  }, [ouvert, v.choix?.sql, v.choix?.source, fraicheur]);
  return etat;
}

function Liste({ v, valeurs }: { v: Variable; valeurs: Valeur[] }) {
  const t = useTextes().dashboards;
  const [ouvert, setOuvert] = useState(false);
  const [filtre, setFiltre] = useState('');
  const cadre = useRef<HTMLDivElement>(null);
  const { choix, coupes, echec } = useChoix(v, ouvert);
  useEffect(() => {
    if (!ouvert) return setFiltre('');
    const dehors = (e: PointerEvent) => cadre.current?.contains(e.target as Node) || setOuvert(false);
    document.addEventListener('pointerdown', dehors, true);
    return () => document.removeEventListener('pointerdown', dehors, true);
  }, [ouvert]);
  const pris = new Set(valeurs.map(cleDe));
  const basculer = (x: Valeur) => {
    if (!v.plusieurs) {
      donner(v.nom, pris.has(cleDe(x)) ? [] : [x]);
      return setOuvert(false);
    }
    donner(v.nom, pris.has(cleDe(x)) ? valeurs.filter((y) => cleDe(y) !== cleDe(x)) : [...valeurs, x]);
  };
  const visibles = (choix ?? []).filter((x) => String(x).toLowerCase().includes(filtre.trim().toLowerCase()));
  return (
    <div className="menu" ref={cadre} onKeyDown={(e) => e.key === 'Escape' && setOuvert(false)}>
      <button type="button" className="variable-bouton" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        <span className="doux">{v.libelle}</span>
        <b>{valeurs.length === 0 ? t.tous : valeurs.length > 2 ? t.combien(valeurs.length) : valeurs.map(String).join(', ')}</b>
        <Chevron />
      </button>
      {ouvert && (
        <div className="menu-liste variable-liste">
          {(choix?.length ?? 0) > 8 && <input className="champ" type="search" autoFocus value={filtre} placeholder={t.chercher} aria-label={t.chercher} onChange={(e) => setFiltre(e.target.value)} />}
          <button type="button" disabled={valeurs.length === 0} onClick={() => donner(v.nom, [])}>{t.tous}</button>
          <hr />
          {echec && <p className="menu-titre">{t.choixAbsents}</p>}
          {!choix && !echec && <p className="menu-titre">…</p>}
          <div className="variable-choix">
            {visibles.map((x) => (
              <label key={cleDe(x)}><input type={v.plusieurs ? 'checkbox' : 'radio'} checked={pris.has(cleDe(x))} onChange={() => basculer(x)} /><span>{String(x)}</span></label>
            ))}
          </div>
          {coupes && <p className="menu-titre">{t.choixCoupes(CHOIX_MAX)}</p>}
        </div>
      )}
    </div>
  );
}

/** Champ libre : la valeur part quand on le quitte, pas à chaque lettre. */
function Saisie({ v, valeur }: { v: Variable; valeur: Valeur | undefined }) {
  const id = useId();
  const [saisie, setSaisie] = useState(valeur === undefined || valeur === null ? '' : String(valeur));
  useEffect(() => setSaisie(valeur === undefined || valeur === null ? '' : String(valeur)), [valeur]);
  const valider = (texte: string) => {
    const brut = texte.trim();
    if (brut === '') return donner(v.nom, []);
    if (v.genre !== 'nombre') return donner(v.nom, [brut]);
    const n = Number(brut.replace(',', '.'));
    if (Number.isFinite(n)) donner(v.nom, [n]);
    else setSaisie(valeur === undefined || valeur === null ? '' : String(valeur));
  };
  return (
    <span className="variable-saisie">
      <label className="doux" htmlFor={id}>{v.libelle}</label>
      <input
        id={id} className="champ" type={v.genre === 'date' ? 'date' : 'text'} inputMode={v.genre === 'nombre' ? 'decimal' : undefined} value={saisie}
        onChange={(e) => {
          setSaisie(e.target.value);
          if (v.genre === 'date') valider(e.target.value);
        }}
        onBlur={(e) => valider(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && valider(e.currentTarget.value)}
      />
    </span>
  );
}

function nommer(f: Filtre, langue: 'fr' | 'en', textes: ReturnType<typeof useTextes>): string {
  const champ = { colonne: f.colonne, ...(f.pas ? { pas: f.pas } : {}), ...(f.tranche ? { tranche: f.tranche } : {}) };
  // Une date regroupée s'écrit comme une date ; le reste se passe de genre
  const genre = f.pas && !['mois_annee', 'jour_semaine', 'heure_jour'].includes(f.pas) ? ('date' as const) : ('texte' as const);
  const valeur = f.sauf ? textes.graphiques.autres : f.valeurs.map((v) => ecrireCategorie(v, { role: 'x', champ, genre, ...(genre === 'date' ? { forme: 'jour' as const } : {}) }, { langue, textes })).join(', ');
  return `${f.colonne} : ${valeur}`;
}

/** Ce qui était choisi au moment d'une photo. On le lit, on ne le change plus. */
export function FiltresFiges() {
  const textes = useTextes();
  const langue = usePreferences((p) => p.langue);
  const { ouvert, valeurs, choix } = useDashboards();
  const poses = [
    ...(ouvert?.variables ?? []).filter((v) => valeurs[v.nom]?.length).map((v) => `${v.libelle} : ${valeurs[v.nom]!.map(String).join(', ')}`),
    ...choix.map((c) => c.filtres.map((f) => nommer(f, langue, textes)).join(' · ')),
  ];
  if (poses.length === 0) return null;
  return <div className="filtres" role="group" aria-label={textes.dashboards.filtres}>{poses.map((p) => <span key={p} className="filtre-fige">{p}</span>)}</div>;
}

export function BarreDesFiltres({ regler }: { regler?: ((v: Variable) => void) | undefined }) {
  const textes = useTextes();
  const t = textes.dashboards;
  const langue = usePreferences((p) => p.langue);
  const { ouvert, valeurs, choix } = useDashboards();
  if (!ouvert || (ouvert.variables.length === 0 && choix.length === 0)) return null;
  return (
    <div className="filtres" role="group" aria-label={t.filtres}>
      {ouvert.variables.map((v) => (
        <span key={v.nom} className="variable">
          {v.genre === 'liste' && v.choix ? <Liste v={v} valeurs={valeurs[v.nom] ?? []} /> : <Saisie v={v} valeur={valeurs[v.nom]?.[0]} />}
          {regler && <button type="button" className="bouton icone" title={t.reglerVariable} aria-label={`${t.reglerVariable} ${v.libelle}`} onClick={() => regler(v)}><Reglages /></button>}
        </span>
      ))}
      {choix.map((c) => (
        <button key={c.tuile} type="button" className="graphique-puce" title={t.relacher} onClick={() => choisir(c.tuile, null)}>
          {c.filtres.map((f) => nommer(f, langue, textes)).join(' · ')}
          <span aria-hidden="true"> ×</span>
        </button>
      ))}
      {choix.length > 1 && <button type="button" className="lien" onClick={() => useDashboards.setState({ choix: [] })}>{t.toutRelacher}</button>}
    </div>
  );
}
