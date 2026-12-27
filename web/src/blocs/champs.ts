/** Champs des blocs : titres, mots, menus et boutons. */

import * as Blockly from 'blockly/core';
import { HAUTEUR_CHAMP } from './rendu.ts';

const { Svg, dom } = { Svg: Blockly.utils.Svg, dom: Blockly.utils.dom };
const { Size } = Blockly.utils;

/** Mot-clé en tête d'une clause. Tous les titres ont la même largeur, pour aligner la suite. */
export class ChampTitre extends Blockly.FieldLabel {
  static readonly LARGEUR = 74;
  private readonly largeur: number;

  constructor(texte: string, largeur = ChampTitre.LARGEUR) {
    super(texte, 'bloc-titre');
    this.largeur = largeur;
  }

  protected override updateSize_(marge?: number): void {
    super.updateSize_(marge);
    this.size_ = new Size(Math.max(this.size_.width, this.largeur), Math.max(this.size_.height, HAUTEUR_CHAMP));
    this.positionTextElement_(0, 0);
  }
}

/** Mot-clé au milieu d'un bloc. */
export class ChampMot extends Blockly.FieldLabel {
  constructor(texte: string) {
    super(texte, 'bloc-mot');
  }
}

/** Bloc sélectionné : le seul à montrer ses actions secondaires. */
let actif: string | null = null;

/** Montre les actions secondaires du bloc sélectionné, et range celles du précédent. */
export function activer(espace: Blockly.WorkspaceSvg, id: string | null): void {
  if (id === actif) return;
  const concernes = [actif, id];
  actif = id;
  for (const x of concernes) {
    const bloc = x ? espace.getBlockById(x) : null;
    for (const champ of bloc?.getFields() ?? []) if (champ instanceof ChampBouton && champ.discret) champ.forceRerender();
  }
}

/** Action écrite en toutes lettres, comme « + colonne ». */
export class ChampBouton extends Blockly.Field {
  override EDITABLE = false;
  override SERIALIZABLE = false;
  /** N'apparaît, et ne prend de la place, que sur le bloc sélectionné. */
  readonly discret: boolean;
  private readonly agir: () => void;

  constructor(texte: string, agir: () => void, { discret = false, aide = '' }: { discret?: boolean; aide?: string } = {}) {
    super(texte);
    this.agir = agir;
    this.discret = discret;
    if (aide) this.setTooltip(aide);
  }

  private get montre(): boolean {
    const b = this.getSourceBlock();
    return !!b && !b.isInFlyout && !b.workspace.isReadOnly() && (!this.discret || b.id === actif);
  }

  override initView(): void {
    this.createTextElement_();
    if (this.fieldGroup_) dom.addClass(this.fieldGroup_, 'bloc-bouton');
  }

  protected override updateSize_(marge?: number): void {
    super.updateSize_(marge);
    if (!this.montre) this.size_ = new Size(0, HAUTEUR_CHAMP);
    this.fieldGroup_?.classList.toggle('bloc-bouton-range', !this.montre);
  }

  override isClickable(): boolean {
    return this.montre;
  }

  protected override showEditor_(): void {
    this.agir();
  }
}

// ------------------------------------------------------------------ menu avec saisie

export interface Choix {
  valeur: string;
  /** Texte montré dans la liste, si différent de la valeur. */
  texte?: string;
  detail?: string;
  groupe?: string;
}

export interface ReglagesChoix {
  choix: () => Choix[];
  /**
   * Accepte un texte tapé librement. Renvoie les propositions qui en découlent,
   * à montrer avant celles de la liste.
   */
  libre?: (texte: string) => Choix[];
  /** Reçoit la valeur choisie. Renvoie faux pour empêcher le champ de la prendre. */
  valider?: (valeur: string) => boolean;
  /** Montré quand il n'y a rien à proposer. */
  indication?: () => string;
  /** Montré quand le champ est vide. */
  vide?: string;
  mot?: boolean;
}

const FLECHE = { largeur: 8, ecart: 6 };

/**
 * Ouvre une liste flottante sous un champ. Blockly la range dans son propre
 * cadre, où le bord du panneau la couperait : on la passe au premier plan.
 */
function ouvrirListe(champ: Blockly.Field, contenu: HTMLElement, fermeture?: () => void): void {
  // Vider la liste recrée son conteneur : on ne le demande qu'après
  Blockly.DropDownDiv.clearContent();
  const interieur = Blockly.DropDownDiv.getContentDiv();
  interieur.append(contenu);
  Blockly.DropDownDiv.showPositionedByField(champ, fermeture);
  const cadre = interieur.parentElement!;
  cadre.popover = 'manual';
  cadre.showPopover();
  const r = champ.getSvgRoot()!.getBoundingClientRect();
  const { offsetWidth: largeur, offsetHeight: hauteur } = cadre;
  const dessous = r.bottom + 4 + hauteur <= innerHeight - 8;
  cadre.style.left = `${Math.max(8, Math.min(r.left, innerWidth - largeur - 8))}px`;
  cadre.style.top = `${dessous ? r.bottom + 4 : Math.max(8, r.top - hauteur - 4)}px`;
}

