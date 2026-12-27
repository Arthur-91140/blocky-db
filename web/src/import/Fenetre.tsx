/** Import d'un fichier : dépôt, réglage des colonnes, puis création de la base. */

import type { BaseImportee, Depot, Feuille, TableACreer } from '@blocky-db/serveur/api';
import { TYPES, convertir, nommerColonnes } from '@blocky-db/serveur/colonnes';
import type { TypeColonne } from '@blocky-db/serveur/colonnes';
import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { ErreurApi, demander, deposer } from '../api.ts';
import { Dialogue, PREMIER } from '../composants/Dialogue.tsx';
import { Champ, Faute, messageDeRefus } from '../comptes/Fenetres.tsx';
import { useBases } from '../etat/bases.ts';
import { useCompte } from '../etat/compte.ts';
import { enErreurApi } from '../etat/execution.ts';
import { nombre, textes, usePreferences, useTextes } from '../etat/preferences.ts';
import { useSources } from '../etat/sources.ts';
import { expliquer } from '../langue/erreurs.ts';

export const EXTENSIONS = ['.sqlite', '.sqlite3', '.db', '.db3', '.sql', '.csv', '.tsv', '.txt', '.xlsx'];

/** Dit ce qui a empêché l'import, avec la phrase du moteur quand elle aide. */
function raisonDe(e: ErreurApi): string {
  const t = textes();
  if (e.code === 'moteur_fichier') return { vide: t.erreurs.fichierVide, xlsx: t.erreurs.fichierExcel }[String(e.detail.complement)] ?? t.erreurs.fichier;
  if (e.code === 'moteur_memoire') return t.erreurs.importTrop;
  if (e.code === 'moteur_delai') return t.erreurs.importLong;
  if (e.code === 'moteur_taille') return e.detail.complement === 'colonnes' ? t.erreurs.fichierLarge : t.refus.trop_volumineux!;
  if (!e.code.startsWith('moteur_')) return messageDeRefus(e);
  const { titre, origine } = expliquer(e, { sql: '', dialecte: 'sqlite', schema: { dialecte: 'sqlite', tables: [] } });
  return origine && titre === t.erreurs.autre ? `${titre} ${origine}` : titre;
}

function Zone({ choisir }: { choisir: (f: File) => void }) {
  const t = useTextes().import;
  const { compte, profils } = useCompte();
  const champ = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false);
  const deposerIci = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSurvol(false);
    const f = e.dataTransfer.files[0];
    if (f) choisir(f);
  };
  return (
    <>
      <div
        className="depot"
        data-survol={survol}
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={deposerIci}
      >
        <p>
          {t.deposer}{' '}
          <button type="button" className="lien" {...PREMIER} onClick={() => champ.current?.click()}>{t.choisir}</button>
        </p>
        <input ref={champ} type="file" hidden accept={EXTENSIONS.join(',')} onChange={(e) => e.target.files?.[0] && choisir(e.target.files[0])} />
      </div>
      <p className="doux">{t.formats}</p>
      {compte && profils && <p className="doux">{t.taille(nombre(profils[compte.profil].octets / 1024 / 1024))}</p>}
    </>
  );
}

interface Reglage extends TableACreer {
  inclure: boolean;
}

/** Titres lus en première ligne, que le serveur les ait reconnus ou non. */
const teteDe = (f: Feuille) => (f.titres ? f.colonnes.map((c) => c.titre) : (f.apercu[0] ?? []).map((v) => String(v ?? '')));

function lignesDe(f: Feuille, titres: boolean): Feuille['apercu'] {
  if (titres === f.titres) return f.apercu;
  return titres ? f.apercu.slice(1) : [teteDe(f), ...f.apercu];
}

