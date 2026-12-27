/** Un chiffre clé : la valeur en grand, son écart avec la période d'avant, et sa courbe en petit. */

import { croiser, instantDe, nombreDe as enNombre } from '@blocky-db/graphiques';
import { categorie, couleurDe, ecrire, formatDe, nomDe, px } from './contexte.ts';
import type { Contexte } from './contexte.ts';
import { ecrireNombre } from './formats.ts';

export function Chiffre({ c }: { c: Contexte }) {
  const t = c.textes.graphiques;
  const f = formatDe(c);
  const mesure = c.d.mesures[0]!;
  const x = c.d.dimensions[0];
  const suite = x ? croiser(c.d, { ...c.g, tri: { par: 'x', sens: 'asc' } }) : null;
  // La dernière période datée : une ligne sans date n'est pas la plus récente
  const datees = suite ? suite.categories.flatMap((v, k) => (typeof v === 'string' && instantDe(v) !== null ? [{ v, n: suite.series[0]?.valeurs[k] ?? (mesure.calcul === 'compte' || mesure.calcul === 'somme' ? 0 : null) }] : [])) : [];
  const [derniere, avant] = [datees.at(-1), datees.at(-2)];
  const valeur = x ? (derniere?.n ?? null) : enNombre(c.d.lignes[0]?.[0]);
  const ecart = derniere && avant && derniere.n !== null && avant.n ? (derniere.n - avant.n) / Math.abs(avant.n) : null;
  const sens = ecart === null || Math.abs(ecart) < 0.0005 || f.hausse === 'neutre' ? 'neutre' : ecart > 0 === (f.hausse !== 'mauvaise') ? 'bien' : 'mal';
  const taille = Math.min(px(c, 46), c.l / 6, (c.h - px(c, 30)) / 1.9);
  const points = datees.filter((p) => p.n !== null).slice(-60);
  const montrerCourbe = points.length > 2 && c.h > px(c, 120);
  const couleur = couleurDe(c, nomDe(c, mesure), 0);
  const [bas, haut] = [Math.min(...points.map((p) => p.n!)), Math.max(...points.map((p) => p.n!))];
  const [l, h] = [Math.max(10, c.l - px(c, 24)), Math.min(px(c, 56), c.h * 0.3)];
  const place = (k: number, n: number) => `${((k / (points.length - 1)) * (l - 8) + 4).toFixed(1)} ${(h - 4 - ((n - bas) / (haut - bas || 1)) * (h - 8)).toFixed(1)}`;
  return (
    <div className="chiffre" style={{ width: c.l, height: c.h }}>
      {nomDe(c, mesure) !== c.titre && <span className="chiffre-nom">{nomDe(c, mesure)}</span>}
      <strong className="chiffre-valeur" style={{ fontSize: Math.max(px(c, 18), taille) }}>{valeur === null ? '–' : ecrire(c, valeur, mesure.champ)}</strong>
      {(ecart !== null || f.objectif !== undefined || derniere) && (
        <span className="chiffre-suite">
          {ecart !== null && (
            <b data-sens={sens}>
              {ecart > 0 ? '▲' : ecart < 0 ? '▼' : '='} {ecrireNombre(Math.abs(ecart), { style: 'pourcent' }, c.langue)}
            </b>
          )}
          {ecart !== null && avant && <span>{t.contre(categorie(c, avant.v, x))}</span>}
          {ecart === null && derniere && x && <span>{categorie(c, derniere.v, x)}</span>}
          {f.objectif !== undefined && valeur !== null && <span>{t.surObjectif(ecrireNombre(f.objectif ? valeur / f.objectif : 0, { style: 'pourcent' }, c.langue), ecrire(c, f.objectif, mesure.champ, { court: true }))}</span>}
        </span>
      )}
      {montrerCourbe && (
        <svg width={l} height={h} aria-hidden="true">
          <path d={points.map((p, k) => `${k ? 'L' : 'M'}${place(k, p.n!)}`).join('')} fill="none" stroke={c.couleurs.fil} strokeWidth={px(c, 1.5)} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={place(points.length - 1, points.at(-1)!.n!).split(' ')[0]} cy={place(points.length - 1, points.at(-1)!.n!).split(' ')[1]} r={px(c, 3)} fill={couleur} />
        </svg>
      )}
    </div>
  );
}
