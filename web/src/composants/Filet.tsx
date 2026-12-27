/** Rattrape les erreurs d'affichage : sans cela, React retire toute la page. */

import { Component } from 'react';
import type { FunctionComponent, ReactNode } from 'react';
import { enregistrerFichier } from '../api.ts';
import { repartirDeZero, toutesLesRequetes, useDocuments } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';

interface Props {
  children: ReactNode;
  /** Quand elle change, on retente : ce qui bloquait a peut-être disparu. */
  cle?: unknown;
  secours: (erreur: Error, reessayer: () => void) => ReactNode;
}

export class Filet extends Component<Props, { erreur: Error | null }> {
  override state = { erreur: null as Error | null };

  static getDerivedStateFromError(e: unknown) {
    return { erreur: e instanceof Error ? e : new Error(String(e)) };
  }

  override componentDidUpdate(avant: Props): void {
    if (this.state.erreur && avant.cle !== this.props.cle) this.setState({ erreur: null });
  }

  override render(): ReactNode {
    const { erreur } = this.state;
    return erreur ? this.props.secours(erreur, () => this.setState({ erreur: null })) : this.props.children;
  }
}

function Origine({ erreur }: { erreur: Error }) {
  const t = useTextes().erreurs;
  return (
    <details>
      <summary>{t.origine}</summary>
      <pre>{erreur.message}</pre>
    </details>
  );
}

function PannePanneau({ erreur, reessayer }: { erreur: Error; reessayer: () => void }) {
  const { panne: t, commun } = useTextes();
  return (
    <div className="faute" role="alert">
      <p className="faute-titre">{t.panneau}</p>
      <p>{t.panneauAide}</p>
      <Origine erreur={erreur} />
      <button type="button" className="bouton cadre" onClick={reessayer}>{commun.reessayer}</button>
    </div>
  );
}

/** Un panneau en panne n'emporte pas les autres. Il retente à chaque changement de la requête. */
export const protegerPanneau = (Vue: FunctionComponent): FunctionComponent =>
  function PanneauProtege() {
    const version = useDocuments((d) => d.version);
    return <Filet cle={version} secours={(erreur, reessayer) => <PannePanneau erreur={erreur} reessayer={reessayer} />}><Vue /></Filet>;
  };

/** Des boutons en panne disparaissent, le panneau reste. */
export const protegerActions = (Vue: FunctionComponent): FunctionComponent =>
  function ActionsProtegees() {
    const version = useDocuments((d) => d.version);
    return <Filet cle={version} secours={() => null}><Vue /></Filet>;
  };

const enregistrer = () => enregistrerFichier(toutesLesRequetes(), 'requetes.sql');

function PannePage({ erreur }: { erreur: Error }) {
  const { panne: t } = useTextes();
  const repartir = () => {
    enregistrer();
    repartirDeZero();
    // Le temps que le navigateur prenne le fichier
    setTimeout(() => location.assign('/'), 800);
  };
  return (
    <main className="panne" role="alert">
      <h1>{t.page}</h1>
      <p>{t.pageAide}</p>
      <div className="panne-gestes">
        <button type="button" className="bouton fort" onClick={() => location.reload()}>{t.recharger}</button>
        <button type="button" className="bouton cadre" onClick={enregistrer}>{t.enregistrer}</button>
      </div>
      <p className="doux">
        {t.sinon} <button type="button" className="lien" onClick={repartir}>{t.repartir}</button>
      </p>
      <Origine erreur={erreur} />
    </main>
  );
}

export const FiletDeLaPage = ({ children }: { children: ReactNode }) => <Filet secours={(erreur) => <PannePage erreur={erreur} />}>{children}</Filet>;
