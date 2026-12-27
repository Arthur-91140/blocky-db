/** Connexion à un serveur PostgreSQL : réglages, mot de passe et suppression. */

import type { ConnexionPubliee } from '@blocky-db/serveur/api';
import { useState } from 'react';
import { ErreurApi, demander } from '../api.ts';
import { Champ, Faute, messageDeRefus } from '../comptes/Fenetres.tsx';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { useBases } from '../etat/bases.ts';
import { useCompte } from '../etat/compte.ts';
import { relire as relireLesTuiles } from '../etat/dashboards.ts';
import { enErreurApi } from '../etat/execution.ts';
import { textes, useTextes } from '../etat/preferences.ts';
import { useRoute } from '../etat/route.ts';
import { useSources } from '../etat/sources.ts';
import { lireAdresse } from './adresse.ts';

type Liaison = ConnexionPubliee['liaison'];

export function raisonDeConnexion(e: ErreurApi): string {
  if (e.code !== 'moteur_connexion') return messageDeRefus(e);
  const t = textes().postgres.raisons;
  return t[String(e.detail.complement)] ?? `${t.autre} ${e.message}`;
}

/** Ce que l'on risque en continuant avec une liaison moins sûre. */
const REPLIS: Record<string, Liaison> = { certificat: 'chiffree', sans_chiffrement: 'claire' };

/** Envoie, et retient la raison d'un refus. Un refus de sécurité propose de continuer autrement. */
function useConnexion() {
  const [enCours, setEnCours] = useState(false);
  const [faute, setFaute] = useState<string | null>(null);
  const [repli, setRepli] = useState<Liaison | null>(null);
  const tenter = async (faire: () => Promise<void>) => {
    setEnCours(true);
    setFaute(null);
    setRepli(null);
    try {
      await faire();
    } catch (x) {
      const e = enErreurApi(x);
      setRepli((e.code === 'moteur_connexion' && REPLIS[String(e.detail.complement)]) || null);
      setFaute(raisonDeConnexion(e));
    }
    setEnCours(false);
  };
  return { enCours, faute, repli, tenter };
}

function Enregistrer({ valeur, changer }: { valeur: boolean; changer: (v: boolean) => void }) {
  const t = useTextes().postgres;
  return (
    <label className="case">
      <input type="checkbox" checked={valeur} onChange={(e) => changer(e.target.checked)} />
      <span>
        {t.enregistrer}
        <small className="doux">{t.enregistrerAide}</small>
      </span>
    </label>
  );
}

function Reglages({ connexion }: { connexion?: ConnexionPubliee }) {
  const t = useTextes();
  const { ouvrir } = useCompte();
  const [adresse, setAdresse] = useState('');
  const [nom, setNom] = useState(connexion?.nom ?? '');
  const [hote, setHote] = useState(connexion?.hote ?? '');
  const [port, setPort] = useState(String(connexion?.port ?? 5432));
  const [base, setBase] = useState(connexion?.base ?? '');
  const [identifiant, setIdentifiant] = useState(connexion?.identifiant ?? '');
  const [motDePasse, setMotDePasse] = useState('');
  const [enregistrer, setEnregistrer] = useState(connexion?.enregistre ?? false);
  const { enCours, faute, repli, tenter } = useConnexion();

  const coller = (texte: string) => {
    const lue = lireAdresse(texte);
    // L'adresse contient souvent le mot de passe : elle ne reste pas affichée
    setAdresse(lue ? '' : texte);
    if (!lue) return;
    setHote(lue.hote);
    setPort(String(lue.port));
    setBase(lue.base);
    setIdentifiant(lue.identifiant);
    setMotDePasse(lue.motDePasse);
    if (!nom) setNom(lue.base);
  };
  const envoyer = (liaison: Liaison) =>
    void tenter(async () => {
      const corps = { nom: nom.trim() || base.trim(), hote: hote.trim(), port: Number(port), base: base.trim(), identifiant: identifiant.trim(), liaison, enregistrer, ...(motDePasse || !connexion ? { motDePasse } : {}) };
      const r = await demander<{ connexion: ConnexionPubliee }>(connexion ? 'PUT' : 'POST', `/api/connexions${connexion ? `/${connexion.id}` : ''}`, corps);
      ouvrir(null);
      await useBases.getState().charger();
      await useSources.getState().choisir(`pg:${r.connexion.id}`);
    });
  return (
    <form
      className="formulaire"
      onSubmit={(e) => {
        e.preventDefault();
        envoyer(connexion?.hote === hote.trim() ? connexion.liaison : 'verifiee');
      }}
    >
      {!connexion && <Champ nom={t.postgres.adresse} valeur={adresse} changer={coller} aide={t.postgres.adresseAide} requis={false} premier remplir="off" />}
      <div className="formulaire-ligne">
        <Champ nom={t.postgres.hote} valeur={hote} changer={setHote} remplir="off" />
        <Champ nom={t.postgres.port} valeur={port} changer={(v) => setPort(v.replace(/\D/g, ''))} remplir="off" />
      </div>
      <Champ nom={t.postgres.base} valeur={base} changer={setBase} remplir="off" />
      <Champ nom={t.postgres.identifiant} valeur={identifiant} changer={setIdentifiant} remplir="off" />
      <Champ nom={t.compte.motDePasse} type="password" valeur={motDePasse} changer={setMotDePasse} remplir="off" requis={false} {...(connexion ? { aide: t.postgres.motDePasseGarde } : {})} />
      <Enregistrer valeur={enregistrer} changer={setEnregistrer} />
      <Champ nom={t.postgres.nom} valeur={nom} changer={setNom} remplir="off" requis={false} />
      <Faute>{faute}</Faute>
      <footer>
        {repli && (
          <button type="button" className={`bouton ${repli === 'claire' ? 'danger-bouton' : ''}`} disabled={enCours} onClick={() => envoyer(repli)}>
            {repli === 'claire' ? t.postgres.sansChiffrement : t.postgres.quandMeme}
          </button>
        )}
        <button type="submit" className="bouton fort" disabled={enCours}>{enCours ? t.postgres.essai : connexion ? t.commun.enregistrer : t.postgres.connecter}</button>
      </footer>
      {!connexion && <p className="doux">{t.postgres.lectureSeuleAide}</p>}
    </form>
  );
}

