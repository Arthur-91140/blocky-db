import { demander, telecharger } from '../api.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import type { Langue, Theme } from '../etat/preferences.ts';
import { useCompte } from '../etat/compte.ts';
import { adresse, useSources } from '../etat/sources.ts';
import { PANNEAUX, useDisposition } from '../etat/disposition.ts';
import { Lune, Marque, Soleil } from './Icones.tsx';
import { Menu } from './Menu.tsx';

export function Entete() {
  const t = useTextes();
  const { langue, theme, sombre, changerLangue, changerTheme } = usePreferences();
  const { cle, nom, relire } = useSources();
  const { visibles, basculer, reinitialiser } = useDisposition();
  const { compte, pret, ouvrir, sortir } = useCompte();

  const themes: [Theme, string][] = [['auto', t.entete.themeAuto], ['clair', t.entete.themeClair], ['sombre', t.entete.themeSombre]];
  const langues: [Langue, string][] = [['fr', 'Français'], ['en', 'English']];

  return (
    <header className="entete">
      <a className="entete-marque" href="/" aria-label={t.entete.accueil}>
        <Marque />
        blocky-db
      </a>
      <Menu
        etiquette={t.entete.choisirBase}
        entrees={[
          { texte: t.entete.exemple, choisie: cle === 'exemple', faire: () => void useSources.getState().choisir('exemple') },
          { genre: 'filet' },
          { texte: t.entete.telecharger, faire: () => void telecharger(adresse(cle, 'fichier')) },
          {
            texte: t.entete.reinitialiser,
            faire: () => void demander('POST', adresse(cle, 'reinitialiser')).then(relire),
          },
        ]}
      >
        {nom || t.commun.chargement}
      </Menu>
      {cle === 'exemple' && <span className="doux entete-note">{t.entete.exemple}</span>}
      <span className="pousse" />
      <Menu
        cote="droite"
        entrees={[
          ...PANNEAUX.map((p) => ({ texte: t.panneaux[p], choisie: visibles.includes(p), faire: () => basculer(p) })),
          { genre: 'filet' as const },
          { texte: t.entete.dispositionOrigine, faire: reinitialiser },
        ]}
      >
        {t.entete.panneaux}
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
    </header>
  );
}
