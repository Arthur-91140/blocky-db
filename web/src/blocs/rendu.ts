/**
 * Dessin des blocs : le rendu par défaut de Blockly, avec ses languettes et son
 * encoche, habillé comme sur le site de Blockly. On n'en change que les mesures,
 * un peu plus serrées. Les couleurs sont dans blocs.css.
 */

import * as Blockly from 'blockly/core';
import { ChampTitre, HAUTEUR_CHAMP } from './champs.ts';

const { ConstantProvider, Types } = Blockly.blockRendering;
const { RenderInfo, Renderer } = Blockly.thrasos;

/** Entre un champ et le bord de son bloc, et entre deux lignes d'une clause. */
const MARGE = 4;

class Mesures extends ConstantProvider {
  constructor() {
    super();
    this.MEDIUM_PADDING = MARGE;
    this.LARGE_PADDING = 9;
    this.TOP_ROW_MIN_HEIGHT = MARGE;
    this.BOTTOM_ROW_MIN_HEIGHT = MARGE;
    this.TALL_INPUT_FIELD_OFFSET_Y = MARGE;
    this.DUMMY_INPUT_MIN_HEIGHT = HAUTEUR_CHAMP;
    this.DUMMY_INPUT_SHADOW_MIN_HEIGHT = HAUTEUR_CHAMP;
    this.EMPTY_INLINE_INPUT_HEIGHT = HAUTEUR_CHAMP + 2 * MARGE;
    this.EMPTY_STATEMENT_INPUT_HEIGHT = HAUTEUR_CHAMP + 2 * MARGE;
    this.FIELD_BORDER_RECT_HEIGHT = HAUTEUR_CHAMP;
    this.FIELD_BORDER_RECT_X_PADDING = 6;
    this.FIELD_TEXT_FONTSIZE = 10.5;
    this.FIELD_TEXT_FONTFAMILY = "'Atkinson Hyperlegible Next Variable', Verdana, sans-serif";
  }

  // Tout le style vient de blocs.css
  protected override getCSS_(): string[] {
    return [];
  }
}

class Calcul extends RenderInfo {
  /** Une action rangée sort de la mise en page : elle ne laisse pas de trou. */
  protected override createRows_(): void {
    super.createRows_();
    for (const r of this.inputRows) r.elements = r.elements.filter((e) => !Types.isField(e) || e.width > 0);
  }

  override getInRowSpacing_(avant: Blockly.blockRendering.Measurable | null, apres: Blockly.blockRendering.Measurable | null): number {
    // Après un titre, un champ commence au même endroit que le corps d'un bloc emboîté
    if (avant && Types.isField(avant) && avant.field instanceof ChampTitre && apres && Types.isField(apres)) {
      return this.constants_.MEDIUM_LARGE_PADDING + this.constants_.TAB_WIDTH;
    }
    return super.getInRowSpacing_(avant, apres);
  }

  /** Le cadre d'une sous-requête va jusqu'au bout de ce qu'elle contient. */
  protected override computeBounds_(): void {
    super.computeBounds_();
    if (this.outputConnection && this.block_.statementInputCount > 0) this.width = this.widthWithChildren + MARGE;
  }

  /** Les lignes d'une même clause se suivent de près. */
  override getSpacerRowHeight_(avant: Blockly.blockRendering.Row, apres: Blockly.blockRendering.Row): number {
    const hauteur = super.getSpacerRowHeight_(avant, apres);
    return avant.hasStatement || apres.hasStatement ? hauteur : Math.min(hauteur, MARGE);
  }
}

class Rendu extends Renderer {
  protected override makeConstants_(): Mesures {
    return new Mesures();
  }

  protected override makeRenderInfo_(bloc: Blockly.BlockSvg): Calcul {
    return new Calcul(this, bloc);
  }
}

export const NOM_RENDU = 'blocky-db';
Blockly.Scrollbar.scrollbarThickness = 9;
// Le rechargement à chaud repasse par ici : Blockly refuse un nom déjà pris
if (!Blockly.registry.hasItem(Blockly.registry.Type.RENDERER, NOM_RENDU)) Blockly.blockRendering.register(NOM_RENDU, Rendu);

// ------------------------------------------------------------------ couleurs

/**
 * Blockly donne à chaque bloc une classe du nom de son style : blocs.css y lit
 * la teinte. « suiveur » n'en a pas et prend celle du bloc qui le contient.
 */
export const STYLES = ['select', 'source', 'filtre', 'groupe', 'tri', 'calcul', 'ecrit', 'libre', 'suiveur'] as const;
export type StyleBloc = (typeof STYLES)[number];

/** Blockly exige une couleur par style. Elle ne se voit pas : la feuille de style passe devant. */
export const THEME = Blockly.Theme.defineTheme('blocky-db', {
  name: 'blocky-db',
  blockStyles: Object.fromEntries(STYLES.map((s) => [s, { colourPrimary: '#000000' }])),
});
