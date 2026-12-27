/** Choix de la base de travail, et ce qu'on peut faire de celle qui est ouverte. */

import { useState } from 'react';
import type { BaseImportee } from '@blocky-db/serveur/api';
import { demander, telecharger } from '../api.ts';
import { Champ, Faute, useEnvoi } from '../comptes/Fenetres.tsx';
import { useBases } from '../etat/bases.ts';
import { avecCompte, useCompte } from '../etat/compte.ts';
import { useTextes } from '../etat/preferences.ts';
import { adresse, estExemple, useSources } from '../etat/sources.ts';
import { EtatPostgres } from '../postgres/Fenetres.tsx';
import { Dialogue, PREMIER } from './Dialogue.tsx';
import { Menu } from './Menu.tsx';
import type { Entree } from './Menu.tsx';

export function MenuBases() {
  const t = useTextes();
  const { cle, nom, relire, choisir } = useSources();
  const { ouvrir, annoncer } = useCompte();
  const { bases, connexions } = useBases();
  const ouverte = bases.find((b) => cle === `base:${b.id}`);
  const connexion = connexions.find((c) => cle === `pg:${c.id}`);

  const entrees: Entree[] = [
    { texte: t.entete.exemple, choisie: estExemple(cle), faire: () => void choisir('exemple') },
    ...(bases.length ? [{ genre: 'titre' as const, texte: t.bases.importees }] : []),
    ...bases.map((b) => ({ texte: b.nom, choisie: b === ouverte, faire: () => void choisir(`base:${b.id}`) })),
    ...(connexions.length ? [{ genre: 'titre' as const, texte: 'PostgreSQL' }] : []),
    ...connexions.map((c) => ({ texte: c.nom, aide: c.hote, choisie: c === connexion, faire: () => void choisir(`pg:${c.id}`) })),
    { genre: 'filet' },
    { texte: t.bases.importer, faire: () => avecCompte(t.compte.importer, () => ouvrir({ genre: 'import' })) },
    { texte: t.postgres.menu, faire: () => avecCompte(t.compte.postgres, () => ouvrir({ genre: 'postgres' })) },
    { genre: 'filet' },
  ];
  if (!connexion) entrees.push({ texte: t.entete.telecharger, faire: () => void telecharger(adresse(cle, 'fichier')) });
  if (estExemple(cle)) {
    entrees.push({
      texte: t.entete.reinitialiser,
      faire: () => void demander('POST', adresse(cle, 'reinitialiser')).then(relire).then(() => annoncer(t.bases.aNeuf)),
    });
  }
  if (ouverte) {
    entrees.push(
      { texte: t.bases.renommer, faire: () => ouvrir({ genre: 'renommer_base', base: ouverte }) },
      { texte: t.bases.supprimer, faire: () => ouvrir({ genre: 'supprimer_base', base: ouverte }) },
    );
  }
  if (connexion) {
    entrees.push(
      { texte: `${t.postgres.modifier}…`, faire: () => ouvrir({ genre: 'postgres', id: connexion.id }) },
      { texte: t.postgres.supprimer, faire: () => ouvrir({ genre: 'supprimer_pg', id: connexion.id }) },
    );
  }
  return (
    <>
      <Menu etiquette={t.entete.choisirBase} entrees={entrees}>
        <span className="entete-base">{nom || connexion?.nom || t.commun.chargement}</span>
      </Menu>
      <EtatPostgres />
      {estExemple(cle) && <span className="doux entete-note">{t.entete.exemple}</span>}
    </>
  );
}

function Renommer({ base }: { base: BaseImportee }) {
  const t = useTextes();
  const ouvrir = useCompte((c) => c.ouvrir);
  const [nom, setNom] = useState(base.nom);
  const { enCours, faute, envoyer } = useEnvoi();
  const valider = envoyer(async () => {
    await useBases.getState().renommer(base.id, nom.trim());
    ouvrir(null);
  });
  return (
    <form className="formulaire" onSubmit={(e) => void valider(e)}>
      <Champ nom={t.bases.nom} valeur={nom} changer={setNom} premier />
      <Faute>{faute}</Faute>
      <footer>
        <button type="submit" className="bouton fort" disabled={enCours || !nom.trim()}>{t.commun.renommer}</button>
      </footer>
    </form>
  );
}

function Supprimer({ base }: { base: BaseImportee }) {
  const t = useTextes();
  const ouvrir = useCompte((c) => c.ouvrir);
  const { enCours, faute, envoyer } = useEnvoi();
  const supprimer = envoyer(async () => {
    await useBases.getState().supprimer(base.id);
    ouvrir(null);
  });
  return (
    <>
      <p>{t.bases.supprimerAide}</p>
      <Faute>{faute}</Faute>
      <footer>
        <button type="button" className="bouton" {...PREMIER} onClick={() => ouvrir(null)}>{t.commun.annuler}</button>
        <button type="button" className="bouton danger-bouton" disabled={enCours} onClick={() => void supprimer()}>{t.commun.supprimer}</button>
      </footer>
    </>
  );
}

export function FenetresBases() {
  const t = useTextes();
  const { fenetre, ouvrir } = useCompte();
  if (fenetre?.genre === 'renommer_base') return <Dialogue titre={t.commun.renommer} fermer={() => ouvrir(null)}><Renommer base={fenetre.base} /></Dialogue>;
  if (fenetre?.genre === 'supprimer_base') {
    return <Dialogue titre={t.bases.supprimerTitre(fenetre.base.nom)} fermer={() => ouvrir(null)}><Supprimer base={fenetre.base} /></Dialogue>;
  }
  return null;
}
