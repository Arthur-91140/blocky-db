import { ZOOMS, nombre, usePreferences, useTextes } from '../etat/preferences.ts';
import type { Langue, Theme } from '../etat/preferences.ts';
import { useCompte } from '../etat/compte.ts';
import { PANNEAUX, useDisposition } from '../etat/disposition.ts';
import { useOnglet } from '../etat/documents.ts';
import { ouvrirLIa } from '../etat/ia.ts';
import { usePartage } from '../etat/partage.ts';
import { aller } from '../etat/route.ts';
import { Lune, Marque, Soleil } from './Icones.tsx';
import { Menu } from './Menu.tsx';
import { MenuBases } from './MenuBases.tsx';

/** Zoom, langue, thème et compte : les mêmes sur toutes les pages. */
export function MenusGeneraux() {
  const t = useTextes();
  const { langue, theme, sombre, zoom, changerLangue, changerTheme, changerZoom } = usePreferences();
  const { compte, pret, ouvrir, sortir } = useCompte();
  const themes: [Theme, string][] = [['auto', t.entete.themeAuto], ['clair', t.entete.themeClair], ['sombre', t.entete.themeSombre]];
  const langues: [Langue, string][] = [['fr', 'Français'], ['en', 'English']];
  const pourcent = (z: number) => nombre(z, { style: 'percent' });
  return (
    <>
      <Menu
        cote="droite"
        etiquette={t.entete.zoom(pourcent(zoom))}
        classe="bouton nombre entete-zoom"
        entrees={ZOOMS.map((z) => ({ texte: pourcent(z), choisie: z === zoom, faire: () => changerZoom(z) }))}
      >
        {pourcent(zoom)}
      </Menu>
      <Menu
        cote="droite"
        etiquette={t.entete.langue}
        entrees={langues.map(([l, texte]) => ({ texte, choisie: l === langue, faire: () => changerLangue(l) }))}
      >
        {langue.toUpperCase()}
      </Menu>
      <Menu
        cote="droite"
        etiquette={t.entete.theme}
        fleche={false}
        classe="bouton icone"
        entrees={themes.map(([v, texte]) => ({ texte, choisie: v === theme, faire: () => changerTheme(v) }))}
      >
        {sombre ? <Soleil /> : <Lune />}
      </Menu>
      {pret && !compte && <button type="button" className="bouton" onClick={() => ouvrir({ genre: 'connexion' })}>{t.compte.connexion}</button>}
      {compte && (
        <Menu
          cote="droite"
          entrees={[
            { texte: t.compte.parametres, faire: () => ouvrir({ genre: 'parametres' }) },
            { texte: t.compte.deconnexion, faire: () => void sortir() },
          ]}
        >
          <span className="entete-compte">{compte.email}</span>
        </Menu>
      )}
    </>
  );
}

export function Entete() {
  const t = useTextes();
  const { visibles, basculer, reinitialiser } = useDisposition();
  const ouvrir = useCompte((c) => c.ouvrir);
  const { ouvert, copier } = usePartage();
  const vide = !useOnglet().sql.trim();

  return (
    <header className="entete">
      <a className="entete-marque" href="/" aria-label={t.entete.accueil}>
        <Marque />
        blocky-db
      </a>
      {ouvert ? (
        <>
          <span className="doux entete-note">{t.partage.lectureSeule}</span>
          <button type="button" className="bouton cadre entete-copie" onClick={() => void copier()}>{t.partage.enCopie}</button>
        </>
      ) : (
        <MenuBases />
      )}
      <span className="pousse" />
      {!ouvert && <a className="bouton entete-lien" href="/d" onClick={(e) => { e.preventDefault(); aller({ page: 'dashboards', id: null }); }}>{t.dashboards.titre}</a>}
      <Menu
        cote="droite"
        entrees={[
          ...PANNEAUX.map((p) => ({
            texte: t.panneaux[p], choisie: visibles.includes(p),
            faire: p === 'ia' && !visibles.includes(p) ? ouvrirLIa : () => basculer(p),
          })),
          { genre: 'filet' as const },
          { texte: t.entete.dispositionOrigine, faire: reinitialiser },
        ]}
      >
        {t.entete.panneaux}
      </Menu>
      {!ouvert && <button type="button" className="bouton" disabled={vide} onClick={() => ouvrir({ genre: 'partage' })}>{t.partage.partager}</button>}
      <MenusGeneraux />
    </header>
  );
}
