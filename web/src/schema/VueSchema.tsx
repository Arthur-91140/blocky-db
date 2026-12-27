/** Plan de la base, en lecture : tables, colonnes et clés étrangères. */

import type { TableSchema } from '@blocky-db/sql';
import { Background, Handle, Position, ReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeProps } from '@xyflow/react';
import { memo, useMemo } from 'react';
import { Cle, Plus } from '../composants/Icones.tsx';
import { ajouterALaRequete } from '../composants/Tables.tsx';
import { nombre, useTextes } from '../etat/preferences.ts';
import { useSources } from '../etat/sources.ts';
import { LARGEUR, colonnesMontrees, disposerSchema } from './disposition.ts';

type NoeudTable = Node<{ table: TableSchema }>;

const Table = memo(function Table({ data: { table } }: NodeProps<NoeudTable>) {
  const t = useTextes();
  const montrees = colonnesMontrees(table);
  return (
    <div className="etape etape-table schema-table" data-teinte="source">
      <header>
        <strong>{table.nom}</strong>
        <span className="pousse" />
        {table.genre === 'vue' ? <span className="etape-compte">{t.tables.vue}</span> : table.lignes !== null && <span className="nombre etape-compte">{nombre(table.lignes)}</span>}
        <button type="button" className="etape-retirer nodrag" title={t.schema.ajouter} aria-label={t.tables.ajouter(table.nom)} onClick={() => ajouterALaRequete(table)}>
          <Plus />
        </button>
      </header>
      <ul>
        {montrees.map((c) => (
          <li key={c.nom}>
            <Handle id={`g:${c.nom}`} type="target" position={Position.Left} isConnectable={false} className="attache-cachee" />
            <Handle id={`gs:${c.nom}`} type="source" position={Position.Left} isConnectable={false} className="attache-cachee" />
            <div className="schema-colonne">
              <span>{c.nom}</span>
              {c.cle && <Cle />}
              <span className="doux colonne-type">{c.type.toLowerCase()}</span>
            </div>
            <Handle id={`d:${c.nom}`} type="source" position={Position.Right} isConnectable={false} className="attache-cachee" />
            <Handle id={`dt:${c.nom}`} type="target" position={Position.Right} isConnectable={false} className="attache-cachee" />
          </li>
        ))}
        {montrees.length < table.colonnes.length && <li className="doux schema-colonne">{t.wireframe.autresColonnes(table.colonnes.length - montrees.length)}</li>}
      </ul>
    </div>
  );
});

const TYPES = { table: Table };

export function VueSchema() {
  const t = useTextes().schema;
  const { tables, cle } = useSources();
  const { nodes, edges } = useMemo(() => {
    const places = disposerSchema(tables);
    const noeuds = tables.map((table): NoeudTable => ({ id: table.nom, type: 'table', data: { table }, position: places[table.nom]!, width: LARGEUR }));
    const fils = tables.flatMap((table) =>
      table.cles.flatMap((c, k): Edge[] => {
        const cible = tables.find((x) => x.nom === c.table);
        const de = c.colonnes[0]!;
        const vers = c.cibles[0] ?? cible?.colonnes.find((x) => x.cle)?.nom;
        if (!cible || !vers) return [];
        const aGauche = places[cible.nom]!.x < places[table.nom]!.x;
        return [{
          id: `${table.nom}:${k}`, source: table.nom, target: cible.nom, selectable: false,
          sourceHandle: aGauche ? `gs:${de}` : `d:${de}`, targetHandle: aGauche ? `dt:${vers}` : `g:${vers}`,
        }];
      }),
    );
    return { nodes: noeuds, edges: fils };
  }, [tables]);

  if (tables.length === 0) return <p className="resultat-vide doux">{t.vide}</p>;
  return (
    <div className="schema">
      <ReactFlow
        // Une autre base repart d'une feuille neuve
        key={`${cle}:${tables.map((x) => x.nom).join()}`}
        defaultNodes={nodes} defaultEdges={edges} nodeTypes={TYPES} elementsSelectable={false} nodesConnectable={false} deleteKeyCode={null}
        fitView fitViewOptions={{ padding: 0.06, maxZoom: 1 }} minZoom={0.2} maxZoom={1.6} panOnScroll proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} size={1} color="var(--ligne-douce)" />
      </ReactFlow>
    </div>
  );
}
