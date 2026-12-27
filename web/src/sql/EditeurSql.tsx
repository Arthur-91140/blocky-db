/** Éditeur de code. Suit le document partagé, et le modifie quand on y tape. */

import { autocompletion, closeBrackets, closeBracketsKeymap, closeCompletion, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import { bracketMatching } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration, EditorView, ViewPlugin, drawSelection, highlightActiveLineGutter, keymap, lineNumbers, placeholder,
} from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import type { Dialecte, Position } from '@blocky-db/sql';
import { useEffect, useMemo, useRef } from 'react';
import { useDisposition } from '../etat/disposition.ts';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution, useExecutions } from '../etat/execution.ts';
import { ouvrirLIa } from '../etat/ia.ts';
import { surZoom, useTextes } from '../etat/preferences.ts';
import { cheminAuCurseur, positionDuChemin } from '../etat/liens.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer, expliquerLecture } from '../langue/erreurs.ts';
import { colorer } from './coloration.ts';
import { suggerer } from './suggestions.ts';

// ------------------------------------------------------------------ couleurs

const teintes = (dialecte: () => Dialecte) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(vue: EditorView) {
        this.decorations = this.calculer(vue);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(changerDialecte)))) this.decorations = this.calculer(u.view);
      }
      calculer(vue: EditorView) {
        const b = new RangeSetBuilder<Decoration>();
        for (const { debut, fin, teinte } of colorer(vue.state.doc.toString(), dialecte())) b.add(debut, fin, Decoration.mark({ class: `sql-${teinte}` }));
        return b.finish();
      }
    },
    { decorations: (p) => p.decorations },
  );

const changerDialecte = StateEffect.define<null>();

// ------------------------------------------------------------------ morceau choisi dans une autre vue

const montrerChoisi = StateEffect.define<{ pos: Position; teinte: string } | null>();
const choisi = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(d, tr) {
    let suite = d.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(montrerChoisi)) continue;
      suite = Decoration.none;
      if (!e.value) continue;
      const { pos, teinte } = e.value;
      const lignes = [];
      for (let l = tr.state.doc.lineAt(pos.debut); ; l = tr.state.doc.line(l.number + 1)) {
        lignes.push(Decoration.line({ class: `sql-choisi sql-choisi-${teinte}` }).range(l.from));
        if (l.to >= pos.fin || l.number >= tr.state.doc.lines) break;
      }
      suite = Decoration.set(lignes);
    }
    return suite;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Mesure qui suit le zoom de l'affichage. */
const px = (n: number) => `calc(${n}px * var(--zoom))`;

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: px(14), backgroundColor: 'transparent', color: 'var(--texte)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--police-code)', lineHeight: '1.62', overflow: 'auto' },
  '.cm-content': { padding: `${px(10)} 0`, caretColor: 'var(--texte)' },
  '.cm-line': { padding: `0 ${px(12)} 0 0` },
  '.cm-gutters': { backgroundColor: 'var(--fond)', color: 'var(--texte-doux)', border: '0', paddingRight: '0' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: px(38), padding: `0 ${px(12)} 0 0` },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--texte)' },
  '.cm-cursor': { borderLeftColor: 'var(--texte)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--bloc-select) 24%, transparent) !important' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', outline: '1px solid var(--fil)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--ligne-douce)' },
  '.cm-placeholder': { color: 'var(--texte-doux)', fontFamily: 'var(--police)' },
});

/** Ne remplace que la partie qui change, pour garder le curseur à sa place. */
function difference(avant: string, apres: string): { from: number; to: number; insert: string } {
  let debut = 0;
  while (debut < avant.length && avant[debut] === apres[debut]) debut++;
  let fin = 0;
  while (fin < avant.length - debut && fin < apres.length - debut && avant.at(-1 - fin) === apres.at(-1 - fin)) fin++;
  return { from: debut, to: avant.length - fin, insert: apres.slice(debut, apres.length - fin) };
}

