/** Création d'un lien partagé, et liste de ceux qu'on a créés. */

import { useEffect, useState } from 'react';
import { demander } from '../api.ts';
import { Faute, useEnvoi } from '../comptes/Fenetres.tsx';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { useCompte } from '../etat/compte.ts';
import { creerLeLien } from '../etat/partage.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { estExemple, useSources } from '../etat/sources.ts';

export function FenetrePartage() {
  const t = useTextes().partage;
  const { compte, ouvrir } = useCompte();
  const exemple = useSources((s) => estExemple(s.cle));
  const [lien, setLien] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  const { enCours, faute, envoyer } = useEnvoi();
  const creer = envoyer(async () => setLien(await creerLeLien()));
  const copier = async () => {
    await navigator.clipboard.writeText(lien!);
    setCopie(true);
  };
  return (
    <Dialogue titre={t.titre} fermer={() => ouvrir(null)}>
      <p>{exemple ? t.visibleExemple : t.visible}</p>
      <p className="doux">{t.fige} {!compte && t.sansCompte}</p>
      <Faute>{faute}</Faute>
      {lien ? (
        <div className="partage-lien">
          <input className="champ" readOnly value={lien} aria-label={t.lien} onFocus={(e) => e.target.select()} />
          <button type="button" className="bouton fort" {...PREMIER} onClick={() => void copier()}>{copie ? t.copie : t.copier}</button>
        </div>
      ) : (
        <footer>
          <button type="button" className="bouton fort" {...PREMIER} disabled={enCours} onClick={() => void creer()}>{t.creer}</button>
        </footer>
      )}
    </Dialogue>
  );
}

interface Lien {
  cle: string;
  titre: string;
  creeLe: number;
}

/** Liens créés par le compte, qu'on peut retirer. */
export function MesLiens() {
  const t = useTextes();
  const langue = usePreferences((p) => p.langue);
  const [liens, setLiens] = useState<Lien[]>([]);
  useEffect(() => {
    void demander<{ partages: Lien[] }>('GET', '/api/partages').then((r) => setLiens(r.partages), () => undefined);
  }, []);
  if (liens.length === 0) return null;
  const retirer = async (cle: string) => {
    await demander('DELETE', `/api/partages/${cle}`).catch(() => undefined);
    setLiens(liens.filter((l) => l.cle !== cle));
  };
  return (
    <section className="formulaire-partie">
      <h3>{t.partage.liens}</h3>
      <ul className="partage-liens">
        {liens.map((l) => (
          <li key={l.cle}>
            <a href={`/p/${l.cle}`} target="_blank" rel="noreferrer">{l.titre || t.onglets.sansTitre}</a>
            <span className="doux nombre">{new Date(l.creeLe).toLocaleDateString(langue)}</span>
            <button type="button" className="lien" onClick={() => void retirer(l.cle)}>{t.commun.supprimer}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
