/** Tableau du résultat. Seules les lignes visibles sont dessinées. */

import type { Cellule, Resultat as ResultatApi } from '@blocky-db/serveur/api';
import { variablesDe } from '@blocky-db/sql';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution, useExecutions } from '../etat/execution.ts';
import { corrigerAvecLIa } from '../etat/ia.ts';
import { usePartage } from '../etat/partage.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { useGraphiqueMontre } from '../etat/graphiques.ts';
import { useSources } from '../etat/sources.ts';
import { VuePanneauGraphique } from '../graphiques/Paresseux.tsx';
import { expliquer } from '../langue/erreurs.ts';

const HAUTEUR = 27;
const MARGE = 12;

const estNombre = (c: Cellule) => typeof c === 'number' || (c !== null && typeof c === 'object' && 'entier' in c);

/** Longueur affichée d'une valeur, en caractères. */
function longueur(c: Cellule): number {
  if (c === null) return 4;
  if (typeof c !== 'object') return String(c).length;
  if ('entier' in c) return c.entier.length;
  if ('texte' in c) return 40;
  return 14;
}

export function Valeur({ cellule }: { cellule: Cellule }) {
  const t = useTextes().resultat;
  if (cellule === null) return <span className="doux valeur-nulle">{t.nul}</span>;
  if (typeof cellule !== 'object') return <>{String(cellule)}</>;
  if ('entier' in cellule) return <>{cellule.entier}</>;
  if ('texte' in cellule) return <span title={cellule.longueur ? t.tronque(nombre(cellule.longueur)) : undefined}>{cellule.texte}</span>;
  return <span className="doux">{t.octets(nombre(cellule.octets))}</span>;
}

export function Tableau({ resultat, serre = false }: { resultat: ResultatApi; serre?: boolean }) {
  const { colonnes, lignes } = resultat;
  const cadre = useRef<HTMLDivElement>(null);
  const [vue, setVue] = useState({ haut: 0, hauteur: 600 });
  const h = serre ? 25 : HAUTEUR;

  useLayoutEffect(() => {
    const el = cadre.current!;
    el.scrollTop = 0;
    const mesurer = () => setVue({ haut: el.scrollTop, hauteur: el.clientHeight });
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(el);
    el.addEventListener('scroll', mesurer, { passive: true });
    return () => {
      observateur.disconnect();
      el.removeEventListener('scroll', mesurer);
    };
  }, [resultat]);

  // Largeurs fixées sur les premières lignes, pour que rien ne bouge au défilement
  const reglages = useMemo(() => {
    const echantillon = lignes.slice(0, 200);
    const noms = colonnes.map((c) => c.nom);
    return colonnes.map((c, k) => {
      const valeurs = echantillon.map((l) => l[k]!);
      const numerique = valeurs.some((v) => v !== null) && valeurs.every((v) => v === null || estNombre(v));
      const double = noms.indexOf(c.nom) !== noms.lastIndexOf(c.nom);
      const entete = c.nom.length + (double && c.table ? c.table.length + 1 : 0);
      const large = Math.min(48, Math.max(entete, 3, ...valeurs.map(longueur)));
      return { numerique, table: double ? c.table : null, large };
    });
  }, [colonnes, lignes]);

  const premiere = Math.max(0, Math.floor(vue.haut / h) - MARGE);
  const derniere = Math.min(lignes.length, Math.ceil((vue.haut + vue.hauteur) / h) + MARGE);
  return (
    <div className="tableau-cadre" ref={cadre} tabIndex={0} data-serre={serre}>
      <table className="tableau" aria-rowcount={lignes.length}>
        <colgroup>
          <col style={{ width: `${String(lignes.length).length + 4}ch` }} />
          {reglages.map((r, k) => (
            <col key={k} style={{ width: `calc(${r.large}ch * 1.08 + 28px)` }} />
          ))}
          <col />
        </colgroup>
        <thead>
          <tr>
            <th aria-hidden="true" />
            {colonnes.map((c, k) => (
              <th key={k} scope="col" data-numerique={reglages[k]!.numerique} title={c.type.toLowerCase() || undefined}>
                {reglages[k]!.table && <span className="doux">{reglages[k]!.table}.</span>}
                {c.nom}
              </th>
            ))}
            <th aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {premiere > 0 && <tr style={{ height: premiere * h }} aria-hidden="true" />}
          {lignes.slice(premiere, derniere).map((l, k) => (
            <tr key={premiere + k} style={{ height: h }}>
              <td className="doux">{premiere + k + 1}</td>
              {l.map((c, n) => (
                <td key={n} data-numerique={reglages[n]!.numerique}>
                  <Valeur cellule={c} />
                </td>
              ))}
              <td aria-hidden="true" />
            </tr>
          ))}
          {derniere < lignes.length && <tr style={{ height: (lignes.length - derniere) * h }} aria-hidden="true" />}
        </tbody>
      </table>
    </div>
  );
}

