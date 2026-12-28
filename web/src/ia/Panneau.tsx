/** Panneau de l'IA : une discussion, sur la requête ouverte ou sur un dashboard, et de quoi la poursuivre. */

import type { Echange } from '@blocky-db/serveur/api';
import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { messageDeRefus } from '../comptes/Fenetres.tsx';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { avecCompte, useCompte } from '../etat/compte.ts';
import { useDocuments, useOnglet } from '../etat/documents.ts';
import { useExecution } from '../etat/execution.ts';
import { useGraphiqueMontre } from '../etat/graphiques.ts';
import { NIVEAUX, amorcer, extraire, niveauDe, useDiscussion, useIa } from '../etat/ia.ts';
import type { Sujet } from '../etat/ia.ts';
import type { ErreurApi } from '../api.ts';
import { nombre, useTextes } from '../etat/preferences.ts';
import { schemaActuel, useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';
import { PropositionDeGraphique } from './GraphiquePropose.tsx';
import { Proposition } from './Proposition.tsx';
import { useNomDuModele, useNoms } from './noms.ts';

/** Ce qui change d'un sujet à l'autre. */
interface Cadre {
  /** Absent : la requête ouverte. */
  sujet?: Sujet;
  /** Base interrogée, et son nom. */
  source: string;
  base: string;
  /** Proposé tant que la discussion est vide. */
  accueil: ReactNode;
  invite: string;
  /** Montre ce qu'une réponse propose. null si elle n'a que du texte. */
  proposer: (e: Echange, cout: string | null) => ReactNode;
  /** Choix posé avant celui du modèle. */
  avant?: ReactNode;
}
const CadreIa = createContext<Cadre>(null!);

/** Action de la barre de titre. */
export function ActionsIa({ sujet }: { sujet?: Sujet }) {
  const t = useTextes().ia;
  const { echanges, faute } = useDiscussion(sujet);
  const effacer = useIa((i) => i.effacer);
  const { annoncer } = useCompte();
  const vide = !echanges?.length && !faute;
  return (
    <button type="button" className="bouton" disabled={vide} title={t.effacerAide} onClick={() => void effacer(sujet).catch((e) => annoncer(messageDeRefus(e as ErreurApi)))}>
      {t.effacer}
    </button>
  );
}

interface Depart {
  /** Nom du raccourci dans les textes. */
  nom: string;
  /** Absent : envoie la demande qui porte ce nom. */
  faire?: () => void;
  empeche?: string | undefined;
}

/** Raccourcis d'une discussion vide, et ce qui partira avec chaque demande. */
export function Accueil({ intro, departs, part }: { intro: string; departs: Depart[]; part: (qui: string, quoi: string) => string }) {
  const t = useTextes().ia;
  const { sujet, source } = useContext(CadreIa);
  const { envoyer, choix } = useIa();
  const noms = useNoms();
  useIa((i) => i.niveaux);
  return (
    <div className="ia-accueil">
      <p className="doux">{intro}</p>
      <ul>
        {departs.map(({ nom, faire, empeche }) => (
          <li key={nom}>
            <button type="button" className="ia-raccourci" disabled={empeche !== undefined || (!faire && !choix)} onClick={faire ?? (() => void envoyer(t.demandes[nom]!, sujet))}>
              {t.departs[nom]![0]}
              <small>{empeche ?? t.departs[nom]![1]}</small>
            </button>
          </li>
        ))}
      </ul>
      {choix && <p className="doux ia-note">{part(noms(choix.fournisseur), t.parts[niveauDe(source)]!)}</p>}
    </div>
  );
}

function AccueilDeLaRequete() {
  const t = useTextes().ia;
  const { sql } = useOnglet();
  const { cle } = useDocuments();
  const execution = useExecution();
  const graphique = useGraphiqueMontre();
  useIa((i) => i.niveaux);
  const vide = !sql.trim();
  const empeche = niveauDe(cle) !== 'resultats' ? t.resultatInterdit : extraire(execution) !== null ? undefined : t.resultatAbsent;
  return (
    <Accueil
      intro={t.accueil} part={t.part}
      departs={[
        { nom: vide ? 'ecrire' : 'modifier', faire: () => amorcer('') },
        ...(vide ? [] : [{ nom: 'dessiner' }, { nom: 'expliquer' }, { nom: 'ameliorer' }]),
        { nom: 'questions' }, { nom: 'creer', faire: () => amorcer(t.amorceTable) },
        ...(vide ? [] : [{ nom: graphique ? 'commenterGraphique' : 'commenter', empeche }]),
      ]}
    />
  );
}

function Reponse({ echange }: { echange: Echange }) {
  const t = useTextes().ia;
  const { proposer } = useContext(CadreIa);
  const { demande, texte, questions, lus, ecrits } = echange;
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
      {proposer(echange, cout) ?? (cout && <p className="doux ia-note">{cout}</p>)}
    </li>
  );
}

