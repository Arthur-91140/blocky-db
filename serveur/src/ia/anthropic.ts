/** Claude, par le paquet officiel d'Anthropic. */

import Anthropic from '@anthropic-ai/sdk';
import { refusDuModele, refuser, reponseCoupee } from './refus.ts';
import { JETONS_MAX } from './types.ts';
import type { AccesIa, Appeler, Modele, Question, Reponse } from './types.ts';

/** Rien ne doit venir de l'environnement du serveur : la clé est celle de l'utilisateur. */
const client = ({ cle }: AccesIa, appeler: Appeler) =>
  new Anthropic({ apiKey: cle, authToken: null, baseURL: 'https://api.anthropic.com', maxRetries: 1, fetch: appeler, logLevel: 'off' });

async function traduire<T>(cle: string, arret: AbortSignal, faire: () => Promise<T>): Promise<T> {
  try {
    return await faire();
  } catch (e) {
    arret.throwIfAborted();
    if (!(e instanceof Anthropic.APIError)) throw e;
    // Sans statut, le fournisseur n'a pas répondu : le message ne décrit que notre côté
    if (e.status === undefined) throw refuser({}, cle);
    const { error } = (e.error ?? {}) as { error?: { message?: string; details?: { error_code?: string } | null } };
    throw refuser({ statut: e.status, codes: `${e.type ?? ''} ${error?.details?.error_code ?? ''}`, message: error?.message ?? '' }, cle);
  }
}

export function demanderAAnthropic(acces: AccesIa, { modele, consigne, tours, arret }: Question, appeler: Appeler): Promise<Reponse> {
  return traduire(acces.cle, arret, async () => {
    const r = await client(acces, appeler).messages.create(
      {
        model: modele,
        max_tokens: JETONS_MAX,
        // La consigne porte la structure de la base : gardée en mémoire par Claude, elle coûte moins cher aux demandes suivantes
        system: [{ type: 'text', text: consigne, cache_control: { type: 'ephemeral' } }],
        messages: tours.map(({ role, texte }) => ({ role, content: texte })),
      },
      { signal: arret },
    );
    if (r.stop_reason === 'refusal') throw refusDuModele();
    if (r.stop_reason === 'max_tokens' || r.stop_reason === 'model_context_window_exceeded') throw reponseCoupee();
    const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = r.usage;
    return {
      texte: r.content.map((b) => (b.type === 'text' ? b.text : '')).join(''),
      lus: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0),
      ecrits: output_tokens,
    };
  });
}

export function modelesDAnthropic(acces: AccesIa, arret: AbortSignal, appeler: Appeler): Promise<Modele[]> {
  return traduire(acces.cle, arret, async () => {
    const { data } = await client(acces, appeler).models.list({ limit: 100 }, { signal: arret });
    return data.map((m) => ({ id: m.id, nom: m.display_name }));
  });
}
