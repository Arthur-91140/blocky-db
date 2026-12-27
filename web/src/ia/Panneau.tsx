/** Panneau de l'IA : la discussion de la requête ouverte, et de quoi la poursuivre. */

import type { Echange } from '@blocky-db/serveur/api';
import { useEffect, useRef } from 'react';
import { messageDeRefus } from '../comptes/Fenetres.tsx';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { avecCompte, useCompte } from '../etat/compte.ts';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution } from '../etat/execution.ts';
import { NIVEAUX, amorcer, extraire, niveauDe, useDiscussion, useIa } from '../etat/ia.ts';
import type { ErreurApi } from '../api.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';
import { Proposition } from './Proposition.tsx';
import { useNomDuModele, useNoms } from './noms.ts';

/** Action de la barre de titre. */
export function ActionsIa() {
  const t = useTextes().ia;
  const { echanges, faute } = useDiscussion();
  const effacer = useIa((i) => i.effacer);
  const { annoncer } = useCompte();
  const vide = !echanges?.length && !faute;
  return (
    <button type="button" className="bouton" disabled={vide} title={t.effacerAide} onClick={() => void effacer().catch((e) => annoncer(messageDeRefus(e as ErreurApi)))}>
      {t.effacer}
    </button>
  );
}

function Accueil() {
  const t = useTextes().ia;
  const { sql } = useOnglet();
  const { cle } = useDocuments();
  const execution = useExecution();
  const { envoyer, choix } = useIa();
  const noms = useNoms();
  useIa((i) => i.niveaux);
  const niveau = niveauDe(cle);
  const vide = !sql.trim();
  const avecResultat = extraire(execution) !== null;

  const raccourci = (nom: string, faire?: () => void, empeche?: string) => {
    const [titre, aide] = t.departs[nom]!;
    return (
      <li key={nom}>
        <button type="button" className="ia-raccourci" disabled={empeche !== undefined || (!faire && !choix)} onClick={faire ?? (() => void envoyer(t.demandes[nom]!))}>
          {titre}
          <small>{empeche ?? aide}</small>
        </button>
      </li>
    );
  };
  return (
    <div className="ia-accueil">
      <p className="doux">{t.accueil}</p>
      <ul>
        {raccourci(vide ? 'ecrire' : 'modifier', () => amorcer(''))}
        {!vide && raccourci('expliquer')}
        {!vide && raccourci('ameliorer')}
        {raccourci('questions')}
        {raccourci('creer', () => amorcer(t.amorceTable))}
        {!vide && raccourci('commenter', undefined, niveau !== 'resultats' ? t.resultatInterdit : avecResultat ? undefined : t.resultatAbsent)}
      </ul>
      {choix && <p className="doux ia-note">{t.part(noms(choix.fournisseur), t.parts[niveau]!)}</p>}
    </div>
  );
}

function Reponse({ echange }: { echange: Echange }) {
  const t = useTextes().ia;
  const { demande, texte, questions, proposition, lus, ecrits } = echange;
  const cout = lus || ecrits ? t.jetons(nombre(lus), nombre(ecrits)) : null;
  return (
    <li className="ia-echange">
      <p className="ia-demande">{demande}</p>
      {texte && <p className="ia-texte">{texte}</p>}
      {questions.length > 0 && (
        <ul>
          {questions.map((q, k) => (
            <li key={k}><button type="button" className="ia-raccourci ia-question" onClick={() => amorcer(q)}><span>{q}</span></button></li>
          ))}
        </ul>
      )}
      {proposition && <Proposition proposition={proposition} cout={cout} />}
      {!proposition && cout && <p className="doux ia-note">{cout}</p>}
    </li>
  );
}

function Echec({ demande, erreur }: { demande: string; erreur: ErreurApi }) {
  const t = useTextes();
  const envoyer = useIa((i) => i.envoyer);
  const schema = schemaActuel();
  const { titre, origine } = erreur.code.startsWith('moteur_')
    ? expliquer(erreur, { sql: '', dialecte: schema.dialecte, schema })
    : { titre: messageDeRefus(erreur), origine: typeof erreur.detail.origine === 'string' ? erreur.detail.origine : null };
  return (
    <li className="ia-echange">
      <p className="ia-demande">{demande}</p>
      <div role="alert">
        <p className="formulaire-faute">{titre}</p>
        {origine && (
          <details>
            <summary className="doux">{t.erreurs.origine}</summary>
            <p className="ia-origine">{origine}</p>
          </details>
        )}
      </div>
      <button type="button" className="bouton cadre" onClick={() => void envoyer(demande)}>{t.ia.reessayer}</button>
    </li>
  );
}

function Attente({ demande }: { demande: string }) {
  const t = useTextes().ia;
  const { arreter, choix } = useIa();
  const modele = useNomDuModele();
  return (
    <li className="ia-echange">
      <p className="ia-demande">{demande}</p>
      <p className="doux ia-attente" role="status">
        {t.ecrit(choix ? modele(choix) : t.modele)}
        <button type="button" className="lien" onClick={arreter}>{t.arreter}</button>
      </p>
    </li>
  );
}

