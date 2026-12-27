/** Création d'un lien partagé, et liste de ceux qu'on a créés. */

import type { Photo } from '@blocky-db/graphiques';
import type { LienPartage } from '@blocky-db/serveur/api';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { demander } from '../api.ts';
import { Faute, useEnvoi } from '../comptes/Fenetres.tsx';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { useCompte } from '../etat/compte.ts';
import { useDisposition } from '../etat/disposition.ts';
import { useOnglet } from '../etat/documents.ts';
import { useExecution } from '../etat/execution.ts';
import { useGraphiqueMontre, useGraphiques } from '../etat/graphiques.ts';
import { adresseDuLien, creerLeLien } from '../etat/partage.ts';
import { nombre, usePreferences, useTextes } from '../etat/preferences.ts';
import { estExemple, useSources } from '../etat/sources.ts';
import { Case } from '../graphiques/Formulaire.tsx';
import { contexteDessine } from '../graphiques/Panneau.tsx';

/** Ce qu'une photo emporte : on ne partage rien sans l'avoir vu écrit. */
export interface Part {
  nom: string;
  lignes: number;
  /** Vrai pour les valeurs d'un graphique, faux pour les lignes d'un tableau. */
  valeurs: boolean;
}

interface Props {
  titre: string;
  /** Ce que verront ceux qui ont le lien, avec ou sans la photo. */
  children: (photo: boolean) => ReactNode;
  /** Données que la photo emporterait. Vide : il n'y a rien à joindre. */
  parts: readonly Part[];
  creer: (photo: boolean) => Promise<string>;
  fermer: () => void;
}

/** Fenêtre commune aux requêtes et aux dashboards. */
export function Partager({ titre, children, parts, creer, fermer }: Props) {
  const t = useTextes().partage;
  const compte = useCompte((c) => c.compte);
  const [cle, setCle] = useState<string | null>(null);
  const [photo, setPhoto] = useState(false);
  const [copie, setCopie] = useState(false);
  const [retire, setRetire] = useState(false);
  const { enCours, faute, setFaute, envoyer } = useEnvoi();
  const partir = envoyer(async () => {
    try {
      setCle(await creer(photo));
    } catch (e) {
      if (!(e instanceof PhotoTropLourde)) throw e;
      setFaute(e.message);
    }
  });
  const retirer = envoyer(async () => {
    await demander('DELETE', `/api/partages/${cle}`);
    setRetire(true);
  });
  const copier = async () => {
    await navigator.clipboard.writeText(adresseDuLien(cle!));
    setCopie(true);
  };
  if (retire) return <Dialogue titre={titre} fermer={fermer}><p role="status">{t.retire}</p></Dialogue>;
  return (
    <Dialogue titre={titre} fermer={fermer}>
      <p>{children(photo)}</p>
      {parts.length > 0 && !cle && (
        <div className="partage-photo" data-choisie={photo}>
          <Case nom={t.photo} valeur={photo} changer={setPhoto} aide={t.photoAide} />
          {photo && (
            <ul aria-label={t.partent}>
              {parts.map((p, k) => <li key={k}><span>{p.nom}</span><span className="doux nombre">{(p.valeurs ? t.valeurs : t.lignes)(nombre(p.lignes), p.lignes)}</span></li>)}
            </ul>
          )}
        </div>
      )}
      <p className="doux">{t.fige} {!compte && t.sansCompte}</p>
      <Faute>{faute}</Faute>
      {cle ? (
        <>
          <div className="partage-lien">
            <input className="champ" readOnly value={adresseDuLien(cle)} aria-label={t.lien} onFocus={(e) => e.target.select()} />
            <button type="button" className="bouton fort" {...PREMIER} onClick={() => void copier()}>{copie ? t.copie : t.copier}</button>
          </div>
          {compte && <p className="doux">{t.plusTard} <button type="button" className="lien" disabled={enCours} onClick={() => void retirer()}>{t.retirer}</button></p>}
        </>
      ) : (
        <footer>
          <button type="button" className="bouton fort" {...PREMIER} disabled={enCours} onClick={() => void partir()}>{t.creer}</button>
        </footer>
      )}
    </Dialogue>
  );
}

