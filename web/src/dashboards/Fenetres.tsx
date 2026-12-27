/** Fenêtres d'un dashboard : ajouter une tuile, régler une variable, supprimer. */

import { NOM_VARIABLE, garderLesColonnes, proposer } from '@blocky-db/graphiques';
import type { Dashboard, Variable } from '@blocky-db/graphiques';
import { variablesDe } from '@blocky-db/sql';
import { useState } from 'react';
import { Faute, useEnvoi } from '../comptes/Fenetres.tsx';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { useBases } from '../etat/bases.ts';
import { ajouterUneTuile, creerUnDashboard, ouvrirLeDashboard, poserLaVariable, retirerLaVariable, supprimer, useDashboards } from '../etat/dashboards.ts';
import { requetesParBase } from '../etat/documents.ts';
import { useTextes } from '../etat/preferences.ts';
import { aller } from '../etat/route.ts';
import { Case, Choix, Texte } from '../graphiques/Formulaire.tsx';
import { instructionRelancable } from '../graphiques/terrain.ts';
import { EXEMPLE } from './exemples.ts';
import { connue, relier, sourcesDe } from './fichier.ts';
import { reconnaitre, requeteDe } from './terrain.ts';

/** Nom d'une base, tel que le compte le connaît. */
export function useNomDeBase(): (cle: string) => string {
  const t = useTextes();
  const { bases, connexions } = useBases();
  return (cle) => {
    const [genre, id] = cle.split(':');
    if (genre === 'exemple') return t.entete.exemple;
    return (genre === 'base' ? bases.find((b) => b.id === id)?.nom : connexions.find((c) => c.id === id)?.nom) ?? t.dashboards.baseInconnue;
  };
}

