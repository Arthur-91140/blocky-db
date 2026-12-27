/** Wireframe : les tables, les fils et les étapes de la requête, modifiables sur place. */

import { ajouterTable, nomDeTable, planDe, relier } from '@blocky-db/sql';
import type { Etape } from '@blocky-db/sql';
import { Background, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Connection, Edge, OnNodesChange } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { ajouterALaRequete } from '../composants/Tables.tsx';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { sqlDeLEtape, useApercus } from './apercus.ts';
import { Contexte, modifier, sourcesDe } from './contexte.ts';
import { LARGEUR_ETAPE, LARGEUR_TABLE, descend, disposer, planEntier } from './disposition.ts';
import type { Taille } from './disposition.ts';
import { TYPES_DE_NOEUDS } from './Noeuds.tsx';
import type { NoeudEtape } from './Noeuds.tsx';
import { cheminDeLEtape, niveauDuChemin, racineDe, requeteAu, requeteAutonome } from './niveaux.ts';
import { useWireframeOuvert } from './ouvert.ts';

const APERCU = 'apercu';
const estApercu = (n: { id: string }) => n.id === APERCU;

function Plan() {
  const t = useTextes().wireframe;
  const flux = useReactFlow<NoeudEtape>();
  const surface = useRef<HTMLDivElement>(null);
  const { lu, version, choisi, choisir } = useDocuments();
  const onglet = useOnglet();
  const { tables, donnees } = useSources();
  const { niveau, ouvrir, brancher } = useWireframeOuvert();
  /** Zoom de l'affichage, que le plan ne prend qu'une fois son panneau à la bonne taille. */
  const [zoom, setZoom] = useState(() => usePreferences.getState().zoom);
  const [nodes, setNodes] = useState<NoeudEtape[]>([]);
  const [etapeChoisie, setEtapeChoisie] = useState('');
  /** Étapes rangées en colonnes : l'aperçu se pose alors à droite, et non dessous. */
  const [colonnes, setColonnes] = useState(false);
  const mesures = useRef(new Map<string, Taille>());
  const demander = useApercus((a) => a.demander);

  // ---------------------------------------------------------------- niveau affiché

  const instructions = lu.instructions;
  const premier = instructions.map((_, k) => racineDe(instructions, k)).find((n) => n !== null) ?? null;
  const requete = niveau ? requeteAu(instructions, niveau) : null;
  useEffect(() => {
    if (!requete && niveau !== premier) ouvrir(premier);
  }, [requete, niveau, premier, ouvrir]);

  // Le curseur est passé dans une autre requête du script, ou dans une sous-requête
  useEffect(() => {
    if (!choisi || choisi.par === 'wireframe') return;
    const vise = niveauDuChemin(choisi.chemin);
    if (vise && vise !== niveau && requeteAu(instructions, vise)) ouvrir(vise);
  }, [choisi]);

  const plan = useMemo(() => (requete ? planDe(requete) : null), [requete, version]);
  const sources = useMemo(() => (niveau ? sourcesDe(niveau) : []), [niveau, version, tables]);

  // ---------------------------------------------------------------- nœuds et fils

  const cleDe = useCallback((id: string) => `${niveau}/${id}`, [niveau]);

  const placer = useCallback(
    (garder: boolean) => {
      if (!plan) return setNodes([]);
      const taille = (e: Etape): Taille => mesures.current.get(e.id) ?? estimer(e);
      const estimer = (e: Etape): Taille =>
        e.genre === 'table'
          ? { largeur: LARGEUR_TABLE, hauteur: 40 + 23 * Math.min(10, sources[e.selection]?.[e.jointure + 1]?.colonnes?.length ?? 1) }
          : { largeur: LARGEUR_ETAPE, hauteur: 84 };
      const { clientWidth, clientHeight } = surface.current ?? { clientWidth: 0, clientHeight: 0 };
      const { places: auto, enColonnes } = disposer(plan, taille, { largeur: (clientWidth || 900) / zoom, hauteur: (clientHeight || 420) / zoom });
      setColonnes(enColonnes);
      const places = garder ? useDocuments.getState().onglets.find((o) => o.id === onglet.id)!.places : {};
      setNodes((avant) => [
        ...plan.etapes.map((e): NoeudEtape => {
          const ancien = avant.find((n) => n.id === e.id);
          return {
            ...ancien, id: e.id, type: e.genre === 'table' ? 'table' : 'operation', data: { etape: e },
            position: places[cleDe(e.id)] ?? auto[e.id]!, selected: e.id === etapeChoisie,
          };
        }),
        ...avant.filter(estApercu),
      ]);
    },
    [plan, sources, onglet.id, cleDe, etapeChoisie, zoom],
  );
  useEffect(() => placer(true), [placer]);

  const edges = useMemo<Edge[]>(() => {
    if (!plan) return [];
    const place = new Map(nodes.map((n) => [n.id, n.position]));
    const fils: Edge[] = plan.fils.map((f) => {
      const [de, vers] = [place.get(f.de), place.get(f.vers)];
      const vertical = !!de && !!vers && f.colonne === null && f.entree === 'a' && descend(de, vers);
      return {
        id: f.id, source: f.de, target: f.vers, selectable: false, focusable: false, type: vertical ? 'straight' : 'default',
        sourceHandle: vertical ? 'bas' : f.colonne ? `c:${f.colonne}` : 'sortie', targetHandle: vertical ? 'haut' : f.entree,
      };
    });
    if (nodes.some(estApercu) && etapeChoisie) {
      fils.push({
        id: APERCU, source: etapeChoisie, target: APERCU, type: 'straight', className: 'fil-apercu', selectable: false,
        sourceHandle: colonnes ? 'sortie' : 'bas', targetHandle: colonnes ? 'gauche' : 'haut',
      });
    }
    return fils;
  }, [plan, nodes, etapeChoisie, colonnes]);

  const surChangement = useCallback<OnNodesChange<NoeudEtape>>((changements) => {
    setNodes((avant) => {
      const apres = changements.applyTo(avant);
      for (const n of apres) {
        if (n.measured?.width && n.measured.height) mesures.current.set(n.id, { largeur: n.measured.width, hauteur: n.measured.height });
      }
      return apres;
    });
  }, []);

  // ---------------------------------------------------------------- étape choisie et aperçu

  const choisirEtape = useCallback(
    (id: string) => {
      setEtapeChoisie(id);
      const e = plan?.etapes.find((x) => x.id === id);
      choisir(e && niveau ? cheminDeLEtape(niveau, e) : null, 'wireframe');
    },
    [plan, niveau, choisir],
  );

  // Clause choisie dans une autre vue
  useEffect(() => {
    if (!choisi || choisi.par === 'wireframe' || !plan || !niveau) return;
    setEtapeChoisie(plan.etapes.find((e) => e.genre !== 'table' && cheminDeLEtape(niveau, e) === choisi.chemin)?.id ?? plan.etapes.find((e) => cheminDeLEtape(niveau, e) === choisi.chemin)?.id ?? '');
  }, [choisi, plan, niveau]);

  const etape = plan?.etapes.find((e) => e.id === etapeChoisie);
  const sql = etape && niveau ? sqlDeLEtape(requeteAutonome(instructions, niveau), etape) : null;
  const parClic = choisi?.par === 'wireframe' && donnees;
  useEffect(() => {
    if (!sql || !parClic) return;
    // Le temps de finir une frappe ou un geste
    const attente = setTimeout(() => void demander(sql), 150);
    return () => clearTimeout(attente);
  }, [sql?.lignes, parClic, demander]);

  // L'aperçu se pose à côté de l'étape, et la suit
  const cible = nodes.find((n) => n.id === etapeChoisie);
  const [cx, cy] = [cible?.position.x, cible?.position.y];
  const [cl, ch] = [cible?.measured?.width ?? LARGEUR_ETAPE, cible?.measured?.height ?? 90];
  useEffect(() => {
    setNodes((avant) => {
      const sans = avant.filter((n) => !estApercu(n));
      if (!etape || !parClic || cx === undefined || cy === undefined) return sans.length === avant.length ? avant : sans;
      const position = colonnes ? { x: cx + cl + 34, y: cy } : { x: Math.max(0, cx - 130), y: cy + ch + 44 };
      return [...sans, { ...avant.find(estApercu), id: APERCU, type: 'apercu', data: { etape }, position, draggable: false, selectable: false, zIndex: 20 }];
    });
  }, [etape, parClic, colonnes, cx, cy, cl, ch]);

  // S'il dépasse du panneau, on fait défiler juste assez pour le voir en entier
  const apercu = nodes.find(estApercu);
  const [al, ah] = [apercu?.measured?.width, apercu?.measured?.height];
  useEffect(() => {
    const s = surface.current;
    if (!apercu || !al || !ah || !s) return;
    const { x, y, zoom } = flux.getViewport();
    const bords = { gauche: apercu.position.x * zoom + x, haut: apercu.position.y * zoom + y };
    const [droite, bas] = [bords.gauche + al * zoom, bords.haut + ah * zoom];
    const dx = Math.min(0, s.clientWidth - 12 - droite) || Math.max(0, 12 - bords.gauche);
    const dy = Math.min(0, s.clientHeight - 12 - bas) || Math.max(0, 12 - bords.haut);
    if (dx || dy) void flux.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 180 });
  }, [etapeChoisie, al, ah, flux]);

  // ---------------------------------------------------------------- gestes

  const surFil = (c: Connection) => {
    const table = (id: string) => {
      const e = plan?.etapes.find((x) => x.id === id);
      const s = e && requete?.selections[e.selection];
      const x = e && s && (e.jointure < 0 ? s.source : s.jointures[e.jointure]?.table);
      return x ? { nom: nomDeTable(x), selection: e.selection } : null;
    };
    const [a, b] = [table(c.source), table(c.target)];
    const colonne = (poignee: string | null) => poignee?.replace(/^[gc]:/, '') ?? '';
    if (!a || !b || a.selection !== b.selection || !niveau) return;
    modifier(niveau, (r) => void relier(r, a.selection, { table: a.nom, colonne: colonne(c.sourceHandle) }, { table: b.nom, colonne: colonne(c.targetHandle) }, schemaActuel()));
  };

  const surDepot = (e: DragEvent) => {
    const nom = e.dataTransfer.getData('application/x-table');
    const table = tables.find((x) => `${x.schema ?? ''}.${x.nom}` === nom);
    if (!table) return;
    e.preventDefault();
    if (niveau && requete) modifier(niveau, (r) => ajouterTable(r, 0, table, schemaActuel()));
    else ajouterALaRequete(table);
  };

  useEffect(() => {
    brancher({
      ranger: () => {
        useDocuments.getState().placer(Object.fromEntries(Object.entries(onglet.places).filter(([cle]) => !cle.startsWith(`${niveau}/`))));
        placer(false);
        requestAnimationFrame(() => void flux.fitView({ ...planEntier(zoom), duration: 200 }));
      },
      toutVoir: () => void flux.fitView({ ...planEntier(zoom), duration: 200 }),
      choisir: choisirEtape,
    });
  }, [brancher, placer, flux, onglet.places, niveau, choisirEtape, zoom]);

  // Recadre à l'ouverture d'une requête ou d'un niveau, et à un autre zoom, quand les tailles sont connues
  const cadrage = `${onglet.id}|${niveau}|${zoom}`;
  const cadre = useRef('');
  useEffect(() => {
    if (cadre.current === cadrage || nodes.length === 0 || !nodes.every((n) => n.measured)) return;
    cadre.current = cadrage;
    placer(true);
    requestAnimationFrame(() => void flux.fitView(planEntier(zoom)));
  }, [cadrage, nodes, placer, flux, zoom]);

  const utiles = edges.flatMap((e) => [`${e.source}:${e.sourceHandle}`, `${e.target}:${e.targetHandle}`]).join('|');
  const contexte = useMemo(
    () => (niveau && requete ? { niveau, requete, sources, attaches: new Set(utiles.split('|')), ouvrir, choisir: choisirEtape } : null),
    [niveau, requete, sources, utiles, ouvrir, choisirEtape],
  );

  const vide = !contexte;
  useEffect(() => {
    if (!surface.current) return;
    let attente: ReturnType<typeof setTimeout>;
    // Dockview s'y reprend à deux fois : la première taille n'est pas toujours la bonne
    const observateur = new ResizeObserver(() => {
      clearTimeout(attente);
      attente = setTimeout(() => setZoom(usePreferences.getState().zoom), 80);
    });
    observateur.observe(surface.current);
    return () => {
      clearTimeout(attente);
      observateur.disconnect();
    };
  }, [vide]);

  const instruction = instructions[0];
  if (!contexte) {
    const texte = !instruction ? t.vide : instruction.type === 'instruction_libre' ? t.libre : t.ecriture;
    return (
      <div ref={surface} className="wireframe-vide doux" onDragOver={(e) => e.preventDefault()} onDrop={surDepot}>
        <p>{texte}</p>
      </div>
    );
  }
  return (
    <Contexte.Provider value={contexte}>
      <div ref={surface} className="wireframe-plan">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={TYPES_DE_NOEUDS}
          onNodesChange={surChangement}
          elementsSelectable={false}
          onNodeClick={(_, n) => !estApercu(n) && choisirEtape(n.id)}
          onPaneClick={() => choisirEtape('')}
          onNodeDragStop={(_, n) => useDocuments.getState().placer({ ...onglet.places, [cleDe(n.id)]: n.position })}
          onConnect={surFil}
          isValidConnection={(c) => c.source !== c.target && !!c.sourceHandle?.startsWith('c:') && !!c.targetHandle?.startsWith('g:')}
          onDragOver={(e) => e.preventDefault()}
          onDrop={surDepot}
          deleteKeyCode={null}
          minZoom={0.3 * zoom}
          maxZoom={1.6 * zoom}
          panOnScroll
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} size={1} color="var(--ligne-douce)" />
        </ReactFlow>
      </div>
    </Contexte.Provider>
  );
}

