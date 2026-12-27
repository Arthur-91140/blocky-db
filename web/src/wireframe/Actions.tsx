/** Actions du panneau Wireframe : ajouter une étape, ranger, cadrer. */

import { ajouterTable, binaire, colonne, etoile, fonction, nombre as nombreSql, selection, sortie, table } from '@blocky-db/sql';
import type { Expression, Requete } from '@blocky-db/sql';
import { Historique } from '../blocs/Actions.tsx';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { ajouterALaRequete } from '../composants/Tables.tsx';
import { useDocuments } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { modifier, sourcesDe } from './contexte.ts';
import { requeteAu } from './niveaux.ts';
import { useWireframeOuvert } from './ouvert.ts';

export function ActionsWireframe() {
  const t = useTextes().wireframe;
  const { niveau, commandes } = useWireframeOuvert();
  const instructions = useDocuments((d) => d.lu.instructions);
  const tables = useSources((s) => s.tables);
  const r = niveau ? requeteAu(instructions, niveau) : null;

  const entrees = (): Entree[] => {
    const s = r?.selections[0];
    const sources = niveau ? sourcesDe(niveau)[0] : undefined;
    const premiere = sources?.[0];
    const c = premiere?.colonnes?.[0]?.nom ?? 'id';
    const col = colonne(c, (sources?.length ?? 0) > 1 ? premiere!.nom : null);
    const ajouter = (faire: (x: Requete) => void) => () => niveau && modifier(niveau, faire);
    const total: Expression = fonction('COUNT', etoile());
    const etapes: Entree[] = [
      { texte: t.filtre, inactive: !s?.source || s.filtre !== null, faire: ajouter((x) => (x.selections[0]!.filtre = { type: 'est_nul', expression: col, negation: true })) },
      {
        texte: t.groupes, inactive: !s?.source || s.groupes.length > 0,
        faire: ajouter((x) => {
          // Un regroupement n'a de sens qu'avec ses colonnes et un compte
          x.selections[0]!.groupes = [col];
          x.selections[0]!.colonnes = [sortie(col), sortie(total)];
        }),
      },
      { texte: t.filtreGroupe, inactive: !s || s.groupes.length === 0 || s.filtreGroupe !== null, faire: ajouter((x) => (x.selections[0]!.filtreGroupe = binaire(total, '>', nombreSql(1)))) },
      { texte: t.tri, inactive: !s?.source || (r?.tri.length ?? 0) > 0, faire: ajouter((x) => (x.tri = [{ type: 'tri', expression: s!.colonnes[0]?.expression.type === 'colonne' ? s!.colonnes[0].expression : col, sens: 'ASC', nuls: null }])) },
      { texte: t.limite, inactive: !s || r?.limite !== null, faire: ajouter((x) => (x.limite = nombreSql(100))) },
      {
        texte: 'UNION', inactive: !s?.source,
        faire: ajouter((x) => x.selections.push(selection({ lien: 'UNION', colonnes: x.selections[0]!.colonnes, source: premiere?.table.type === 'table' ? table(premiere.table.nom, null, premiere.table.schema) : null }))),
      },
    ];
    return [
      { genre: 'titre', texte: t.table },
      ...tables.slice(0, 40).map((x) => ({
        texte: x.nom,
        faire: () => (niveau && r ? modifier(niveau, (q) => ajouterTable(q, 0, x, schemaActuel())) : ajouterALaRequete(x)),
      })),
      ...(r ? [{ genre: 'filet' as const }, ...etapes] : []),
    ];
  };

  return (
    <>
      <Menu cote="droite" entrees={entrees}>{t.ajouter}</Menu>
      <Historique />
      <button type="button" className="bouton" disabled={!r} onClick={() => commandes?.ranger()}>{t.ranger}</button>
      <button type="button" className="bouton" disabled={!r} onClick={() => commandes?.toutVoir()}>{t.toutVoir}</button>
    </>
  );
}