function MotDePasse({ connexion }: { connexion: ConnexionPubliee }) {
  const t = useTextes();
  const { ouvrir } = useCompte();
  const [motDePasse, setMotDePasse] = useState('');
  const [enregistrer, setEnregistrer] = useState(false);
  const { enCours, faute, tenter } = useConnexion();
  return (
    <form
      className="formulaire"
      onSubmit={(e) => {
        e.preventDefault();
        void tenter(async () => {
          await demander('POST', `/api/connexions/${connexion.id}/ouvrir`, { motDePasse, enregistrer });
          ouvrir(null);
          await useBases.getState().charger();
          if (useRoute.getState().route.page === 'dashboards') relireLesTuiles();
          else await useSources.getState().choisir(`pg:${connexion.id}`);
        });
      }}
    >
      <p className="doux">{t.postgres.motDePasseDemande(connexion.identifiant, connexion.hote)}</p>
      <Champ nom={t.compte.motDePasse} type="password" valeur={motDePasse} changer={setMotDePasse} remplir="off" premier />
      <Enregistrer valeur={enregistrer} changer={setEnregistrer} />
      <Faute>{faute}</Faute>
      <footer>
        <button type="button" className="bouton" onClick={() => ouvrir({ genre: 'postgres', id: connexion.id })}>{t.postgres.modifier}</button>
        <button type="submit" className="bouton fort" disabled={enCours}>{enCours ? t.postgres.essai : t.postgres.connecter}</button>
      </footer>
    </form>
  );
}

function Supprimer({ connexion }: { connexion: ConnexionPubliee }) {
  const t = useTextes();
  const { ouvrir } = useCompte();
  const { enCours, faute, tenter } = useConnexion();
  return (
    <>
      <p>{t.postgres.supprimerAide}</p>
      <Faute>{faute}</Faute>
      <footer>
        <button type="button" className="bouton" {...PREMIER} onClick={() => ouvrir(null)}>{t.commun.annuler}</button>
        <button
          type="button" className="bouton danger-bouton" disabled={enCours}
          onClick={() =>
            void tenter(async () => {
              await useBases.getState().supprimerConnexion(connexion.id);
              ouvrir(null);
            })
          }
        >
          {t.commun.supprimer}
        </button>
      </footer>
    </>
  );
}

export function FenetresPostgres() {
  const t = useTextes().postgres;
  const { fenetre, ouvrir } = useCompte();
  const connexions = useBases((b) => b.connexions);
  if (fenetre?.genre !== 'postgres' && fenetre?.genre !== 'mot_de_passe_pg' && fenetre?.genre !== 'supprimer_pg') return null;
  const connexion = connexions.find((c) => c.id === fenetre.id);
  const { genre } = fenetre;
  // Une fenêtre peut en ouvrir une autre : seule la sienne se referme
  const fermer = () => useCompte.getState().fenetre?.genre === genre && ouvrir(null);
  if (genre === 'postgres') {
    return (
      <Dialogue key={genre} titre={connexion ? t.modifier : t.titre} fermer={fermer}>
        <Reglages {...(connexion ? { connexion } : {})} />
      </Dialogue>
    );
  }
  if (!connexion) return null;
  return genre === 'mot_de_passe_pg' ? (
    <Dialogue key={genre} titre={connexion.nom} fermer={fermer}><MotDePasse connexion={connexion} /></Dialogue>
  ) : (
    <Dialogue key={genre} titre={t.supprimerTitre(connexion.nom)} fermer={fermer}><Supprimer connexion={connexion} /></Dialogue>
  );
}

/** Interrupteur d'écriture et état de la liaison, à côté du nom de la base. */
export function EtatPostgres() {
  const t = useTextes().postgres;
  const cle = useSources((s) => s.cle);
  const connexion = useBases((b) => b.connexions).find((c) => cle === `pg:${c.id}`);
  if (!connexion) return null;
  const { id, ecriture, liaison } = connexion;
  return (
    <>
      <button
        type="button" role="switch" aria-checked={ecriture} className="interrupteur" title={ecriture ? t.ecritureAide : t.lectureAide}
        onClick={() => void useBases.getState().permettreLEcriture(id, !ecriture)}
      >
        <span aria-hidden="true" />
        {ecriture ? t.ecriture : t.lecture}
      </button>
      {liaison === 'claire' && <span className="entete-alerte" title={t.raisons.sans_chiffrement}>{t.enClair}</span>}
    </>
  );
}
