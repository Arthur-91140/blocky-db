/** Résumé et actions du panneau Résultat, posés dans sa barre de titre. */

import { useState } from 'react';
import { enregistrerFichier, telecharger } from '../api.ts';
import { Menu } from '../composants/Menu.tsx';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { enErreurApi, useExecution, useExecutions } from '../etat/execution.ts';
import { duree, nombre, useTextes } from '../etat/preferences.ts';
import { adresse, schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';

export function ResumeResultat() {
  const t = useTextes().resultat;
  const e = useExecution();
  if (e?.etat !== 'fait' || e.bilan.resultats.length === 0) return null;
  const r = e.bilan.resultats[e.rang] ?? e.bilan.resultats[0]!;
  const n = r.lignes.length;
  let quoi = t.fait;
  if (r.colonnes.length) quoi = r.tronque ? t.premieres(nombre(n)) : t.lignes(nombre(n), n > 1);
  else if (r.modifiees !== null) quoi = t.modifiees(nombre(r.modifiees), r.modifiees);
  return <span className="doux nombre barre-note">{`${quoi} ${t.en(duree(r.duree))}`}</span>;
}

export function ActionsResultat() {
  const t = useTextes().resultat;
  const execution = useExecution();
  const { annulables, revenirEnArriere, lancer } = useExecutions();
  const { nom, sql } = useOnglet();
  const { cle, dialecte } = useSources();
  const [note, setNote] = useState<string | null>(null);

  const dire = (texte: string) => {
    setNote(texte);
    setTimeout(() => setNote(null), 5000);
  };
  const fichier = (nom || 'requete').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();

  const exporter = async (format: string) => {
    if (execution?.etat !== 'fait') return;
    try {
      const r = await telecharger(adresse(cle, 'exporter'), { sql: execution.sql, format });
      if (r.headers.get('x-tronque') === 'true') dire(t.exportTronque);
    } catch (e) {
      dire(expliquer(enErreurApi(e), { sql, dialecte, schema: schemaActuel() }).titre);
    }
  };
  const lecture = execution?.etat === 'fait' && !execution.bilan.ecrit && execution.bilan.resultats.some((r) => r.colonnes.length > 0);

  return (
    <>
      {note && <span className="barre-note" role="status">{note}</span>}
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
      <Menu
        cote="droite"
        entrees={[
          { texte: t.csv, inactive: !lecture, faire: () => void exporter('csv') },
          { texte: t.csvExcel, inactive: !lecture, faire: () => void exporter('csv-excel') },
          { texte: t.json, inactive: !lecture, faire: () => void exporter('json') },
          { genre: 'filet' },
          {
            texte: t.fichierSql, inactive: !sql.trim(),
            faire: () => enregistrerFichier(`${useDocuments.getState().onglets.find((o) => o.id === useDocuments.getState().actif)!.sql}\n`, `${fichier}.sql`, 'application/sql'),
          },
        ]}
      >
        {t.exporter}
      </Menu>
    </>
  );
}