function Faute({ sql }: { sql: string }) {
  const { erreurs: t, ia } = useTextes();
  const lecture = useDocuments((d) => d.lecture);
  const execution = useExecution();
  const { dialecte, tables } = useSources();
  if (execution?.etat !== 'erreur') return null;
  const e = expliquer(execution.erreur, { sql, dialecte, schema: { dialecte, tables } });
  return (
    <div className="faute" role="alert">
      <p className="faute-titre">{e.titre}</p>
      {e.aide && <p>{e.aide}</p>}
      {e.origine && (
        <details>
          <summary>{t.origine}</summary>
          <pre>{e.origine}</pre>
        </details>
      )}
      {execution.erreur.code === 'moteur_sql' && !lecture && (
        <button type="button" className="bouton cadre" onClick={() => corrigerAvecLIa(e.titre)}>{ia.corrigerBouton}</button>
      )}
    </div>
  );
}

/** Ce qu'a fait une instruction sans tableau. */
function Bilan({ resultat }: { resultat: ResultatApi }) {
  const t = useTextes().resultat;
  return <p className="resultat-vide">{resultat.modifiees === null ? `${t.fait}.` : `${t.modifiees(nombre(resultat.modifiees), resultat.modifiees)}.`}</p>;
}

/** Une requête qui cite :pays demande quelle valeur lui donner. */
function VariablesDeLaRequete() {
  const t = useTextes().dashboards;
  const { id, sql } = useOnglet();
  const dialecte = useDocuments((d) => d.dialecte);
  const { variables, donner, lancer } = useExecutions();
  const noms = useMemo(() => variablesDe(sql, dialecte), [sql, dialecte]);
  if (noms.length === 0) return null;
  return (
    <div className="filtres" role="group" aria-label={t.variablesRequete}>
      {noms.map((nom) => (
        <label key={`${id}:${nom}`} className="variable-saisie">
          <span className="doux">:{nom}</span>
          <input className="champ" value={variables[id]?.[nom] ?? ''} placeholder={t.sansValeur} onChange={(e) => donner(nom, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.ctrlKey && !e.metaKey && void lancer()} />
        </label>
      ))}
    </div>
  );
}

export function Resultats() {
  return (
    <div className="resultat-cadre">
      <VariablesDeLaRequete />
      <Resultat />
    </div>
  );
}

function Resultat() {
  const textes = useTextes();
  const t = textes.resultat;
  const execution = useExecution();
  const montrer = useExecutions((e) => e.montrer);
  const { sql } = useOnglet();
  const graphique = useGraphiqueMontre();
  const photo = usePartage((p) => p.ouvert?.photo?.contenu);

  if (photo && 'donnees' in photo) return <div className="resultats" data-graphique="true"><VuePanneauGraphique /></div>;
  if (!execution) return <p className="resultat-vide doux">{t.vide}</p>;
  if (execution.etat === 'erreur' && execution.erreur.code === 'moteur_arret') return <p className="resultat-vide doux" role="status">{textes.erreurs.arret}</p>;
  if (execution.etat === 'erreur') return <Faute sql={execution.sql ?? sql} />;
  const bilan = execution.etat === 'fait' ? execution.bilan : execution.avant;
  if (!bilan || bilan.resultats.length === 0) return <p className="resultat-vide doux">{execution.etat === 'encours' ? '' : t.vide}</p>;
  const rang = execution.etat === 'fait' ? execution.rang : 0;
  const r = bilan.resultats[rang] ?? bilan.resultats[0]!;
  const dessiner = graphique && r.colonnes.length > 0;
  return (
    <div className="resultats" data-ancien={execution.etat === 'encours'} data-graphique={dessiner}>
      {bilan.resultats.length > 1 && (
        <div className="resultats-choix" role="tablist">
          {bilan.resultats.map((x, k) => (
            <button key={k} type="button" role="tab" aria-selected={k === rang} onClick={() => montrer(k)}>
              {t.instruction(k + 1)}
              <span className="doux nombre">
                {x.colonnes.length ? t.lignes(nombre(x.lignes.length), x.lignes.length > 1) : x.modifiees === null ? t.fait : t.modifiees(nombre(x.modifiees), x.modifiees)}
              </span>
            </button>
          ))}
        </div>
      )}
      {r.colonnes.length === 0 ? <Bilan resultat={r} /> : dessiner ? <VuePanneauGraphique /> : <Tableau resultat={r} />}
      {r.colonnes.length > 0 && r.lignes.length === 0 && !dessiner && <p className="resultat-vide doux">{t.aucuneLigne}</p>}
    </div>
  );
}
