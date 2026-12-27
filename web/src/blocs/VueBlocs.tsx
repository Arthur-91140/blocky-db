/** Espace de travail des blocs, relié au document partagé. */

import * as Blockly from 'blockly/core';
import * as enBlockly from 'blockly/msg/en';
import * as frBlockly from 'blockly/msg/fr';
import { useEffect, useRef, useState } from 'react';
import type { Instruction } from '@blocky-db/sql';
import { useDocuments } from '../etat/documents.ts';
import { blocDuChemin, cheminDuBloc } from '../etat/liens.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { useSources } from '../etat/sources.ts';
import { activer } from './champs.ts';
import { definirLesBlocs } from './definitions.ts';
import type { BlocSql } from './definitions.ts';
import { brancherPalette, definitionPalette } from './palette.ts';
import { NOM_RENDU, themeCourant } from './rendu.ts';
import { VersArbre } from './versArbre.ts';
import { VersBlocs } from './versBlocs.ts';

/** Espace affiché, pour les actions de la barre de titre et l'export en image. */
export const espaceCourant: { valeur: Blockly.WorkspaceSvg | null } = { valeur: null };

const MARGE = 20;
const ECART = 30;

function preparerBlockly(): void {
  definirLesBlocs();
  const { registry: raccourcis } = Blockly.ShortcutRegistry;
  const { registry: menus } = Blockly.ContextMenuRegistry;
  const documents = () => useDocuments.getState();
  // L'historique est commun aux trois vues : celui de Blockly s'efface devant lui
  for (const [nom, faire] of [['undo', () => documents().revenir()], ['redo', () => documents().retablir()]] as const) {
    const ancien = raccourcis.getRegistry()[nom];
    if (!ancien) continue;
    raccourcis.unregister(nom);
    raccourcis.register({ ...ancien, preconditionFn: () => true, callback: () => (faire(), true) });
  }
  for (const id of ['blockInline', 'blockCollapseExpand', 'blockDisable', 'blockHelp', 'cleanWorkspace', 'undoWorkspace', 'redoWorkspace', 'collapseWorkspace', 'expandWorkspace']) {
    if (menus.getItem(id)) menus.unregister(id);
  }
}
let prepare = false;

function parler(langue: 'fr' | 'en'): void {
  Blockly.setLocale((langue === 'fr' ? frBlockly : enBlockly) as unknown as Record<string, string>);
}

/** Un bloc de condition prend la couleur de la clause où il se trouve. */
function accorderLesCouleurs(espace: Blockly.WorkspaceSvg): void {
  for (const b of espace.getAllBlocks(false)) {
    if (!['sql_condition', 'sql_logique', 'sql_non', 'sql_existe'].includes(b.type)) continue;
    let p = b.getParent();
    while (p && p.outputConnection && ['sql_condition', 'sql_logique', 'sql_non', 'sql_existe'].includes(p.type)) p = p.getParent();
    const style = p && !p.outputConnection ? p.getStyleName() : 'filtre';
    if (b.getStyleName() !== style) b.setStyle(style);
  }
}

/**
 * Range un bloc arrivé d'un clic, sans glisser : une clause rejoint la requête
 * en cours à la place où le SQL l'attend, sinon elle se pose en dessous.
 */
function ranger(espace: Blockly.WorkspaceSvg, bloc: Blockly.BlockSvg, voisin: Blockly.BlockSvg | null): void {
  const piles = espace.getTopBlocks(true).filter((b) => b !== bloc);
  const cible = voisin?.getRootBlock() ?? piles.at(-1);
  const { connectionChecker: juge } = espace;
  if (cible && bloc.previousConnection) {
    const dernier = bloc.lastConnectionInStack(false);
    let place: Blockly.RenderedConnection | null = null;
    for (let b: Blockly.BlockSvg | null = cible; b; b = b.getNextBlock()) {
      const suite = b.getNextBlock()?.previousConnection;
      const passe = juge.canConnect(b.nextConnection, bloc.previousConnection, false);
      if (passe && (!suite || (dernier && juge.canConnect(dernier, suite, false)))) place = b.nextConnection as Blockly.RenderedConnection;
    }
    if (place) {
      const suite = place.targetConnection;
      place.connect(bloc.previousConnection);
      if (suite && dernier && !dernier.isConnected()) dernier.connect(suite);
      return;
    }
  }
  const bas = Math.max(0, ...piles.map((b) => b.getRelativeToSurfaceXY().y + b.getHeightWidth().height));
  bloc.moveTo(new Blockly.utils.Coordinate(MARGE, bas ? bas + ECART : MARGE));
}

