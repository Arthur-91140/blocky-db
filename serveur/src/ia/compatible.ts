/**
 * Le format d'OpenAI, que Google, Mistral et beaucoup d'autres acceptent aussi.
 * Chacun s'en écarte un peu : les écarts connus sont réunis dans `PARTICULARITES`.
 */

import { Refus } from '../commun/refus.ts';
import { refusDuModele, refuser, reponseCoupee } from './refus.ts';
import { JETONS_MAX } from './types.ts';
import type { AccesIa, Appeler, Modele, NomFournisseur, Question, Reponse } from './types.ts';

interface ModeleDecrit {
  id: string;
  created?: number;
  capabilities?: { completion_chat?: boolean };
}

interface Particularites {
  adresse?: string;
  /** Rôle du message qui porte la consigne. */
  role: 'system' | 'developer';
  /** Champs propres à ce fournisseur. */
  champs: Record<string, unknown>;
  /** Écarte les modèles qui ne savent pas répondre par du texte. */
  convient: (m: ModeleDecrit) => boolean;
}

const PARTICULARITES: Record<Exclude<NomFournisseur, 'anthropic'>, Particularites> = {
  openai: {
    adresse: 'https://api.openai.com/v1',
    role: 'developer',
    // `store: false` : OpenAI ne garde pas l'échange, même si le compte le fait d'habitude
    champs: { max_completion_tokens: JETONS_MAX, store: false },
    convient: ({ id }) => /^(gpt-|chatgpt-|o\d)/.test(id) && !/audio|realtime|live|image|tts|transcribe|search|instruct|codex/.test(id),
  },
  google: {
    adresse: 'https://generativelanguage.googleapis.com/v1beta/openai',
    role: 'system',
    champs: {},
    convient: ({ id }) => /^gemini-/.test(id) && !/embedding|image|tts|audio|live/.test(id),
  },
  mistral: {
    adresse: 'https://api.mistral.ai/v1',
    role: 'system',
    champs: { max_tokens: JETONS_MAX },
    convient: (m) => m.capabilities?.completion_chat !== false,
  },
  autre: { role: 'system', champs: {}, convient: () => true },
};

/** Une adresse libre peut renvoyer n'importe quoi, sans fin. */
const POIDS_MAX = 4_000_000;

async function lireTexte(r: Response): Promise<string> {
  const morceaux: Uint8Array[] = [];
  let poids = 0;
  for await (const m of r.body ?? []) {
    poids += m.byteLength;
    if (poids > POIDS_MAX) throw new Error('réponse trop lourde');
    morceaux.push(m);
  }
  return Buffer.concat(morceaux).toString('utf8');
}

/** Les refus prennent plusieurs formes : `{ error: { message } }`, `{ message }`, `{ detail }`, ou une liste. */
function decrire(corps: unknown): { codes: string; message: string } {
  const c = (Array.isArray(corps) ? corps[0] : corps) as Record<string, unknown> | null;
  const e = (typeof c?.error === 'object' && c.error !== null ? c.error : c) as Record<string, unknown> | null;
  const message = [e?.message, c?.message, c?.error, c?.detail].find((x) => typeof x === 'string') ?? '';
  return { codes: [e?.code, e?.type, e?.status].filter((x) => typeof x === 'string').join(' '), message: message as string };
}

async function appel(acces: AccesIa, suite: string, corps: object | null, arret: AbortSignal, appeler: Appeler): Promise<unknown> {
  const { adresse = acces.adresse } = PARTICULARITES[acces.fournisseur as Exclude<NomFournisseur, 'anthropic'>];
  let statut: number;
  let texte: string;
  try {
    const r = await appeler(`${adresse}${suite}`, {
      method: corps ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${acces.cle}`, accept: 'application/json', ...(corps ? { 'content-type': 'application/json' } : {}) },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
      // Une redirection emporterait la clé ailleurs
      redirect: 'manual',
      signal: arret,
    });
    statut = r.status;
    texte = await lireTexte(r);
  } catch (e) {
    arret.throwIfAborted();
    if (e instanceof Refus) throw e;
    throw refuser({}, acces.cle);
  }
  let lu: unknown = null;
  try {
    lu = JSON.parse(texte);
  } catch {
    // Une page d'erreur en HTML, par exemple : seul le statut compte
  }
  if (statut < 200 || statut >= 300) throw refuser({ statut, ...decrire(lu) }, acces.cle);
  if (lu === null) throw new Refus(422, 'ia_format');
  return lu;
}

/** Le contenu est un texte, ou une liste de morceaux dont certains ne sont que la réflexion du modèle. */
function texteDe(contenu: unknown): string {
  if (typeof contenu === 'string') return contenu;
  if (!Array.isArray(contenu)) return '';
  return (contenu as { type?: string; text?: unknown }[]).map((m) => (m.type === 'text' && typeof m.text === 'string' ? m.text : '')).join('');
}

const compte = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

export async function demanderAuFormatOpenAI(acces: AccesIa, { modele, consigne, tours, arret }: Question, appeler: Appeler): Promise<Reponse> {
  const { role, champs } = PARTICULARITES[acces.fournisseur as Exclude<NomFournisseur, 'anthropic'>];
  const messages = [{ role, content: consigne }, ...tours.map((t) => ({ role: t.role, content: t.texte }))];
  const lu = (await appel(acces, '/chat/completions', { model: modele, messages, ...champs }, arret, appeler)) as {
    choices?: { message?: { content?: unknown; refusal?: string | null }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  };
  const choix = lu.choices?.[0];
  if (!choix?.message) throw new Refus(422, 'ia_format');
  if (choix.message.refusal || choix.finish_reason === 'content_filter') throw refusDuModele();
  if (choix.finish_reason === 'length' || choix.finish_reason === 'model_length') throw reponseCoupee();
  return { texte: texteDe(choix.message.content), lus: compte(lu.usage?.prompt_tokens), ecrits: compte(lu.usage?.completion_tokens) };
}

export async function modelesAuFormatOpenAI(acces: AccesIa, arret: AbortSignal, appeler: Appeler): Promise<Modele[]> {
  let lu: unknown;
  try {
    lu = await appel(acces, '/models', null, arret, appeler);
  } catch (e) {
    // Une adresse libre n'a pas toujours de liste : on écrira le nom du modèle à la main
    if (acces.fournisseur === 'autre' && e instanceof Refus && ['ia_modele_absent', 'ia_refusee', 'ia_format'].includes(e.code)) return [];
    throw e;
  }
  const liste = Array.isArray(lu) ? lu : (lu as { data?: unknown }).data;
  if (!Array.isArray(liste)) return [];
  const { convient } = PARTICULARITES[acces.fournisseur as Exclude<NomFournisseur, 'anthropic'>];
  const connus = (liste as ModeleDecrit[]).filter((m) => typeof m?.id === 'string').map((m) => ({ ...m, id: m.id.replace(/^models\//, '') }));
  const utiles = connus.filter(convient);
  const uniques = new Map((utiles.length ? utiles : connus).sort((a, b) => compte(b.created) - compte(a.created)).map((m) => [m.id, m]));
  return [...uniques.values()].map((m) => ({ id: m.id, nom: m.id }));
}
