/** Résumé et actions du panneau Résultat, posés dans sa barre de titre. */

import { useEffect, useState } from 'react';
import { enregistrerFichier, telecharger } from '../api.ts';
import { Menu } from '../composants/Menu.tsx';
import { useCompte } from '../etat/compte.ts';
import { chargerLaListe, useDashboards } from '../etat/dashboards.ts';
import { nomDeFichier, useDocuments, useOnglet } from '../etat/documents.ts';
import { enErreurApi, useExecution, useExecutions } from '../etat/execution.ts';
import { usePartage } from '../etat/partage.ts';
import { duree, nombre, usePreferences, useTextes } from '../etat/preferences.ts';
import { adresse, schemaActuel, useSources } from '../etat/sources.ts';
import { useGraphiqueMontre } from '../etat/graphiques.ts';
import { ActionsGraphique, BasculeResultat, useExports } from '../graphiques/Paresseux.tsx';
import { expliquer } from '../langue/erreurs.ts';

export function ResumeResultat() {
  const { resultat: t, partage } = useTextes();
  const langue = usePreferences((p) => p.langue);
  const photo = usePartage((p) => p.ouvert?.photo);
  const e = useExecution();
  if (photo) return <span className="doux nombre barre-note">{partage.photoDu(new Date(photo.quand).toLocaleString(langue, { dateStyle: 'long', timeStyle: 'short' }))}</span>;
  if (e?.etat !== 'fait' || e.bilan.resultats.length === 0) return null;
  const r = e.bilan.resultats[e.rang] ?? e.bilan.resultats[0]!;
  const n = r.lignes.length;
  let quoi = t.fait;
  if (r.colonnes.length) quoi = r.tronque ? t.premieres(nombre(n)) : t.lignes(nombre(n), n > 1);
  else if (r.modifiees !== null) quoi = t.modifiees(nombre(r.modifiees), r.modifiees);
  return <span className="doux nombre barre-note">{`${quoi} ${t.en(duree(r.duree))}`}</span>;
}

/** Menu des dashboards où poser le résultat affiché. */
export function PoserSurUnDashboard({ genre }: { genre: 'graphique' | 'tableau' }) {
  const t = useTextes().dashboards;
  const liste = useDashboards((d) => d.liste);
  const { pret, compte } = useCompte();
  useEffect(() => {
    if (pret) void chargerLaListe();
  }, [pret, compte?.email]);
  const poser = (id: string | null) => void import('../dashboards/editeur.ts').then(({ poserSurUnDashboard }) => poserSurUnDashboard(id, genre));
  return (
    <Menu
      cote="droite" etiquette={t.poserAide}
      entrees={[
        { genre: 'titre', texte: t.poserAide }, ...(liste ?? []).map((d) => ({ texte: d.nom, faire: () => poser(d.id) })), ...(liste?.length ? [{ genre: 'filet' as const }] : []),
        { texte: `${t.versNouveau}…`, faire: () => poser(null) },
      ]}
    >
      {t.poser}
    </Menu>
  );
}

export function ActionsResultat() {
  const t = useTextes().resultat;
  const execution = useExecution();
  const { revenirEnArriere, lancer } = useExecutions();
  const { sql } = useOnglet();
  const { cle, dialecte, annulables } = useSources();
  const [note, setNote] = useState<string | null>(null);

  const dire = (texte: string) => {
    setNote(texte);
    setTimeout(() => setNote(null), 5000);
  };

  const exporter = async (format: string) => {
    if (execution?.etat !== 'fait') return;
    try {
      const r = await telecharger(adresse(cle, 'exporter'), { sql: execution.sql, format });
      if (r.headers.get('x-tronque') === 'true') dire(t.exportTronque);
    } catch (e) {
      dire(expliquer(enErreurApi(e), { sql, dialecte, schema: schemaActuel() }).titre);
    }
  };
  const graphique = useGraphiqueMontre();
  const partagee = useDocuments((d) => d.lecture);
  const photo = usePartage((p) => p.ouvert?.photo?.contenu);
  const exports = useExports();
  const lecture = execution?.etat === 'fait' && !execution.bilan.ecrit && execution.bilan.resultats.some((r) => r.colonnes.length > 0);

  return (
    <>
      {note && <span className="barre-note" role="status">{note}</span>}
      {(graphique || (photo && 'donnees' in photo)) && <ActionsGraphique detachable={!partagee} />}
      {annulables > 0 && (
        <button
          type="button"
          className="bouton"
          onClick={() =>
            void revenirEnArriere().then((fait) => {
              if (!fait) return;
              dire(t.revenu);
              // Le tableau affiché datait d'avant : on le relit s'il s'agit d'une simple lecture
              if (lecture) void lancer(execution.sql);
            })
          }
        >
          {t.revenir}
        </button>
      )}
      {lecture && !partagee && <PoserSurUnDashboard genre={graphique ? 'graphique' : 'tableau'} />}
      <Menu
        cote="droite"
        entrees={[
          ...(graphique || (photo && 'donnees' in photo) ? [...exports, { genre: 'filet' as const }] : []),
          // L'export complet relit la base : une photo n'en a plus
          { texte: t.csv, inactive: !lecture || !!photo, faire: () => void exporter('csv') },
          { texte: t.csvExcel, inactive: !lecture || !!photo, faire: () => void exporter('csv-excel') },
          { texte: t.json, inactive: !lecture || !!photo, faire: () => void exporter('json') },
          { genre: 'filet' },
          {
            texte: t.fichierSql, inactive: !sql.trim(),
            faire: () => enregistrerFichier(`${sql}\n`, `${nomDeFichier()}.sql`, 'application/sql'),
          },
        ]}
      >
        {t.exporter}
      </Menu>
      <BasculeResultat />
    </>
  );
}