function Echec({ demande, erreur }: { demande: string; erreur: ErreurApi }) {
  const t = useTextes();
  const { sujet } = useContext(CadreIa);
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
      <button type="button" className="bouton cadre" onClick={() => void envoyer(demande, sujet)}>{t.ia.reessayer}</button>
    </li>
  );
}

function Attente({ demande }: { demande: string }) {
  const t = useTextes().ia;
  const { sujet } = useContext(CadreIa);
  const { arreter, choix } = useIa();
  const modele = useNomDuModele();
  return (
    <li className="ia-echange">
      <p className="ia-demande">{demande}</p>
      <p className="doux ia-attente" role="status">
        {t.ecrit(choix ? modele(choix) : t.modele)}
        <button type="button" className="lien" onClick={() => arreter(sujet)}>{t.arreter}</button>
      </p>
    </li>
  );
}

function Discussion() {
  const { sujet, accueil } = useContext(CadreIa);
  const { cle, echanges, attente, faute } = useDiscussion(sujet);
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
        echanges && accueil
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
  const { sujet, source: cle, base, invite, avant } = useContext(CadreIa);
  const { cles, modeles, choix, saisie, choisir, permettre, ecrire, envoyer } = useIa();
  const { ouvrir } = useCompte();
  const { attente } = useDiscussion(sujet);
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
  const aPermettre = niveau !== 'resultats' && (sujet?.exigeLesResultats?.(saisie.trim()) ?? false);
  const partir = () => void (aPermettre || envoyer(saisie, sujet));
  const permettreEtPartir = () => {
    permettre(cle, 'resultats');
    void envoyer(saisie, sujet);
  };
  return (
    <form
      className="ia-saisie"
      onSubmit={(e) => {
        e.preventDefault();
        partir();
      }}
    >
      {aPermettre && choix && (
        <div className="ia-accord" role="status">
          <p>{t.accord(noms(choix.fournisseur), base)}</p>
          <button type="button" className="bouton cadre" disabled={attente !== null} onClick={permettreEtPartir}>{t.permettreEtEnvoyer}</button>
        </div>
      )}
      <textarea
        className="champ ia-champ" rows={1} aria-label={t.champ} placeholder={invite} value={saisie} maxLength={4000}
        onChange={(e) => ecrire(e.target.value)}
        onKeyDown={(e) => {
          // Ctrl + Entrée reste le raccourci qui exécute la requête
          if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          partir();
        }}
      />
      <div className="ia-reglages">
        {avant}
        <Menu etiquette={`${t.modele} : ${choix ? modele(choix) : t.choisirModele}`} entrees={entreesModeles}>
          <span className="ia-modele">{choix ? modele(choix) : t.choisirModele}</span>
        </Menu>
        <Menu etiquette={`${t.envoye} : ${t.niveaux[niveau]![0]}`} entrees={entreesNiveaux}>{t.niveaux[niveau]![0]}</Menu>
        <button type="submit" className="bouton fort" disabled={!saisie.trim() || !choix || attente !== null || aPermettre}>{t.envoyer}</button>
      </div>
    </form>
  );
}

/** Discussion entière, ou ce qui manque pour la commencer : un compte, une clé. */
export function DiscussionIa(cadre: Cadre) {
  const textes = useTextes();
  const t = textes.ia;
  const { compte, pret, ouvrir } = useCompte();
  const { cles, chargerLesCles, chargerLaDiscussion } = useIa();
  const { sujet } = cadre;
  const { cle } = useDiscussion(sujet);

  useEffect(() => {
    if (compte) void chargerLesCles().catch(() => undefined);
  }, [compte, chargerLesCles]);
  useEffect(() => {
    if (compte) void chargerLaDiscussion(sujet);
  }, [compte, cle, chargerLaDiscussion]);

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
    <CadreIa value={cadre}>
      <div className="ia">
        <Discussion />
        <Saisie />
      </div>
    </CadreIa>
  );
}

/** Panneau de l'éditeur : il suit la requête ouverte. */
export function VueIa() {
  const t = useTextes().ia;
  const { cle, lecture } = useDocuments();
  const { nom } = useSources();
  if (lecture) return <div className="ia"><p className="ia-seul doux">{t.partagee}</p></div>;
  return (
    <DiscussionIa
      source={cle} base={nom} invite={t.invite} accueil={<AccueilDeLaRequete />}
      proposer={({ proposition, graphique }, cout) =>
        proposition ? <Proposition proposition={proposition} graphique={graphique} cout={cout} /> : graphique ? <PropositionDeGraphique graphique={graphique} cout={cout} /> : null}
    />
  );
}