/** Champ blanc qui ouvre une liste filtrable, et qui accepte au besoin un texte tapé. */
export class ChampChoix extends Blockly.Field {
  override SERIALIZABLE = true;
  private readonly reglages: ReglagesChoix;
  private fleche: SVGPathElement | null = null;

  constructor(valeur: string, reglages: ReglagesChoix) {
    super(Blockly.Field.SKIP_SETUP);
    this.reglages = reglages;
    this.setValue(valeur);
  }

  protected override doClassValidation_(valeur?: unknown): string | null {
    return typeof valeur === 'string' ? valeur : null;
  }

  protected override getText_(): string {
    return this.getValue() || this.reglages.vide || '…';
  }

  protected override getDisplayText_(): string {
    const t = this.getText_();
    return t.length > 42 ? `${t.slice(0, 41)}…` : t;
  }

  override initView(): void {
    this.createBorderRect_();
    this.createTextElement_();
    dom.addClass(this.fieldGroup_!, 'bloc-champ');
    if (this.reglages.mot) dom.addClass(this.fieldGroup_!, 'bloc-champ-mot');
    this.fleche = dom.createSvgElement(Svg.PATH, { class: 'bloc-fleche', d: 'M0 0l3.5 3.5L7 0' }, this.fieldGroup_);
  }

  protected override render_(): void {
    super.render_();
    this.fieldGroup_?.classList.toggle('bloc-champ-vide', !this.getValue());
  }

  protected override updateSize_(): void {
    const marge = 8;
    const texte = dom.getTextSize(this.textElement_!).width;
    this.size_ = new Size(marge * 2 + texte + FLECHE.ecart + FLECHE.largeur, HAUTEUR_CHAMP);
    this.positionTextElement_(marge, texte);
    this.positionBorderRect_();
    this.fleche?.setAttribute('transform', `translate(${marge + texte + FLECHE.ecart}, ${HAUTEUR_CHAMP / 2 - 1.5})`);
  }

  private prendre(valeur: string): void {
    Blockly.DropDownDiv.hideIfOwner(this, true);
    if (this.reglages.valider && !this.reglages.valider(valeur)) return;
    this.setValue(valeur);
  }

  protected override showEditor_(): void {
    if (this.getSourceBlock()?.isInFlyout) return;
    const editeur = this.editeur();
    ouvrirListe(this, editeur);
    const saisie = editeur.querySelector('input');
    if (saisie) saisie.select();
    else editeur.focus();
    editeur.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }

