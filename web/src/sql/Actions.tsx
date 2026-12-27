/** Actions du panneau SQL, posées dans sa barre de titre. */

import { useState } from 'react';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';

export function ActionsSql() {
  const t = useTextes().sql;
  const { sql } = useOnglet();
  const { formater, lu, lecture } = useDocuments();
  const [copie, setCopie] = useState(false);
  const vide = !sql.trim();
  return (
    <>
      {!lecture && <button type="button" className="bouton" disabled={vide || lu.erreur !== null} onClick={formater}>{t.formater}</button>}
      <button
        type="button"
        className="bouton"
        disabled={vide}
        onClick={() =>
          void navigator.clipboard.writeText(sql).then(() => {
            setCopie(true);
            setTimeout(() => setCopie(false), 1500);
          })
        }
      >
        {copie ? t.copie : t.copier}
      </button>
    </>
  );
}