/** Choisir, parmi ses requêtes, celle que la nouvelle tuile montrera. */
export function ChoisirUneRequete({ genre, fermer }: { genre: 'graphique' | 'tableau'; fermer: () => void }) {
  const textes = useTextes();
  const t = textes.dashboards;
  const nommer = useNomDeBase();
  const valeurs = useDashboards((d) => d.valeurs);
  const [filtre, setFiltre] = useState('');
  const { enCours, faute, setFaute, envoyer } = useEnvoi();
  const bases = requetesParBase().map((b) => ({ ...b, onglets: b.onglets.filter((o) => `${o.nom} ${o.sql}`.toLowerCase().includes(filtre.trim().toLowerCase())) })).filter((b) => b.onglets.length);
  const prendre = (source: string, dialecte: 'sqlite' | 'postgres', nom: string, texte: string) => envoyer(async () => {
    const sql = instructionRelancable(texte, dialecte, 0);
    const prete = requeteDe({ id: '', genre, titre: '', place: { x: 0, y: 0, l: 1, h: 1 }, source, dialecte, sql: sql ?? '' }, valeurs);
    if (!sql || !prete) return setFaute(t.pasRelancable);
    const { colonnes, lu } = await reconnaitre(source, prete, crypto.randomUUID());
    const [graphique] = proposer(lu, colonnes);
    if (genre === 'graphique' && !graphique) return setFaute(t.rienADessiner);
    ajouterUneTuile({ genre, titre: nom || t.genres[genre]!, source, dialecte, sql, colonnes: garderLesColonnes(colonnes), ...(genre === 'graphique' ? { graphique: graphique! } : {}) });
    useDashboards.setState({ reglee: useDashboards.getState().ouvert?.tuiles.at(-1)?.id ?? null });
    fermer();
  })();
  return (
    <Dialogue titre={genre === 'graphique' ? t.ajouterGraphique : t.ajouterTableau} fermer={fermer} large>
      <p className="doux">{t.choisirRequete}</p>
      <input className="champ" type="search" value={filtre} placeholder={t.chercher} aria-label={t.chercher} onChange={(e) => setFiltre(e.target.value)} {...PREMIER} />
      <Faute>{faute}</Faute>
      <div className="requetes-choix">
        {bases.map((b) => (
          <section key={b.cle}>
            <h3>{nommer(b.cle)}</h3>
            <ul>
              {b.onglets.map((o) => (
                <li key={o.id}>
                  <button type="button" disabled={enCours} onClick={() => void prendre(b.cle, b.dialecte, o.nom, o.sql)}>
                    <b>{o.nom || textes.onglets.sansTitre}</b>
                    <small className="doux">{o.sql.replace(/\s+/g, ' ').trim().slice(0, 140)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {bases.length === 0 && <p className="doux">{t.aucuneRequete}</p>}
      </div>
      <footer>
        <button type="button" className="bouton cadre" onClick={() => { fermer(); aller({ page: 'editeur' }); }}>{t.ecrireRequete}</button>
      </footer>
    </Dialogue>
  );
}

/** Créer une variable, ou en changer les réglages. */
export function ReglerUneVariable({ variable, fermer }: { variable: Variable | null; fermer: () => void }) {
  const textes = useTextes();
  const t = textes.dashboards;
  const { ouvert } = useDashboards();
  // Les variables déjà écrites dans une requête, mais qu'on n'a pas encore réglées
  const citees = [...new Set((ouvert?.tuiles ?? []).flatMap((x) => (x.sql && x.dialecte ? variablesDe(x.sql, x.dialecte) : [])))].filter((n) => !ouvert?.variables.some((v) => v.nom === n));
  const [v, setV] = useState<Variable>(variable ?? { nom: citees[0] ?? '', libelle: '', genre: 'texte', defaut: [] });
  const premiere = ouvert?.tuiles.find((x) => x.source && x.dialecte);
  const pris = ouvert?.variables.some((x) => x.nom === v.nom && x.nom !== variable?.nom) ?? false;
  const valable = NOM_VARIABLE.test(v.nom) && !pris && (v.genre !== 'liste' || !!v.choix?.sql.trim());
  const nommer = useNomDeBase();
  const nom = v.nom || t.nomVariableExemple;
  const sources = [...new Map((ouvert?.tuiles ?? []).filter((x) => x.source && x.dialecte).map((x) => [x.source!, x.dialecte!])).entries()];
  const valider = () => {
    poserLaVariable(variable?.nom ?? null, { ...v, libelle: v.libelle || v.nom });
    fermer();
  };
  return (
    <Dialogue titre={variable ? t.reglerVariable : t.nouvelleVariable} fermer={fermer}>
      <p className="doux">{t.variableAide(nom)}</p>
      <code className="variable-modele">{v.plusieurs ? `(:${nom} IS NULL OR ${t.colonne} IN (:${nom}))` : `(:${nom} IS NULL OR ${t.colonne} = :${nom})`}</code>
      <div className="volet-groupe">
        <Texte nom={t.nomVariable} valeur={v.nom} max={40} changer={(x) => setV({ ...v, nom: x.replace(/^:/, '') })} />
        <Texte nom={t.libelle} valeur={v.libelle} invite={v.nom} max={80} changer={(libelle) => setV({ ...v, libelle })} />
        <Choix
          nom={t.genre} valeur={v.genre} choix={(['texte', 'nombre', 'date', 'liste'] as const).map((g) => [g, t.genresVariable[g]] as const)}
          changer={(genre) => setV({ ...v, genre, defaut: [], ...(genre === 'liste' && !v.choix ? { choix: { source: premiere?.source ?? 'exemple:fr', dialecte: premiere?.dialecte ?? 'sqlite', sql: '' } } : {}) })}
        />
        {v.genre === 'liste' && v.choix && (
          <>
            {sources.length > 1 && <Choix nom={t.base} valeur={v.choix.source} choix={sources.map(([s]) => [s, nommer(s)] as const)} changer={(source) => setV({ ...v, choix: { ...v.choix!, source, dialecte: new Map(sources).get(source)! } })} />}
            <label className="variable-sql">
              <span className="doux">{t.requeteDesChoix}</span>
              <textarea className="champ" rows={3} spellCheck={false} value={v.choix.sql} placeholder="SELECT DISTINCT pays FROM joueurs ORDER BY pays" onChange={(e) => setV({ ...v, choix: { ...v.choix!, sql: e.target.value } })} />
            </label>
            <Case nom={t.plusieurs} valeur={v.plusieurs ?? false} changer={(plusieurs) => setV({ ...v, plusieurs })} />
          </>
        )}
        <Texte nom={t.auDepart} valeur={v.defaut.map(String).join(', ')} invite={t.tous} changer={(x) => setV({ ...v, defaut: x.split(',').map((y) => y.trim()).filter(Boolean).map((y) => (v.genre === 'nombre' && Number.isFinite(Number(y)) ? Number(y) : y)).slice(0, v.plusieurs ? 200 : 1) })} />
      </div>
      {pris && <Faute>{t.nomPris}</Faute>}
      <footer>
        {variable && <button type="button" className="bouton" onClick={() => { retirerLaVariable(variable.nom); fermer(); }}>{t.retirer}</button>}
        <button type="button" className="bouton fort" disabled={!valable} onClick={valider}>{textes.commun.enregistrer}</button>
      </footer>
    </Dialogue>
  );
}

export function SupprimerLeDashboard({ id, nom, fermer }: { id: string; nom: string; fermer: () => void }) {
  const t = useTextes();
  const { enCours, faute, envoyer } = useEnvoi();
  // L'exemple ne disparaît pas : il redevient ce qu'il était
  const exemple = id === EXEMPLE;
  const partir = envoyer(async () => {
    await supprimer(id);
    fermer();
    if (exemple) await ouvrirLeDashboard(id);
    else aller({ page: 'dashboards', id: null });
  });
  return (
    <Dialogue titre={exemple ? t.dashboards.exempleANeufTitre : t.dashboards.supprimerTitre(nom)} fermer={fermer}>
      <p>{exemple ? t.dashboards.exempleANeufAide : t.dashboards.supprimerAide}</p>
      <Faute>{faute}</Faute>
      <footer>
        <button type="button" className="bouton" {...PREMIER} onClick={fermer}>{t.commun.annuler}</button>
        <button type="button" className="bouton danger-bouton" disabled={enCours} onClick={() => void partir()}>{exemple ? t.dashboards.remettre : t.commun.supprimer}</button>
      </footer>
    </Dialogue>
  );
}

/** Un fichier venu d'un autre compte cite des bases qu'on n'a pas : on choisit les siennes à la place. */
export function RelierLesBases({ d, fermer }: { d: Dashboard; fermer: () => void }) {
  const t = useTextes().dashboards;
  const { bases, connexions } = useBases();
  const inconnues = sourcesDe(d).filter((s) => !connue(s.source));
  const [vers, setVers] = useState<Record<string, string>>({});
  const { enCours, faute, envoyer } = useEnvoi();
  const nommer = useNomDeBase();
  const choix = (dialecte: 'sqlite' | 'postgres') => (dialecte === 'postgres' ? connexions.map((c) => `pg:${c.id}`) : ['exemple:fr', 'exemple:en', ...bases.map((b) => `base:${b.id}`)]);
  const importer = envoyer(async () => {
    const id = await creerUnDashboard(d.nom, relier(d, vers));
    fermer();
    aller({ page: 'dashboards', id });
  });
  return (
    <Dialogue titre={t.relierTitre} fermer={fermer}>
      <p className="doux">{t.relierAide}</p>
      <div className="volet-groupe">
        {inconnues.map(({ source, dialecte }, k) => (
          <Choix
            key={source} nom={`${t.base} ${k + 1}`} valeur={vers[source] ?? ''}
            choix={[['', t.sansChange], ...choix(dialecte).map((s) => [s, s.startsWith('exemple:') ? `${nommer(s)} (${s.slice(-2)})` : nommer(s)] as const)]} changer={(s) => setVers({ ...vers, [source]: s })}
          />
        ))}
      </div>
      <Faute>{faute}</Faute>
      <footer><button type="button" className="bouton fort" disabled={enCours} onClick={() => void importer()}>{t.relier}</button></footer>
    </Dialogue>
  );
}