  private editeur(): HTMLElement {
    const { choix, libre, indication } = this.reglages;
    const tous = choix();
    const cadre = document.createElement('div');
    cadre.className = 'choix';
    const saisie = document.createElement('input');
    saisie.className = 'champ choix-saisie';
    saisie.value = this.getValue() ?? '';
    saisie.spellcheck = false;
    saisie.autocomplete = 'off';
    saisie.setAttribute('role', 'combobox');
    saisie.setAttribute('aria-expanded', 'true');
    const liste = document.createElement('div');
    liste.className = 'choix-liste';
    liste.setAttribute('role', 'listbox');
    // Une liste courte et fermée n'a pas besoin de recherche
    if (libre || tous.length > 9) cadre.append(saisie);
    else cadre.tabIndex = -1;
    cadre.append(liste);

    let montres: Choix[] = [];
    let actif = 0;
    const pointer = (k: number) => {
      const options = liste.querySelectorAll<HTMLElement>('[role=option]');
      options[actif]?.setAttribute('aria-selected', 'false');
      actif = Math.max(0, Math.min(k, options.length - 1));
      options[actif]?.setAttribute('aria-selected', 'true');
      options[actif]?.scrollIntoView({ block: 'nearest' });
    };
    const dessiner = (filtre: string | null) => {
      const cherche = (filtre ?? '').trim().toLowerCase();
      const trouves = cherche ? tous.filter((c) => `${c.valeur} ${c.texte ?? ''}`.toLowerCase().includes(cherche)) : tous;
      // Ce qui commence par le texte tapé passe avant ce qui le contient
      const rang = (c: Choix) => (c.valeur.toLowerCase().split('.').at(-1)!.startsWith(cherche) ? 0 : 1);
      if (cherche) trouves.sort((a, b) => rang(a) - rang(b));
      const saisis = filtre !== null && libre ? libre(filtre.trim()).filter((c) => !trouves.some((x) => x.valeur === c.valeur)) : [];
      const exact = trouves.some((c) => c.valeur.toLowerCase() === cherche);
      montres = exact || trouves.length > 0 ? [...trouves, ...saisis] : saisis;
      liste.replaceChildren();
      let groupe: string | undefined;
      montres.forEach((c, k) => {
        if (c.groupe !== groupe) {
          groupe = c.groupe;
          const titre = document.createElement('div');
          titre.className = 'choix-groupe';
          titre.textContent = groupe ?? '';
          if (groupe) liste.append(titre);
        }
        const option = document.createElement('div');
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const texte = document.createElement('span');
        texte.textContent = c.texte ?? c.valeur;
        option.append(texte);
        if (c.detail) {
          const detail = document.createElement('small');
          detail.textContent = c.detail;
          option.append(detail);
        }
        option.addEventListener('pointerenter', () => pointer(k));
        option.addEventListener('click', () => this.prendre(c.valeur));
        liste.append(option);
      });
      if (montres.length === 0 && indication) {
        const vide = document.createElement('p');
        vide.className = 'choix-vide';
        vide.textContent = indication();
        liste.append(vide);
      }
      actif = 0;
      pointer(filtre === null ? Math.max(0, montres.findIndex((c) => c.valeur === this.getValue())) : 0);
    };

    saisie.addEventListener('input', () => dessiner(saisie.value));
    cadre.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowDown') pointer(actif + 1);
      else if (e.key === 'ArrowUp') pointer(actif - 1);
      else if (e.key === 'Enter' || (e.key === 'Tab' && montres[actif])) {
        const c = montres[actif];
        if (c) this.prendre(c.valeur);
      } else if (e.key === 'Escape') Blockly.DropDownDiv.hideIfOwner(this, true);
      else return;
      e.preventDefault();
    });
    dessiner(null);
    return cadre;
  }
}

/** Alias ou nom de CTE : une saisie simple. */
export class ChampNom extends Blockly.FieldTextInput {
  constructor(valeur: string) {
    super(valeur, (v: string) => v.trim());
    this.setSpellcheck(false);
  }

  override initView(): void {
    super.initView();
    dom.addClass(this.fieldGroup_!, 'bloc-champ');
  }
}

/** Morceau de SQL gardé tel quel, sur une ou plusieurs lignes. */
export class ChampSql extends Blockly.Field {
  static readonly LIGNES_MAX = 14;
  private static readonly INTERLIGNE = 19;
  override SERIALIZABLE = true;
  private lignes: SVGTextElement[] = [];

  constructor(valeur: string) {
    super(Blockly.Field.SKIP_SETUP);
    this.setValue(valeur);
  }

  protected override doClassValidation_(valeur?: unknown): string | null {
    return typeof valeur === 'string' ? valeur : null;
  }

  override initView(): void {
    this.createBorderRect_();
    dom.addClass(this.fieldGroup_!, 'bloc-champ');
    dom.addClass(this.fieldGroup_!, 'bloc-champ-sql');
  }

  protected override render_(): void {
    for (const l of this.lignes) l.remove();
    const texte = String(this.getValue() || '…').split('\n');
    const montre = texte.length > ChampSql.LIGNES_MAX ? [...texte.slice(0, ChampSql.LIGNES_MAX - 1), '…'] : texte;
    let large = 24;
    this.lignes = montre.map((l: string, k: number) => {
      const t = dom.createSvgElement(Svg.TEXT, { class: 'blocklyText', x: 8, y: 16 + k * ChampSql.INTERLIGNE }, this.fieldGroup_);
      t.textContent = (l.length > 90 ? `${l.slice(0, 89)}…` : l) || '\u00a0';
      large = Math.max(large, t.getComputedTextLength());
      return t;
    });
    this.size_ = new Size(large + 16, HAUTEUR_CHAMP + (montre.length - 1) * ChampSql.INTERLIGNE);
    this.positionBorderRect_();
  }

  protected override updateSize_(): void {
    // La taille se calcule en dessinant les lignes
  }

  protected override showEditor_(): void {
    if (this.getSourceBlock()?.isInFlyout) return;
    const zone = document.createElement('textarea');
    zone.className = 'champ choix-sql';
    zone.value = this.getValue() ?? '';
    zone.spellcheck = false;
    zone.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) Blockly.DropDownDiv.hideIfOwner(this);
    });
    ouvrirListe(this, zone, () => this.setValue(zone.value.trim()));
    zone.focus();
  }
}
