/** Appels au serveur. */

import type { Refus } from '@blocky-db/serveur/api';

export class ErreurApi extends Error {
  readonly code: string;
  readonly detail: Record<string, unknown>;
  readonly statut: number;

  constructor(statut: number, { code, message, detail }: Refus) {
    super(message ?? code);
    this.name = 'ErreurApi';
    this.statut = statut;
    this.code = code;
    this.detail = detail;
  }
}

async function envoyer(methode: string, url: string, corps?: unknown, arret?: AbortSignal): Promise<Response> {
  const options: RequestInit = { method: methode, credentials: 'same-origin', ...(arret ? { signal: arret } : {}) };
  if (corps instanceof FormData) options.body = corps;
  else if (corps !== undefined) {
    options.body = JSON.stringify(corps);
    options.headers = { 'content-type': 'application/json' };
  }
  let reponse: Response;
  try {
    reponse = await fetch(url, options);
  } catch {
    throw new ErreurApi(0, { code: 'reseau', detail: {} });
  }
  if (reponse.ok) return reponse;
  const refus = await reponse.json().then((j: { erreur?: Refus }) => j.erreur, () => undefined);
  throw new ErreurApi(reponse.status, refus ?? { code: reponse.status >= 500 ? 'interne' : 'introuvable', detail: {} });
}

export async function demander<T>(methode: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, corps?: unknown, arret?: AbortSignal): Promise<T> {
  const r = await envoyer(methode, url, corps, arret);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

/** Enregistre un contenu dans un fichier choisi par le navigateur. */
export function enregistrerFichier(contenu: Blob | string, nom: string, type = 'text/plain;charset=utf-8'): void {
  const url = URL.createObjectURL(typeof contenu === 'string' ? new Blob([contenu], { type }) : contenu);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nom;
  lien.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Télécharge la réponse d'un appel, sous le nom donné par le serveur. */
export async function telecharger(url: string, corps?: unknown): Promise<Response> {
  const r = await envoyer(corps === undefined ? 'GET' : 'POST', url, corps);
  const nom = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1];
  enregistrerFichier(await r.blob(), nom ? decodeURIComponent(nom) : 'blocky-db');
  return r;
}

/** Envoie un fichier en rapportant l'avancement, de 0 à 1. `fetch` ne sait pas encore le faire. */
export function deposer<T>(url: string, fichier: File, avancer: (part: number) => void, arret: AbortSignal): Promise<T> {
  return new Promise((reussir, echouer) => {
    const demande = new XMLHttpRequest();
    demande.open('POST', url);
    demande.responseType = 'json';
    demande.upload.onprogress = (e) => e.lengthComputable && avancer(e.loaded / e.total);
    demande.onerror = () => echouer(new ErreurApi(0, { code: 'reseau', detail: {} }));
    demande.onload = () => {
      const corps = demande.response as (T & { erreur?: Refus }) | null;
      if (demande.status < 300 && corps) reussir(corps);
      // Un mandataire peut refuser un envoi trop lourd avant notre serveur
      else echouer(new ErreurApi(demande.status, corps?.erreur ?? { code: demande.status === 413 ? 'trop_volumineux' : 'interne', detail: {} }));
    };
    arret.addEventListener('abort', () => demande.abort());
    const formulaire = new FormData();
    formulaire.set('fichier', fichier);
    demande.send(formulaire);
  });
}
