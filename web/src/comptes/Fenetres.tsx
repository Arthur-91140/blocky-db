/** Connexion, inscription, paramètres : les fenêtres du compte. */

import type { NomProfil } from '@blocky-db/serveur/api';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ErreurApi, demander } from '../api.ts';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { useCompte } from '../etat/compte.ts';
import type { Compte } from '../etat/compte.ts';
import { enErreurApi } from '../etat/execution.ts';
import { nombre, textes, usePreferences, useTextes } from '../etat/preferences.ts';
import { MesLiens } from '../partage/Fenetre.tsx';

const NOMS: Record<string, string> = { github: 'GitHub', google: 'Google' };

export function messageDeRefus(e: ErreurApi): string {
  const t = textes();
  return t.refus[e.code] ?? (e.code === 'reseau' ? t.erreurs.reseau : t.erreurs.interne);
}

/** Envoie un formulaire et garde l'erreur ou l'attente. */
export function useEnvoi() {
  const [enCours, setEnCours] = useState(false);
  const [faute, setFaute] = useState<string | null>(null);
  const envoyer = (faire: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setEnCours(true);
    setFaute(null);
    try {
      await faire();
    } catch (x) {
      setFaute(messageDeRefus(enErreurApi(x)));
    } finally {
      setEnCours(false);
    }
  };
  return { enCours, faute, setFaute, envoyer };
}

interface PropsChamp {
  nom: string;
  type?: string;
  valeur: string;
  changer: (v: string) => void;
  aide?: string;
  remplir?: string;
  min?: number;
  requis?: boolean;
  premier?: boolean;
}

export function Champ({ nom, type = 'text', valeur, changer, aide, remplir, min, requis = true, premier = false }: PropsChamp) {
  return (
    <label className="formulaire-champ">
      <span>{nom}</span>
      <input
        className="champ" type={type} value={valeur} autoComplete={remplir} minLength={min} required={requis} {...(premier ? PREMIER : {})} spellCheck={false}
        onChange={(e) => changer(e.target.value)}
      />
      {aide && <small className="doux">{aide}</small>}
    </label>
  );
}

export function Faute({ children }: { children: ReactNode }) {
  return children ? <p className="formulaire-faute" role="alert">{children}</p> : null;
}

