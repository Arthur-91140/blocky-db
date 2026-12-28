/** Panneau de l'IA à côté d'un dashboard : la discussion, et les tuiles qu'elle propose. */

import type { Echange, TuileProposee, TuilesProposees } from '@blocky-db/serveur/api';
import { useMemo, useState } from 'react';
import { Croix } from '../composants/Icones.tsx';
import { Menu } from '../composants/Menu.tsx';
import type { Entree } from '../composants/Menu.tsx';
import { useBases } from '../etat/bases.ts';
import { useDashboards } from '../etat/dashboards.ts';
import { amorcer, niveauDe, useIa } from '../etat/ia.ts';
import { usePreferences, useTextes } from '../etat/preferences.ts';
import { DescriptionDuGraphique } from '../ia/GraphiquePropose.tsx';
import { Accueil, ActionsIa, DiscussionIa } from '../ia/Panneau.tsx';
import { useNomDeBase } from './Fenetres.tsx';
import { adopter, basePrincipale, enFaireUneNote, enPlace, sujetDuDashboard } from './assistant.ts';
import { Prose } from './Prose.tsx';

function UneTuile({ t, poser, enCours }: { t: TuileProposee; poser: (t: TuileProposee) => void; enCours: boolean }) {
  const textes = useTextes();
  const m = textes.ia;
  const ouvert = useDashboards((d) => d.ouvert)!;
  const ancienne = ouvert.tuiles.find((x) => x.id === t.remplace);
  return (
    <li className="ia-tuile">
      <header>
        <strong>{t.titre || textes.dashboards.genres[t.genre]}</strong>
        {enPlace(ouvert, t) ? <span className="doux">{m.tuileEnPlace}</span> : (
          <button type="button" className="bouton cadre" disabled={enCours || t.etat === 'refusee'} onClick={() => poser(t)}>{ancienne ? m.remplacerTuile : m.ajouterTuile}</button>
        )}
      </header>
      {ancienne && ancienne.titre !== t.titre && <p className="doux">{m.remplaceTuile(ancienne.titre || textes.dashboards.genres[ancienne.genre]!)}</p>}
      {t.erreur && <p className="formulaire-faute">{t.erreur}</p>}
      {t.genre === 'texte' && <Prose texte={t.texte ?? ''} />}
      {t.genre === 'tableau' && <p className="doux">{textes.dashboards.genres.tableau}</p>}
      {t.graphique && <DescriptionDuGraphique g={t.graphique} />}
      {t.sql && <details><summary className="doux">{m.voirSql}</summary><pre>{t.sql}</pre></details>}
    </li>
  );
}

function Tuiles({ source, proposees, cout }: { source: string; proposees: TuilesProposees; cout: string | null }) {
  const t = useTextes().ia;
  const ouvert = useDashboards((d) => d.ouvert)!;
  const [enCours, setEnCours] = useState(false);
  const poser = (choisies: readonly TuileProposee[]) => {
    setEnCours(true);
    void adopter(source, proposees, choisies).finally(() => setEnCours(false));
  };
  const reste = proposees.tuiles.filter((x) => x.etat !== 'refusee' && !enPlace(ouvert, x));
  return (
    <section className="ia-proposition" aria-label={t.proposition}>
      <ul>{proposees.tuiles.map((x, k) => <UneTuile key={k} t={x} enCours={enCours} poser={(y) => poser([y])} />)}</ul>
      {(reste.length > 1 || cout) && (
        <footer>
          {reste.length > 1 && <button type="button" className="bouton fort" disabled={enCours} onClick={() => poser(reste)}>{t.toutAjouter}</button>}
          {cout && <span className="doux ia-note">{cout}</span>}
        </footer>
      )}
    </section>
  );
}

export function PanneauIa() {
  const textes = useTextes();
  const t = textes.ia;
  const ouvert = useDashboards((d) => d.ouvert)!;
  const langue = usePreferences((p) => p.langue);
  const { bases, connexions } = useBases();
  const nommer = useNomDeBase();
  const [depart] = useState(() => basePrincipale(ouvert));
  const source = useDashboards((d) => d.baseIa) ?? depart;
  const sujet = useMemo(() => sujetDuDashboard(source, ouvert.id), [source, ouvert.id]);
  useIa((i) => i.niveaux);
  const vide = ouvert.tuiles.length === 0;
  const choix: Entree[] = [
    { genre: 'titre', texte: t.baseInterrogee },
    ...[`exemple:${langue}`, ...bases.map((b) => `base:${b.id}`), ...connexions.map((c) => `pg:${c.id}`)].map((s): Entree => ({ texte: nommer(s), choisie: s === source, faire: () => useDashboards.setState({ baseIa: s }) })),
  ];
  const proposer = ({ dashboard, texte, questions }: Echange, cout: string | null) => {
    if (dashboard) return <Tuiles source={source} proposees={dashboard} cout={cout} />;
    if (!texte || questions.length) return null;
    return (
      <p className="ia-suite">
        <button type="button" className="lien" onClick={() => enFaireUneNote(texte)}>{t.enNote}</button>
        {cout && <span className="doux ia-note">{cout}</span>}
      </p>
    );
  };
  return (
    <aside className="reglages-tuile panneau-ia" aria-label={textes.panneaux.ia}>
      <div className="reglages-tete">
        <b>{textes.panneaux.ia}</b>
        <span className="pousse" />
        <ActionsIa sujet={sujet} />
        <button type="button" className="bouton icone" aria-label={textes.commun.fermer} title={textes.commun.fermer} onClick={() => useDashboards.setState({ ia: false })}><Croix /></button>
      </div>
      <DiscussionIa
        sujet={sujet} source={source} base={nommer(source)} invite={t.inviteDashboard} proposer={proposer}
        avant={<Menu etiquette={`${t.baseInterrogee} : ${nommer(source)}`} entrees={choix}><span className="ia-modele">{nommer(source)}</span></Menu>}
        accueil={(
          <Accueil
            intro={t.accueil} part={t.partDashboard}
            departs={[
              ...(vide ? [{ nom: 'composer', faire: () => amorcer(t.amorceDashboard) }] : [{ nom: 'completer' }]), { nom: 'idees' },
              ...(vide ? [] : [{ nom: 'resumer', empeche: niveauDe(source) === 'resultats' ? undefined : t.resultatInterdit }]),
            ]}
          />
        )}
      />
    </aside>
  );
}