function Discussion() {
  const { cle, echanges, attente, faute } = useDiscussion();
  const bas = useRef<HTMLDivElement>(null);
  const nombreDEchanges = echanges?.length ?? 0;
  useEffect(() => {
    const el = bas.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [cle, nombreDEchanges, attente, faute]);
  const vide = nombreDEchanges === 0 && !attente && !faute;
  return (
    <div className="ia-fil" ref={bas}>
      {vide ? (
        echanges && <Accueil />
      ) : (
        <ol>
          {echanges?.map((e) => <Reponse key={e.id} echange={e} />)}
          {faute && !attente && <Echec {...faute} />}
          {attente && <Attente demande={attente.demande} />}
        </ol>
      )}
    </div>
  );
}

function Saisie() {
  const t = useTextes().ia;
  const { cle } = useDocuments();
  const { nom: base } = useSources();
  const { cles, modeles, choix, saisie, choisir, permettre, ecrire, envoyer } = useIa();
  const { ouvrir } = useCompte();
  const { attente } = useDiscussion();
  const noms = useNoms();
  const modele = useNomDuModele();
  useIa((i) => i.niveaux);
  const niveau = niveauDe(cle);

  const entreesModeles = (): Entree[] => [
    ...(cles ?? []).flatMap((c): Entree[] => {
      const liste = modeles[c.fournisseur] ?? [];
      const choisi = choix?.fournisseur === c.fournisseur ? choix.modele : null;
      // Un modèle tapé à la main n'est pas dans la liste du fournisseur
      const tous = choisi && !liste.some((m) => m.id === choisi) ? [{ id: choisi, nom: choisi }, ...liste] : liste;
      return [
        { genre: 'titre', texte: noms(c.fournisseur) },
        ...tous.map((m): Entree => ({ texte: m.nom, choisie: m.id === choisi, faire: () => choisir({ fournisseur: c.fournisseur, modele: m.id }) })),
      ];
    }),
    { genre: 'filet' },
    { texte: t.autreModele, faire: () => ouvrir({ genre: 'modele_ia' }) },
    { texte: t.gererCles, faire: () => ouvrir({ genre: 'cles_ia' }) },
  ];
  const entreesNiveaux: Entree[] = [
    { genre: 'titre', texte: t.envoyeTitre(base) },
    ...NIVEAUX.map((n): Entree => ({ texte: t.niveaux[n]![0], aide: t.niveaux[n]![1], choisie: n === niveau, faire: () => permettre(cle, n) })),
  ];
  const partir = () => void envoyer(saisie);
  return (
    <form
      className="ia-saisie"
      onSubmit={(e) => {
        e.preventDefault();
        partir();
      }}
    >
      <textarea
        className="champ ia-champ" rows={1} aria-label={t.champ} placeholder={t.invite} value={saisie} maxLength={4000}
        onChange={(e) => ecrire(e.target.value)}
        onKeyDown={(e) => {
          // Ctrl + Entrée reste le raccourci qui exécute la requête
          if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          partir();
        }}
      />
      <div className="ia-reglages">
        <Menu etiquette={`${t.modele} : ${choix ? modele(choix) : t.choisirModele}`} entrees={entreesModeles}>
          <span className="ia-modele">{choix ? modele(choix) : t.choisirModele}</span>
        </Menu>
        <Menu etiquette={`${t.envoye} : ${t.niveaux[niveau]![0]}`} entrees={entreesNiveaux}>{t.niveaux[niveau]![0]}</Menu>
        <span className="pousse" />
        <button type="submit" className="bouton fort" disabled={!saisie.trim() || !choix || attente !== null}>{t.envoyer}</button>
      </div>
    </form>
  );
}

export function VueIa() {
  const textes = useTextes();
  const t = textes.ia;
  const { compte, pret, ouvrir } = useCompte();
  const { cle, actif, lecture } = useDocuments();
  const { cles, chargerLesCles, chargerLaDiscussion } = useIa();

  useEffect(() => {
    if (compte) void chargerLesCles().catch(() => undefined);
  }, [compte, chargerLesCles]);
  useEffect(() => {
    if (compte && !lecture) void chargerLaDiscussion();
  }, [compte, lecture, cle, actif, chargerLaDiscussion]);

  if (lecture) return <div className="ia"><p className="ia-seul doux">{t.partagee}</p></div>;
  if (!compte) {
    return (
      <div className="ia">
        {pret && (
          <div className="ia-seul">
            <p>{t.connexion}</p>
            <button type="button" className="bouton fort" onClick={() => avecCompte(textes.compte.ia, () => undefined)}>{textes.entete.connexion}</button>
          </div>
        )}
      </div>
    );
  }
  if (!cles) return <div className="ia" />;
  if (cles.length === 0) {
    return (
      <div className="ia">
        <div className="ia-seul">
          <strong>{t.sansCle}</strong>
          <p>{t.sansCleQui}</p>
          <p className="doux">{t.sansCleCout}</p>
          <button type="button" className="bouton fort" onClick={() => ouvrir({ genre: 'cles_ia' })}>{t.ajouterCle}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="ia">
      <Discussion />
      <Saisie />
    </div>
  );
}