export function EditeurSql() {
  const t = useTextes();
  const cadre = useRef<HTMLDivElement>(null);
  const vue = useRef<EditorView | null>(null);
  const reglages = useMemo(() => ({ langue: new Compartment(), invite: new Compartment(), lecture: new Compartment() }), []);
  const { sql: texte, id } = useOnglet();
  const { version, origine, lu, dialecte, lecture, choisi: noeud } = useDocuments();
  const { tables } = useSources();
  const execution = useExecution();
  const iaOuverte = useDisposition((d) => d.visibles.includes('ia'));

  useEffect(() => {
    const langue = (d: Dialecte) => sql({ dialect: d === 'postgres' ? PostgreSQL : SQLite });
    const v = new EditorView({
      parent: cadre.current!,
      state: EditorState.create({
        doc: useDocuments.getState().onglets.find((o) => o.id === useDocuments.getState().actif)!.sql,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          drawSelection(),
          bracketMatching(),
          closeBrackets(),
          highlightSelectionMatches(),
          EditorState.tabSize.of(2),
          reglages.langue.of(langue(useDocuments.getState().dialecte)),
          reglages.invite.of([]),
          reglages.lecture.of([]),
          autocompletion({ override: [suggerer(schemaActuel)], icons: false, closeOnBlur: true }),
          teintes(() => useDocuments.getState().dialecte),
          choisi,
          theme,
          keymap.of([
            {
              key: 'Mod-Enter',
              run: (e) => {
                closeCompletion(e);
                const { from, to } = e.state.selection.main;
                void useExecutions.getState().lancer(from === to ? undefined : e.state.sliceDoc(from, to));
                return true;
              },
            },
            // L'historique est commun aux trois vues
            { key: 'Mod-z', run: () => (useDocuments.getState().revenir(), true), preventDefault: true },
            { key: 'Mod-Shift-z', run: () => (useDocuments.getState().retablir(), true), preventDefault: true },
            { key: 'Mod-y', run: () => (useDocuments.getState().retablir(), true), preventDefault: true },
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...searchKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((u) => {
            const parLUtilisateur = u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'));
            if (u.docChanged && parLUtilisateur) useDocuments.getState().taper(u.state.doc.toString());
            if (u.selectionSet && u.view.hasFocus) {
              const { lu: l, choisir } = useDocuments.getState();
              if (!l.erreur) choisir(cheminAuCurseur(l.instructions, u.state.selection.main.head), 'sql');
            }
          }),
        ],
      }),
    });
    vue.current = v;
    return () => {
      v.destroy();
      vue.current = null;
    };
  }, [reglages]);

  // Le texte a changé ailleurs : blocs, wireframe, retour en arrière ou autre onglet
  useEffect(() => {
    const v = vue.current;
    if (!v) return;
    const actuel = v.state.doc.toString();
    if (actuel === texte) return;
    v.dispatch({ changes: difference(actuel, texte) });
    if (!v.hasFocus || origine !== 'sql') v.scrollDOM.scrollLeft = 0;
  }, [texte, id, version, origine]);

  useEffect(() => {
    vue.current?.dispatch({
      effects: [
        reglages.langue.reconfigure(sql({ dialect: dialecte === 'postgres' ? PostgreSQL : SQLite })),
        reglages.invite.reconfigure(placeholder(t.sql.vide)),
        reglages.lecture.reconfigure(EditorState.readOnly.of(lecture)),
        changerDialecte.of(null),
      ],
    });
  }, [dialecte, t, reglages, lecture]);

  // Les numéros de ligne restent en face du texte quand sa taille change
  useEffect(() => surZoom(() => vue.current?.requestMeasure()), []);

  // Surligne la clause choisie dans les blocs ou le wireframe
  useEffect(() => {
    const v = vue.current;
    if (!v) return;
    const lien = noeud && !lu.erreur ? positionDuChemin(lu.instructions, noeud.chemin) : null;
    const valable = lien && lien.pos.fin <= v.state.doc.length;
    v.dispatch({
      effects: [
        montrerChoisi.of(valable ? lien : null),
        ...(valable && noeud?.par !== 'sql' ? [EditorView.scrollIntoView(lien.pos.debut, { y: 'nearest' })] : []),
      ],
    });
  }, [noeud, lu, version]);

  // Fautes : la nôtre pendant la frappe, sinon celle du moteur après exécution
  const explication = useMemo(
    () => (execution?.etat === 'erreur' && execution.sql === texte ? expliquer(execution.erreur, { sql: texte, dialecte, schema: { dialecte, tables } }) : null),
    [execution, texte, dialecte, tables],
  );
  useEffect(() => {
    const v = vue.current;
    if (!v) return;
    const fautes: Diagnostic[] = [];
    const ajouter = (pos: Position, message: string) => {
      const from = Math.min(pos.debut, v.state.doc.length);
      fautes.push({ from, to: Math.min(Math.max(pos.fin, from + 1), v.state.doc.length), severity: 'error', message });
    };
    if (explication?.pos) ajouter(explication.pos, explication.titre);
    else if (lu.erreur && lu.erreur.code !== 'fin') ajouter({ debut: lu.erreur.debut, fin: lu.erreur.fin }, expliquerLecture(lu.erreur));
    v.dispatch(setDiagnostics(v.state, fautes));
  }, [lu, explication, origine, version]);

  return (
    <div className="editeur-sql">
      <div className="editeur-sql-cadre">
        <div className="editeur-sql-texte" ref={cadre} />
        {!lecture && !iaOuverte && <button type="button" className="ia-bouton" aria-label={t.ia.ouvrir} title={t.ia.ouvrir} onClick={ouvrirLIa}>{t.panneaux.ia}</button>}
      </div>
      {lu.erreur && !explication && (
        <p className="editeur-sql-note" role="status">
          {lu.erreur.code === 'fin' ? t.sql.enAttente : `${t.sql.ligne(texte.slice(0, lu.erreur.debut).split('\n').length)} : ${expliquerLecture(lu.erreur)}`}
        </p>
      )}
    </div>
  );
}
