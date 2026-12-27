/** Plan de la base, en lecture : tables, colonnes et clés étrangères. */

import type { TableSchema } from '@blocky-db/sql';
import { Background, Handle, Position, ReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeProps, ReactFlowInstance } from '@xyflow/react';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Cle, Plus } from '../composants/Icones.tsx';
import { ajouterALaRequete, typeCourt } from '../composants/Tables.tsx';
import { nombre, surZoom, usePreferences, useTextes } from '../etat/preferences.ts';
import { useSources } from '../etat/sources.ts';
import { planEntier } from '../wireframe/disposition.ts';
import { LARGEUR, colonnesMontrees, disposerSchema, nomComplet, tableVisee } from './disposition.ts';

type NoeudTable = Node<{ table: TableSchema }>;

const Table = memo(function Table({ data: { table } }: NodeProps<NoeudTable>) {
  const t = useTextes();
  const estime = useSources((s) => s.dialecte === 'postgres');
  const montrees = colonnesMontrees(table);
  return (
    <div className="etape etape-table schema-table" data-teinte="source">
      <header>
        <strong title={nomComplet(table)}>{nomComplet(table)}</strong>
        <span className="pousse" />
        {table.genre === 'vue' ? <span className="etape-compte">{t.tables.vue}</span> : table.lignes !== null && <span className="nombre etape-compte">{`${estime ? '~' : ''}${nombre(table.lignes)}`}</span>}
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
              <span className="doux colonne-type">{typeCourt(c.type)}</span>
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
const cadrage = () => planEntier(usePreferences.getState().zoom);

export function VueSchema() {
  const t = useTextes().schema;
  const { tables, cle } = useSources();
  const zoom = usePreferences((p) => p.zoom);
  const { nodes, edges } = useMemo(() => {
    const places = disposerSchema(tables);
    const noeuds = tables.map((table): NoeudTable => ({ id: nomComplet(table), type: 'table', data: { table }, position: places[nomComplet(table)]!, width: LARGEUR }));
    const fils = tables.flatMap((table) =>
      table.cles.flatMap((c, k): Edge[] => {
        const cible = tableVisee(tables, table, c.table);
        const de = c.colonnes[0]!;
        const vers = c.cibles[0] ?? cible?.colonnes.find((x) => x.cle)?.nom;
        if (!cible || !vers) return [];
        const [ici, la] = [nomComplet(table), nomComplet(cible)];
        const aGauche = places[la]!.x < places[ici]!.x;
        return [{
          id: `${ici}:${k}`, source: ici, target: la, selectable: false,
          sourceHandle: aGauche ? `gs:${de}` : `d:${de}`, targetHandle: aGauche ? `dt:${vers}` : `g:${vers}`,
        }];
      }),
    );
    return { nodes: noeuds, edges: fils };
  }, [tables]);

  // Le plan reste entier quand le panneau change de taille, tant qu'on ne l'a pas déplacé soi-même
  const cadre = useRef<HTMLDivElement>(null);
  const flux = useRef<ReactFlowInstance<NoeudTable> | null>(null);
  const deplace = useRef(false);
  const vide = tables.length === 0;
  useEffect(() => {
    if (!cadre.current) return;
    const observateur = new ResizeObserver(() => !deplace.current && void flux.current?.fitView(cadrage()));
    observateur.observe(cadre.current);
    return () => observateur.disconnect();
  }, [vide]);

  // Déplacé, il suit le zoom de l'affichage là où on l'a laissé
  useEffect(() => surZoom((rapport) => {
    const vue = flux.current?.getViewport();
    if (vue) void flux.current?.setViewport({ x: vue.x * rapport, y: vue.y * rapport, zoom: vue.zoom * rapport });
  }), []);

  if (vide) return <p className="resultat-vide doux">{t.vide}</p>;
  return (
    <div className="schema" ref={cadre}>
      <ReactFlow
        // Une autre base repart d'une feuille neuve
        key={`${cle}:${tables.map(nomComplet).join()}`}
        defaultNodes={nodes} defaultEdges={edges} nodeTypes={TYPES} elementsSelectable={false} nodesConnectable={false} deleteKeyCode={null}
        onInit={(f) => {
          flux.current = f;
          deplace.current = false;
        }}
        onMoveStart={(e) => (deplace.current ||= e !== null)}
        fitView fitViewOptions={cadrage()} minZoom={0.2 * zoom} maxZoom={1.6 * zoom} panOnScroll proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} size={1} color="var(--ligne-douce)" />
      </ReactFlow>
    </div>
  );
}
