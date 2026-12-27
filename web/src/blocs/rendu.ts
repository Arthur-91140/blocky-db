/**
 * Dessin des blocs selon la maquette : à plat, angles de 4 px, cran trapézoïdal,
 * champs blancs. On part du rendu Zelos de Blockly, dont les blocs imbriqués
 * n'ont pas d'encoche, et on resserre ses mesures.
 */

import * as Blockly from 'blockly/core';

const { zelos } = Blockly;
const { Types } = Blockly.blockRendering;

export const HAUTEUR_CHAMP = 23;
const MARGE_BLOC = 3;
const HAUTEUR_LIGNE = HAUTEUR_CHAMP + 2 * MARGE_BLOC;
const CRAN = { largeur: 22, hauteur: 6, pente: 4 };

class Mesures extends zelos.ConstantProvider {
  constructor() {
    super();
    this.CORNER_RADIUS = 4;
    this.SMALL_PADDING = 4;
    this.MEDIUM_PADDING = 7;
    this.MEDIUM_LARGE_PADDING = 10;
    this.LARGE_PADDING = 13;
    this.NOTCH_WIDTH = CRAN.largeur;
    this.NOTCH_HEIGHT = CRAN.hauteur;
    this.NOTCH_OFFSET_LEFT = 18;
    this.STATEMENT_INPUT_NOTCH_OFFSET = this.NOTCH_OFFSET_LEFT;
    this.MIN_BLOCK_WIDTH = 24;
    this.MIN_BLOCK_HEIGHT = HAUTEUR_CHAMP;
    this.EMPTY_BLOCK_SPACER_HEIGHT = HAUTEUR_CHAMP;
    this.TOP_ROW_MIN_HEIGHT = MARGE_BLOC;
    this.TOP_ROW_PRECEDES_STATEMENT_MIN_HEIGHT = 8;
    this.BOTTOM_ROW_MIN_HEIGHT = MARGE_BLOC;
    this.BOTTOM_ROW_AFTER_STATEMENT_MIN_HEIGHT = 9;
    this.STATEMENT_BOTTOM_SPACER = -this.NOTCH_HEIGHT;
    this.STATEMENT_INPUT_SPACER_MIN_WIDTH = 120;
    this.STATEMENT_INPUT_PADDING_LEFT = 16;
    this.EMPTY_STATEMENT_INPUT_HEIGHT = 34;
    this.EMPTY_INLINE_INPUT_PADDING = 34;
    this.EMPTY_INLINE_INPUT_HEIGHT = HAUTEUR_CHAMP;
    this.DUMMY_INPUT_MIN_HEIGHT = HAUTEUR_CHAMP;
    this.DUMMY_INPUT_SHADOW_MIN_HEIGHT = HAUTEUR_CHAMP;
    this.FULL_BLOCK_FIELDS = false;
    this.FIELD_TEXT_FONTSIZE = 10.5;
    this.FIELD_TEXT_FONTWEIGHT = '600';
    this.FIELD_TEXT_FONTFAMILY = "'Atkinson Hyperlegible Next Variable', Verdana, sans-serif";
    this.FIELD_BORDER_RECT_RADIUS = 3;
    this.FIELD_BORDER_RECT_X_PADDING = 8;
    this.FIELD_BORDER_RECT_HEIGHT = HAUTEUR_CHAMP;
    this.FIELD_DROPDOWN_BORDER_RECT_HEIGHT = HAUTEUR_CHAMP;
    this.FIELD_DROPDOWN_NO_BORDER_RECT_SHADOW = false;
    this.FIELD_DROPDOWN_COLOURED_DIV = false;
    this.FIELD_TEXTINPUT_BOX_SHADOW = false;
    // Un carré dans un carré : 3 px de marge, comme les puces de la maquette
    this.SHAPE_IN_SHAPE_PADDING = { 1: { 0: 4, 1: 4, 2: 4, 3: 4 }, 2: { 0: 4, 1: 4, 2: 4, 3: 4 }, 3: { 0: 3, 1: 3, 2: 3, 3: 3 } };
  }

  override setFontConstants_(theme: Blockly.Theme): void {
    super.setFontConstants_(theme);
    this.FIELD_BORDER_RECT_HEIGHT = HAUTEUR_CHAMP;
    this.FIELD_DROPDOWN_BORDER_RECT_HEIGHT = HAUTEUR_CHAMP;
  }

  override makeNotch() {
    const { largeur, hauteur, pente } = CRAN;
    const trace = (sens: 1 | -1) =>
      `l ${sens * pente},${hauteur} h ${sens * (largeur - 2 * pente)} l ${sens * pente},${-hauteur} `;
    return { type: this.SHAPES.NOTCH, width: largeur, height: hauteur, pathLeft: trace(1), pathRight: trace(-1) };
  }

  /** Tous les blocs imbriqués sont rectangulaires, quel que soit leur type. */
  override shapeFor(connexion: Blockly.RenderedConnection) {
    const statement = connexion.type === Blockly.ConnectionType.PREVIOUS_STATEMENT || connexion.type === Blockly.ConnectionType.NEXT_STATEMENT;
    return statement ? this.NOTCH : this.SQUARED!;
  }