export function ChoixProfil({ choisi, choisir }: { choisi: NomProfil; choisir: (p: NomProfil) => void }) {
  const t = useTextes().compte;
  const profils = useCompte((c) => c.profils);
  if (!profils) return null;
  return (
    <fieldset className="profils">
      <legend>{t.limites}</legend>
      {(Object.keys(profils) as NomProfil[]).map((p) => (
        <label key={p}>
          <input type="radio" name="profil" checked={p === choisi} onChange={() => choisir(p)} />
          <span>
            <strong>{t.profils[p]}</strong>
            <span className="doux">{t.profil(nombre(profils[p].octets / 1024 / 1024), nombre(profils[p].delai / 1000), nombre(profils[p].bases))}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Entree({ inscription, raison }: { inscription: boolean; raison?: string }) {
  const t = useTextes();
  const { fournisseurs, ouvrir, entrer } = useCompte();
  const langue = usePreferences((p) => p.langue);
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [profil, setProfil] = useState<NomProfil>('courant');
  const [parLien, setParLien] = useState(false);
  /** Adresse à laquelle un message vient de partir. */
  const [envoye, setEnvoye] = useState<string | null>(null);
  const { enCours, faute, setFaute, envoyer } = useEnvoi();
  const adresse = email.trim();

  const valider = envoyer(async () => {
    if (parLien) {
      setEnvoye((await demander<{ envoye: string }>('POST', '/api/session/lien', { email: adresse, langue })).envoye);
    } else if (inscription) {
      setEnvoye((await demander<{ envoye: string }>('POST', '/api/comptes', { email: adresse, motDePasse, profil, langue })).envoye);
    } else {
      entrer((await demander<{ utilisateur: Compte }>('POST', '/api/session', { email: adresse, motDePasse })).utilisateur);
    }
  });
  const oublier = envoyer(async () => {
    setEnvoye((await demander<{ envoye: string }>('POST', '/api/comptes/oubli', { email: adresse })).envoye);
  });

  if (envoye) {
    return (
      <div className="formulaire">
        <p>{t.compte.envoye(envoye)}</p>
        <p className="doux">{t.compte.envoyeAide}</p>
      </div>
    );
  }
  return (
    <form className="formulaire" onSubmit={(e) => void valider(e)}>
      <p className="doux">{raison ? t.compte.connecterPour(raison) : t.compte.pourquoi}</p>
      {fournisseurs.length > 0 && (
        <>
          <div className="formulaire-externes">
            {fournisseurs.map((f) => <a key={f} className="bouton" href={`/api/oauth/${f}`}>{t.compte.avec(NOMS[f] ?? f)}</a>)}
          </div>
          <p className="formulaire-ou doux">{t.compte.ou}</p>
        </>
      )}
      <Champ nom={t.compte.email} type="email" valeur={email} changer={setEmail} remplir="email" premier />
      {!parLien && (
        <Champ
          nom={t.compte.motDePasse} type="password" valeur={motDePasse} changer={setMotDePasse} remplir={inscription ? 'new-password' : 'current-password'}
          {...(inscription ? { min: 10, aide: t.compte.motDePasseAide } : {})}
        />
      )}
      {parLien && <p className="doux">{t.compte.lienAide}</p>}
      {inscription && !parLien && (
        <>
          <ChoixProfil choisi={profil} choisir={setProfil} />
          <p className="doux">{t.compte.limitesAide}</p>
        </>
      )}
      <Faute>{faute}</Faute>
      <button type="submit" className="bouton fort formulaire-envoi" disabled={enCours}>
        {parLien ? t.compte.envoyerLien : inscription ? t.compte.inscription : t.compte.connexion}
      </button>
      <div className="formulaire-suite">
        <button type="button" className="lien" onClick={() => { setParLien(!parLien); setFaute(null); }}>{parLien ? t.compte.motDePasse : t.compte.lien}</button>
        {!inscription && !parLien && (
          <button type="button" className="lien" disabled={!/\S+@\S+\.\S+/.test(adresse)} onClick={() => void oublier()}>{t.compte.oublie}</button>
        )}
      </div>
      <p>
        {inscription ? t.compte.dejaInscrit : t.compte.pasInscrit}{' '}
        <button type="button" className="lien" onClick={() => ouvrir({ genre: inscription ? 'connexion' : 'inscription', ...(raison ? { raison } : {}) })}>
          {inscription ? t.compte.connexion : t.compte.inscription}
        </button>
      </p>
      <p><button type="button" className="lien" onClick={() => ouvrir({ genre: 'donnees' })}>{t.compte.donnees}</button></p>
    </form>
  );
}

function NouveauMotDePasse({ jeton }: { jeton: string }) {
  const t = useTextes();
  const { entrer, annoncer } = useCompte();
  const [motDePasse, setMotDePasse] = useState('');
  const { enCours, faute, envoyer } = useEnvoi();
  const valider = envoyer(async () => {
    const { utilisateur } = await demander<{ utilisateur: Compte }>('POST', '/api/comptes/mot-de-passe', { jeton, motDePasse });
    entrer(utilisateur);
    annoncer(t.compte.change);
  });
  return (
    <form className="formulaire" onSubmit={(e) => void valider(e)}>
      <Champ nom={t.compte.nouveauMotDePasse} type="password" valeur={motDePasse} changer={setMotDePasse} remplir="new-password" min={10} aide={t.compte.motDePasseAide} premier />
      <Faute>{faute}</Faute>
      <button type="submit" className="bouton fort formulaire-envoi" disabled={enCours}>{t.commun.enregistrer}</button>
    </form>
  );
}

function Parametres({ compte }: { compte: Compte }) {
  const t = useTextes();
  const { ouvrir, sortir, annoncer } = useCompte();
  const [ancien, setAncien] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const motDePasse = useEnvoi();
  const suppression = useEnvoi();

  const choisirProfil = async (profil: NomProfil) => {
    useCompte.setState({ compte: { ...compte, profil } });
    await demander('PATCH', '/api/compte', { profil }).catch(() => useCompte.setState({ compte }));
  };
  return (
    <div className="formulaire">
      <p>{compte.email}</p>
      <ChoixProfil choisi={compte.profil} choisir={(p) => void choisirProfil(p)} />
      <form
        className="formulaire-partie"
        onSubmit={(e) =>
          void motDePasse.envoyer(async () => {
            await demander('PUT', '/api/compte/mot-de-passe', { ...(compte.motDePasse ? { ancien } : {}), nouveau });
            useCompte.setState({ compte: { ...compte, motDePasse: true } });
            setAncien('');
            setNouveau('');
            annoncer(t.compte.change);
          })(e)
        }
      >
        <h3>{compte.motDePasse ? t.compte.changer : t.compte.choisir}</h3>
        {compte.motDePasse && <Champ nom={t.compte.ancienMotDePasse} type="password" valeur={ancien} changer={setAncien} remplir="current-password" />}
        <Champ nom={t.compte.nouveauMotDePasse} type="password" valeur={nouveau} changer={setNouveau} remplir="new-password" min={10} aide={t.compte.motDePasseAide} />
        <Faute>{motDePasse.faute}</Faute>
        <button type="submit" className="bouton cadre" disabled={motDePasse.enCours}>{t.commun.enregistrer}</button>
      </form>
      <MesLiens />
      <form
        className="formulaire-partie"
        onSubmit={(e) =>
          void suppression.envoyer(async () => {
            await demander('DELETE', '/api/compte', { email: confirmation.trim() });
            // Le reste suit la déconnexion : le navigateur est vidé, puis la page rechargée
            useCompte.setState({ compte: null, fenetre: null });
          })(e)
        }
      >
        <h3>{t.compte.supprimer}</h3>
        <p className="doux">{t.compte.supprimerAide}</p>
        <Champ nom={t.compte.email} type="email" valeur={confirmation} changer={setConfirmation} remplir="off" />
        <Faute>{suppression.faute}</Faute>
        <button type="submit" className="bouton danger-bouton" disabled={suppression.enCours}>{t.compte.supprimer}</button>
      </form>
      <div className="formulaire-suite">
        <button type="button" className="lien" onClick={() => ouvrir({ genre: 'donnees' })}>{t.compte.donnees}</button>
        <button type="button" className="lien" onClick={() => void sortir()}>{t.compte.deconnexion}</button>
      </div>
    </div>
  );
}

const CONTACT = 'blocky-db@pruvost-rivière.fr';
/** Même adresse, sous la forme que tous les logiciels de messagerie comprennent. */
const CONTACT_TECHNIQUE = 'blocky-db@xn--pruvost-rivire-6jb.fr';

/** Ce que le site garde, dit simplement. */
function Donnees() {
  const t = useTextes().donnees;
  return (
    <div className="donnees">
      {t.parties.map(([titre, texte]) => (
        <section key={titre}>
          <h3>{titre}</h3>
          <p>{texte}</p>
        </section>
      ))}
      <p>
        {t.contact} <a href={`mailto:${CONTACT_TECHNIQUE}`}>{CONTACT}</a>. {t.cnil}
      </p>
    </div>
  );
}

export function FenetresCompte() {
  const t = useTextes().compte;
  const { fenetre, compte, ouvrir } = useCompte();
  const fermer = () => ouvrir(null);
  switch (fenetre?.genre) {
    case 'connexion':
    case 'inscription': {
      const inscription = fenetre.genre === 'inscription';
      return (
        <Dialogue key={fenetre.genre} titre={inscription ? t.inscription : t.connexion} fermer={() => useCompte.getState().fenetre?.genre === fenetre.genre && fermer()}>
          <Entree inscription={inscription} {...(fenetre.raison ? { raison: fenetre.raison } : {})} />
        </Dialogue>
      );
    }
    case 'mot_de_passe':
      return <Dialogue titre={t.choisir} fermer={fermer}><NouveauMotDePasse jeton={fenetre.jeton} /></Dialogue>;
    case 'parametres':
      return compte && <Dialogue titre={t.parametres} fermer={() => useCompte.getState().fenetre?.genre === 'parametres' && fermer()}><Parametres compte={compte} /></Dialogue>;
    case 'donnees':
      return <Dialogue titre={t.donnees} fermer={fermer}><Donnees /></Dialogue>;
    default:
      return null;
  }
}