/** Place les requêtes les unes sous les autres, dans l'ordre du texte. */
function aligner(blocs: Blockly.BlockSvg[], depuis = MARGE): number {
  let y = depuis;
  for (const b of blocs) {
    b.moveTo(new Blockly.utils.Coordinate(MARGE, y));
    y += b.getHeightWidth().height + ECART;
  }
  return y;
}

export function VueBlocs() {
  const t = useTextes().blocs;
  const cadre = useRef<HTMLDivElement>(null);
  const espace = useRef<Blockly.WorkspaceSvg | null>(null);
  const silence = useRef(false);
  /** Le prochain bloc créé vient d'un clic dans la palette. */
  const depuisLaPalette = useRef(false);
  const dernierChoisi = useRef<string | null>(null);
  const [pret, setPret] = useState(false);
  const { version, origine, choisi, lu, dialecte, lecture } = useDocuments();
  const { langue, sombre } = usePreferences();
  const tables = useSources((s) => s.tables);
  const vide = lu.instructions.length === 0;

  // ---------------------------------------------------------------- mise en place

  useEffect(() => {
    let ws: Blockly.WorkspaceSvg | undefined;
    let observateur: ResizeObserver | undefined;
    let annule = false;
    if (!prepare) preparerBlockly();
    prepare = true;

    // Les champs se mesurent à l'écran : les polices doivent être là avant
    void Promise.all(['600 14px', '700 14px', '400 13px'].map((p) =>
      Promise.all([document.fonts.load(`${p} "Atkinson Hyperlegible Next Variable"`), document.fonts.load(`${p} "Atkinson Hyperlegible Mono Variable"`)]),
    )).then(() => {
      if (annule || !cadre.current) return;
      parler(usePreferences.getState().langue);
      ws = Blockly.inject(cadre.current, {
        toolbox: definitionPalette(), renderer: NOM_RENDU, theme: themeCourant(), media: '/blockly/', sounds: false, trashcan: false,
        move: { scrollbars: true, drag: true, wheel: true }, zoom: { wheel: true, controls: false, startScale: 1, minScale: 0.4, maxScale: 2, pinch: true },
      });
      ws.MAX_UNDO = 0;
      brancherPalette(ws);
      espace.current = ws;
      espaceCourant.valeur = ws;
      // Pour l'inspecter depuis la console pendant le développement
      if (import.meta.env.DEV) Object.assign(window, { espaceBlocs: ws });

      let attente: ReturnType<typeof setTimeout> | undefined;
      const synchroniser = () => {
        const e = espace.current;
        if (!e || e.isDragging()) return;
        const d = useDocuments.getState();
        const lecteur = new VersArbre(d.dialecte);
        const instructions: Instruction[] = [];
        for (const b of e.getTopBlocks(true)) {
          const n = b.isInsertionMarker() ? null : lecteur.instruction(b);
          if (n) instructions.push(n);
          b.getSvgRoot().classList.toggle('bloc-detache', !n);
        }
        accorderLesCouleurs(e);
        d.poser(instructions, 'blocs');
      };
      ws.addChangeListener((e) => {
        if (silence.current) return;
        if (e.type === Blockly.Events.SELECTED) {
          const id = (e as Blockly.Events.Selected).newElementId ?? null;
          activer(ws!, id);
          if (id) dernierChoisi.current = id;
          const parents: string[] = [];
          for (let b = id ? ws!.getBlockById(id) : null; b; b = b.getSurroundParent()) parents.push(b.id);
          if (id) useDocuments.getState().choisir(cheminDuBloc(useDocuments.getState().lu.instructions, parents), 'blocs');
          return;
        }
        if (e.isUiEvent || e.type === Blockly.Events.FINISHED_LOADING) return;
        if (e.type === Blockly.Events.BLOCK_CREATE && depuisLaPalette.current) {
          depuisLaPalette.current = false;
          const neuf = ws!.getBlockById((e as Blockly.Events.BlockCreate).blockId ?? '');
          if (neuf && !neuf.getParent() && !ws!.isDragging()) ranger(ws!, neuf, dernierChoisi.current ? ws!.getBlockById(dernierChoisi.current) : null);
        }
        clearTimeout(attente);
        attente = setTimeout(synchroniser, 30);
      });
      const palette = cadre.current.querySelector('.blocklyFlyout');
      palette?.addEventListener('pointerdown', () => (depuisLaPalette.current = true), true);
      observateur = new ResizeObserver(() => ws && Blockly.svgResize(ws));
      observateur.observe(cadre.current);
      setPret(true);
    });

    return () => {
      annule = true;
      observateur?.disconnect();
      ws?.dispose();
      espace.current = null;
      espaceCourant.valeur = null;
      setPret(false);
    };
  }, []);

  // ---------------------------------------------------------------- du document vers les blocs

  const dessiner = (depuisLeDebut: boolean) => {
    const e = espace.current;
    if (!e) return;
    const { lu: { instructions }, dialecte: d } = useDocuments.getState();
    silence.current = true;
    Blockly.Events.disable();
    try {
      // Les blocs mis de côté ne sont pas dans la requête : on les remet après
      const lecteur = new VersArbre(d);
      const detaches = depuisLeDebut ? [] : e.getTopBlocks(true).filter((b) => !lecteur.instruction(b)).map((b) => Blockly.serialization.blocks.save(b));
      Blockly.hideChaff();
      e.clear();
      const versBlocs = new VersBlocs(d);
      const blocs = instructions.map((n) => Blockly.serialization.blocks.append(versBlocs.instruction(n), e) as Blockly.BlockSvg);
      const libres = detaches.filter((x) => x !== null).map((x) => Blockly.serialization.blocks.append(x, e) as Blockly.BlockSvg);
      Blockly.renderManagement.triggerQueuedRenders(e);
      const suite = aligner(blocs);
      aligner(libres, suite);
      for (const b of libres) b.getSvgRoot().classList.add('bloc-detache');
      accorderLesCouleurs(e);
      if (depuisLeDebut) {
        e.setScale(1);
        e.scroll(0, 0);
      }
    } finally {
      Blockly.Events.enable();
      silence.current = false;
    }
  };

  useEffect(() => {
    const e = espace.current;
    if (!pret || !e) return;
    if (e.isReadOnly() !== lecture) {
      e.setIsReadOnly(lecture);
      e.getToolbox()?.setVisible(!lecture);
      Blockly.svgResize(e);
    }
    if (origine !== 'blocs') dessiner(origine === 'ouverture');
  }, [pret, version, origine, lecture]);

  useEffect(() => {
    if (!pret) return;
    parler(langue);
    espace.current?.updateToolbox(definitionPalette());
    dessiner(false);
  }, [pret, langue, dialecte]);

  useEffect(() => {
    if (pret) espace.current?.setTheme(themeCourant());
    if (pret && espace.current) accorderLesCouleurs(espace.current);
  }, [pret, sombre]);

  // La palette propose des tables : elle se referme quand la base change
  useEffect(() => {
    if (pret) espace.current?.getToolbox()?.clearSelection();
  }, [pret, tables]);

  // ---------------------------------------------------------------- clause choisie dans une autre vue

  useEffect(() => {
    const e = espace.current;
    if (!pret || !e) return;
    const id = choisi && !lu.erreur ? blocDuChemin(lu.instructions, choisi.chemin) : null;
    for (const b of e.getAllBlocks(false) as BlocSql[]) b.getSvgRoot().classList.toggle('bloc-choisi', b.id === id);
    if (id && choisi?.par !== 'blocs') montrer(e, id);
  }, [pret, choisi, lu, version]);

  return (
    <div className="vue-blocs">
      <div className="vue-blocs-cadre" ref={cadre} />
      {pret && vide && <p className="vue-blocs-vide doux">{t.vide}</p>}
    </div>
  );
}

/** Fait défiler juste ce qu'il faut pour voir le bloc. */
function montrer(e: Blockly.WorkspaceSvg, id: string): void {
  const b = e.getBlockById(id);
  if (!b) return;
  const vue = e.getMetricsManager().getViewMetrics(true);
  const r = b.getBoundingRectangleWithoutChildren();
  const dehors = r.top < vue.top || r.bottom > vue.top + vue.height || r.left < vue.left || r.left > vue.left + vue.width - 60;
  if (dehors) e.scrollBoundsIntoView(r);
}
