/** Clés des fournisseurs, et choix d'un modèle par son nom. */

import type { NomFournisseur } from '@blocky-db/serveur/api';
import { useState } from 'react';
import { Champ, Faute, useEnvoi } from '../comptes/Fenetres.tsx';
import { Dialogue } from '../composants/Dialogue.tsx';
import { useCompte } from '../etat/compte.ts';
import { useIa } from '../etat/ia.ts';
import { useTextes } from '../etat/preferences.ts';
import { FOURNISSEURS, useNoms } from './noms.ts';

function ChoixFournisseur({ parmi, choisi, choisir }: { parmi: readonly NomFournisseur[]; choisi: NomFournisseur; choisir: (f: NomFournisseur) => void }) {
  const t = useTextes().ia;
  const noms = useNoms();
  return (
    <label className="formulaire-champ">
      <span>{t.fournisseur}</span>
      <select className="champ" value={choisi} onChange={(e) => choisir(e.target.value as NomFournisseur)}>
        {parmi.map((f) => <option key={f} value={f}>{f === 'autre' ? t.autreAdresse : noms(f)}</option>)}
      </select>
    </label>
  );
}

function Cles() {
  const t = useTextes().ia;
  const { ouvrir } = useCompte();
  const { cles, ajouterUneCle, retirerUneCle } = useIa();
  const posees = cles ?? [];
  const noms = useNoms();
  const [fournisseur, setFournisseur] = useState<NomFournisseur>(() => FOURNISSEURS.find((f) => !posees.some((c) => c.fournisseur === f)) ?? 'anthropic');
  const [adresse, setAdresse] = useState('');
  const [cle, setCle] = useState('');
  const [enregistrer, setEnregistrer] = useState(false);
  const { enCours, faute, setFaute, envoyer } = useEnvoi();
  const deja = posees.some((c) => c.fournisseur === fournisseur);

  const ajouter = envoyer(async () => {
    await ajouterUneCle(fournisseur, cle.trim(), adresse.trim(), enregistrer);
    ouvrir(null);
  });
  return (
    <>
      {posees.length > 0 && (
        <ul className="ia-cles">
          {posees.map((c) => (
            <li key={c.fournisseur}>
              <strong>{noms(c.fournisseur)}</strong>
              <span className="doux">{c.enregistree ? t.enregistree : t.passagere}</span>
              <button type="button" className="lien" aria-label={t.retirerNom(noms(c.fournisseur))} onClick={() => void envoyer(() => retirerUneCle(c.fournisseur))()}>{t.retirer}</button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="formulaire"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^[\x21-\x7e]+$/.test(cle.trim())) void ajouter();
          else setFaute(t.cleIllisible);
        }}
      >
        <ChoixFournisseur parmi={FOURNISSEURS} choisi={fournisseur} choisir={setFournisseur} />
        {fournisseur === 'autre' && <Champ nom={t.adresse} type="url" valeur={adresse} changer={setAdresse} aide={t.adresseAide} remplir="off" />}
        <Champ nom={t.cle} type="password" valeur={cle} changer={setCle} remplir="off" premier />
        <label className="case">
          <input type="checkbox" checked={enregistrer} onChange={(e) => setEnregistrer(e.target.checked)} />
          <span>
            {t.enregistrer}
            <small className="doux">{t.enregistrerAide}</small>
          </span>
        </label>
        <Faute>{faute}</Faute>
        <footer>
          <button type="submit" className="bouton fort" disabled={enCours}>{enCours ? t.essai : deja ? t.remplacer : t.ajouter}</button>
        </footer>
      </form>
    </>
  );
}

function AutreModele() {
  const t = useTextes().ia;
  const { ouvrir } = useCompte();
  const { cles, choix, choisir } = useIa();
  const parmi = (cles ?? []).map((c) => c.fournisseur);
  const [fournisseur, setFournisseur] = useState<NomFournisseur>(choix?.fournisseur ?? parmi[0] ?? 'autre');
  const [modele, setModele] = useState('');
  return (
    <form
      className="formulaire"
      onSubmit={(e) => {
        e.preventDefault();
        choisir({ fournisseur, modele: modele.trim() });
        ouvrir(null);
      }}
    >
      {parmi.length > 1 && <ChoixFournisseur parmi={parmi} choisi={fournisseur} choisir={setFournisseur} />}
      <Champ nom={t.nomModele} valeur={modele} changer={setModele} aide={t.nomModeleAide} remplir="off" premier />
      <footer>
        <button type="submit" className="bouton fort" disabled={!modele.trim()}>{t.utiliser}</button>
      </footer>
    </form>
  );
}

export function FenetresIa() {
  const t = useTextes().ia;
  const { fenetre, ouvrir } = useCompte();
  if (fenetre?.genre === 'cles_ia') return <Dialogue titre={t.cles} fermer={() => ouvrir(null)}><Cles /></Dialogue>;
  if (fenetre?.genre === 'modele_ia') return <Dialogue titre={t.autreModeleTitre} fermer={() => ouvrir(null)}><AutreModele /></Dialogue>;
  return null;
}