  // Les blocs sont à plat : ni ombre ni contour plus sombre
  override generateSecondaryColour_(couleur: string): string {
    return couleur;
  }

  override generateTertiaryColour_(couleur: string): string {
    return couleur;
  }

  // Tout le style vient de blocs.css
  override getCSS_(): string[] {
    return [];
  }
}

/** Un bloc réduit à son champ blanc : colonne, valeur ou table. */
const estPuce = (b: Blockly.BlockSvg) => b.type === 'sql_simple' || b.type === 'sql_table';

class Calcul extends zelos.RenderInfo {
  /** Le cran mord dans le bloc : il n'ajoute pas de hauteur. */
  protected override createRows_(): void {
    super.createRows_();
    const { topRow, bottomRow } = this;
    const mesurer = topRow.measure.bind(topRow);
    topRow.measure = () => {
      mesurer();
      if (topRow.hasPreviousConnection) topRow.height = topRow.minHeight;
    };
    if (estPuce(this.block_)) topRow.minHeight = bottomRow.minHeight = 0;
    // Toutes les lignes d'une clause ont la même hauteur, avec ou sans bloc imbriqué
    if (!this.outputConnection) for (const r of this.inputRows) if (!r.hasStatement) r.minHeight = Math.max(r.minHeight, HAUTEUR_LIGNE);
  }

  override getSpacerRowHeight_(avant: Blockly.blockRendering.Row, apres: Blockly.blockRendering.Row): number {
    const instruction = (r: Blockly.blockRendering.Row) => Types.isInputRow(r) && r.hasStatement;
    if (instruction(avant) || instruction(apres)) return super.getSpacerRowHeight_(avant, apres);
    if (Types.isTopRow(avant) || Types.isBottomRow(apres)) return 0;
    return 4;
  }

  /** Marge entre le bord d'un bloc imbriqué et son premier ou dernier élément. */
  protected override getNegativeSpacing_(element: Blockly.blockRendering.Measurable): number {
    if (!element || !this.outputConnection) return 0;
    const bord = this.outputConnection.width;
    if (estPuce(this.block_)) return bord;
    if (Types.isField(element)) {
      const mot = element.field instanceof Blockly.FieldLabel;
      return bord - (mot ? 8 : MARGE_BLOC);
    }
    return bord - MARGE_BLOC;
  }

  /** Chaque ligne garde ses propres marges, alors que Zelos ne traite que les blocs d'une ligne. */
  protected override finalizeHorizontalAlignment_(): void {
    if (this.inputRows.length <= 1) super.finalizeHorizontalAlignment_();
  }

  override getInRowSpacing_(avant: Blockly.blockRendering.Measurable | null, apres: Blockly.blockRendering.Measurable | null): number {
    // Une action rangée ne laisse pas de trou
    if (apres && Types.isField(apres) && apres.width === 0) return 0;
    if (avant && Types.isField(avant) && avant.width === 0 && (apres || !this.outputConnection)) return this.constants_.MEDIUM_PADDING;
    if (this.outputConnection && this.inputRows.length > 1 && !this.hasStatementInput && (!avant || !apres)) return 5;
    if (!avant && apres && !this.outputConnection && !Types.isStatementInput(apres)) return 13;
    return super.getInRowSpacing_(avant, apres);
  }
}

class Rendu extends zelos.Renderer {
  protected override makeConstants_(): Mesures {
    return new Mesures();
  }

  protected override makeRenderInfo_(bloc: Blockly.BlockSvg): Calcul {
    return new Calcul(this, bloc);
  }
}

export const NOM_RENDU = 'etabli';
Blockly.Scrollbar.scrollbarThickness = 9;
// Le rechargement à chaud repasse par ici : Blockly refuse un nom déjà pris
if (!Blockly.registry.hasItem(Blockly.registry.Type.RENDERER, NOM_RENDU)) Blockly.blockRendering.register(NOM_RENDU, Rendu);

// ------------------------------------------------------------------ couleurs

export const STYLES = ['select', 'source', 'filtre', 'groupe', 'tri', 'calcul', 'ecrit', 'libre', 'puce'] as const;
export type StyleBloc = (typeof STYLES)[number];

/** Lit les couleurs dans la feuille de style : une seule source pour tout le site. */
export function themeCourant(): Blockly.Theme {
  const css = getComputedStyle(document.documentElement);
  const couleur = (s: StyleBloc) => css.getPropertyValue(s === 'puce' ? '--champ' : `--bloc-${s}`).trim();
  const styles = Object.fromEntries(STYLES.map((s) => [s, { colourPrimary: couleur(s) }]));
  return Blockly.Theme.defineTheme(`etabli-${document.documentElement.dataset.theme}`, {
    name: `etabli-${document.documentElement.dataset.theme}`,
    blockStyles: styles,
    categoryStyles: Object.fromEntries(STYLES.map((s) => [s, { colour: couleur(s) }])),
    componentStyles: { selectedGlowColour: 'transparent', insertionMarkerColour: css.getPropertyValue('--texte').trim(), insertionMarkerOpacity: 0.25 },
  });
}