function Table({ feuille, reglage, seule, changer }: { feuille: Feuille; reglage: Reglage; seule: boolean; changer: (r: Reglage) => void }) {
  const t = useTextes().import;
  const langue = usePreferences((p) => p.langue);
  const { colonnes, titres, inclure } = reglage;
  const changerColonne = (k: number, c: Partial<Reglage['colonnes'][number]>) =>
    changer({ ...reglage, colonnes: colonnes.map((x, n) => (n === k ? { ...x, ...c } : x)) });
  const lignes = feuille.lignes + (titres === feuille.titres ? 0 : titres ? -1 : 1);
  return (
    <section className="feuille" data-inclure={inclure}>
      <div className="feuille-tete">
        {!seule && <input type="checkbox" checked={inclure} aria-label={t.inclure(feuille.origine)} onChange={(e) => changer({ ...reglage, inclure: e.target.checked })} />}
        <label>
          {t.table}
          <input className="champ" value={reglage.nom} required disabled={!inclure} maxLength={80} spellCheck={false} onChange={(e) => changer({ ...reglage, nom: e.target.value })} />
        </label>
        <span className="doux">{t.lignes(nombre(lignes), lignes)}</span>
        <label className="feuille-titres">
          <input
            type="checkbox" checked={titres} disabled={!inclure}
            onChange={(e) => {
              const noms = nommerColonnes(teteDe(feuille).map((v) => (e.target.checked ? v : '')), langue);
              changer({ ...reglage, titres: e.target.checked, colonnes: colonnes.map((c, k) => ({ ...c, nom: noms[k]! })) });
            }}
          />
          {t.titres}
        </label>
      </div>
      {inclure && (
        <div className="feuille-cadre">
          <table>
            <thead>
              <tr>
                {colonnes.map((c, k) => (
                  <th key={k} data-garder={c.garder}>
                    <div>
                      <input type="checkbox" checked={c.garder} aria-label={t.garder(c.nom)} title={t.garder(c.nom)} onChange={(e) => changerColonne(k, { garder: e.target.checked })} />
                      <input
                        className="champ" value={c.nom} aria-label={t.nomColonne} size={Math.max(8, Math.min(24, c.nom.length))} maxLength={80} required={c.garder} disabled={!c.garder}
                        spellCheck={false} onChange={(e) => changerColonne(k, { nom: e.target.value })}
                      />
                    </div>
                    <select value={c.type} aria-label={t.typeColonne} disabled={!c.garder} onChange={(e) => changerColonne(k, { type: e.target.value as TypeColonne })}>
                      {TYPES.map((x) => <option key={x} value={x}>{t.types[x]}</option>)}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lignesDe(feuille, titres).slice(0, 5).map((l, n) => (
                <tr key={n}>
                  {colonnes.map((c, k) => {
                    const v = convertir(l[k], c.type, feuille.virguleDecimale);
                    return <td key={k} data-garder={c.garder} data-numerique={typeof v === 'number'}>{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Colonnes({ depot, feuilles, nomFichier, fini, recommencer }: { depot: string; feuilles: Feuille[]; nomFichier: string; fini: (b: BaseImportee) => void; recommencer: () => void }) {
  const t = useTextes().import;
  const { cle, nom: nomOuverte } = useSources();
  const ouverte = cle.startsWith('base:') ? cle.slice(5) : null;
  const [reglages, setReglages] = useState<Reglage[]>(() =>
    feuilles.map((f) => ({ inclure: true, feuille: f.rang, nom: f.nom, titres: f.titres, colonnes: f.colonnes.map((c) => ({ nom: c.nom, type: c.type, garder: true })) })),
  );
  const [versOuverte, setVersOuverte] = useState(false);
  const [nom, setNom] = useState(nomFichier.replace(/\.[^.]+$/, ''));
  const [enCours, setEnCours] = useState(false);
  const [faute, setFaute] = useState<string | null>(null);
  const tables = reglages.filter((r) => r.inclure && r.colonnes.some((c) => c.garder)).map(({ inclure: _, ...r }) => r);

  const creer = async () => {
    setEnCours(true);
    setFaute(null);
    try {
      const vers = versOuverte && ouverte ? { base: ouverte } : { nom };
      fini((await demander<{ base: BaseImportee }>('POST', '/api/bases/tableaux', { depot, tables, ...vers })).base);
    } catch (e) {
      setFaute(raisonDe(enErreurApi(e)));
      setEnCours(false);
    }
  };
  return (
    <form
      className="formulaire"
      onSubmit={(e) => {
        e.preventDefault();
        void creer();
      }}
    >
      {feuilles.map((f, k) => (
        <Table key={f.rang} feuille={f} reglage={reglages[k]!} seule={feuilles.length === 1} changer={(r) => setReglages(reglages.map((x, n) => (n === k ? r : x)))} />
      ))}
      {ouverte && (
        <fieldset className="destinations">
          <legend>{t.vers}</legend>
          <label><input type="radio" checked={!versOuverte} onChange={() => setVersOuverte(false)} />{t.versNouvelle}</label>
          <label><input type="radio" checked={versOuverte} onChange={() => setVersOuverte(true)} />{t.versOuverte(nomOuverte)}</label>
        </fieldset>
      )}
      {!(versOuverte && ouverte) && <Champ nom={textes().bases.nom} valeur={nom} changer={setNom} />}
      <Faute>{faute}</Faute>
      <footer>
        <button type="button" className="bouton" onClick={recommencer}>{t.autre}</button>
        <button type="submit" className="bouton fort" disabled={enCours || tables.length === 0}>{enCours ? t.creation : versOuverte && ouverte ? t.ajouter : t.creer}</button>
      </footer>
    </form>
  );
}

type Etape = { genre: 'choix' } | { genre: 'envoi'; part: number } | { genre: 'colonnes'; depot: string; feuilles: Feuille[]; nom: string };

export function FenetreImport({ fichier }: { fichier?: File }) {
  const t = useTextes().import;
  const { ouvrir, annoncer } = useCompte();
  const [etape, setEtape] = useState<Etape>({ genre: 'choix' });
  const [faute, setFaute] = useState<string | null>(null);
  const arret = useRef(new AbortController());

  const finir = async (b: BaseImportee) => {
    ouvrir(null);
    annoncer(t.faite(b.nom));
    await Promise.all([useBases.getState().charger(), useSources.getState().choisir(`base:${b.id}`)]);
  };
  const envoyer = async (f: File) => {
    setFaute(null);
    arret.current = new AbortController();
    setEtape({ genre: 'envoi', part: 0 });
    try {
      const depot = await deposer<Depot>('/api/bases', f, (part) => setEtape({ genre: 'envoi', part }), arret.current.signal);
      if (depot.genre === 'base') await finir(depot.base);
      else setEtape({ genre: 'colonnes', depot: depot.depot, feuilles: depot.feuilles, nom: f.name });
    } catch (e) {
      setFaute(raisonDe(enErreurApi(e)));
      setEtape({ genre: 'choix' });
    }
  };

  useEffect(() => {
    if (fichier) void envoyer(fichier);
    return () => arret.current.abort();
    // Un fichier lâché sur la page part dès l'ouverture de la fenêtre, une seule fois
  }, [fichier]);

  return (
    <Dialogue titre={t.titre} large={etape.genre === 'colonnes'} fermer={() => useCompte.getState().fenetre?.genre === 'import' && ouvrir(null)}>
      {etape.genre === 'choix' && (
        <>
          <Zone choisir={(f) => void envoyer(f)} />
          <Faute>{faute}</Faute>
        </>
      )}
      {etape.genre === 'envoi' && (
        <div className="envoi" role="status">
          <progress max={1} value={etape.part} />
          <p className="doux">{etape.part < 1 ? t.envoi(nombre(etape.part, { style: 'percent' })) : t.lecture}</p>
        </div>
      )}
      {etape.genre === 'colonnes' && (
        <Colonnes key={etape.depot} depot={etape.depot} feuilles={etape.feuilles} nomFichier={etape.nom} fini={(b) => void finir(b)} recommencer={() => setEtape({ genre: 'choix' })} />
      )}
    </Dialogue>
  );
}