/** Taille permise pour une photo, un peu sous celle du serveur. */
const PHOTO_MAX = 5_800_000;

/** Refuse une photo trop lourde en disant laquelle de ses parts alléger, plutôt que d'en couper un bout. */
export function peser(photos: readonly { nom: string; photo: Photo }[], tropLourd: (mo: string, max: string, nom: string) => string): void {
  const poids = photos.map(({ nom, photo }) => ({ nom, n: new Blob([JSON.stringify(photo)]).size }));
  const total = poids.reduce((s, p) => s + p.n, 0);
  if (total <= PHOTO_MAX) return;
  const mo = (n: number) => nombre(Math.ceil(n / 100_000) / 10);
  throw new PhotoTropLourde(tropLourd(mo(total), mo(PHOTO_MAX), poids.sort((a, b) => b.n - a.n)[0]!.nom));
}

export class PhotoTropLourde extends Error {}

export function FenetrePartage() {
  const textes = useTextes();
  const t = textes.partage;
  const { ouvrir } = useCompte();
  const exemple = useSources((s) => estExemple(s.cle));
  const o = useOnglet();
  const execution = useExecution();
  const detache = useDisposition((d) => d.visibles.includes('graphique'));
  const dessine = useGraphiqueMontre() || detache;
  const courant = useGraphiques((g) => g.courant);

  const resultat = execution?.etat === 'fait' ? execution.bilan.resultats[execution.rang] : undefined;
  const c = dessine ? contexteDessine() : null;
  const contenu: Photo | null = !resultat?.colonnes.length || exemple ? null : c ? { donnees: { ...c.d, requetes: [] } } : { resultat: { colonnes: resultat.colonnes.map(({ nom, type }) => ({ nom, type })), lignes: resultat.lignes, tronque: resultat.tronque } };
  const nom = o.nom || textes.onglets.sansTitre;
  const parts: Part[] = !contenu ? [] : [{ nom: 'donnees' in contenu ? textes.graphiques.graphique : textes.graphiques.tableau, lignes: 'donnees' in contenu ? contenu.donnees.lignes.length : contenu.resultat.lignes.length, valeurs: 'donnees' in contenu }];
  return (
    <Partager
      titre={t.titre} parts={parts} fermer={() => ouvrir(null)}
      creer={async (photo) => {
        if (photo && contenu) peser([{ nom, photo: contenu }], t.tropLourde);
        return creerLeLien(dessine || o.graphique ? courant : null, photo && contenu ? { quand: Date.now(), contenu } : null);
      }}
    >
      {(photo) => (exemple ? t.visibleExemple : photo ? `${t.visible} ${t.photoJointe}` : `${t.visible} ${t.sansPhoto}`)}
    </Partager>
  );
}

/** Liens créés par le compte, qu'on peut retirer. */
export function MesLiens() {
  const t = useTextes();
  const langue = usePreferences((p) => p.langue);
  const [liens, setLiens] = useState<LienPartage[]>([]);
  useEffect(() => {
    void demander<{ partages: LienPartage[] }>('GET', '/api/partages').then((r) => setLiens(r.partages), () => undefined);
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
            <a href={`/p/${l.cle}`} target="_blank" rel="noreferrer">{l.titre || (l.dashboard ? t.dashboards.sansNom : t.onglets.sansTitre)}</a>
            <span className="doux">{[l.dashboard ? t.partage.dashboard : t.partage.requete, ...(l.photo ? [t.partage.avecPhoto] : [])].join(', ')}</span>
            <span className="doux nombre">{new Date(l.creeLe).toLocaleDateString(langue)}</span>
            <button type="button" className="lien" onClick={() => void retirer(l.cle)}>{t.commun.supprimer}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