/** Chemin des requêtes imbriquées, pour remonter d'un niveau. */
function Niveaux() {
  const t = useTextes().wireframe;
  const instructions = useDocuments((d) => d.lu.instructions);
  const { niveau, ouvrir } = useWireframeOuvert();
  if (!niveau) return null;
  const racines = instructions.map((_, k) => racineDe(instructions, k)).filter((n) => n !== null);
  const etapes = niveau.split('.').flatMap((p, k, pas) => (p === 'requete' ? [pas.slice(0, k + 1).join('.')] : []));
  if (etapes.length < 2 && racines.length < 2) return null;
  const nomDe = (chemin: string): string => {
    const cte = /ctes\.(\d+)\.requete$/.exec(chemin);
    if (!cte) return etapes[0] === chemin ? t.principale : t.sousRequete;
    return requeteAu(instructions, chemin.replace(/\.ctes\.\d+\.requete$/, ''))?.ctes[Number(cte[1])]?.nom ?? '';
  };
  return (
    <nav className="wireframe-niveaux">
      {racines.length > 1 && (
        <select className="champ" value={etapes[0]} onChange={(e) => ouvrir(e.target.value)}>
          {racines.map((r) => <option key={r} value={r}>{t.instruction(Number(r.split('.')[0]) + 1, instructions.length)}</option>)}
        </select>
      )}
      {etapes.length > 1 && etapes.map((e, k) => (
        <span key={e}>
          {k > 0 && ' / '}
          {k < etapes.length - 1 ? <button type="button" className="lien" onClick={() => ouvrir(e)}>{nomDe(e)}</button> : <strong>{nomDe(e)}</strong>}
        </span>
      ))}
    </nav>
  );
}

export function VueWireframe() {
  const { tables, cle } = useSources();
  const vider = useApercus((a) => a.vider);
  // La structure est relue après chaque écriture : les aperçus gardés ne valent alors plus rien
  useEffect(() => vider(), [tables, cle, vider]);
  return (
    <div className="wireframe">
      <Niveaux />
      <ReactFlowProvider>
        <Plan />
      </ReactFlowProvider>
    </div>
  );
}
