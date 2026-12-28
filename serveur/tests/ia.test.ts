import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appelerDehors, appelerIci, lireAdresse } from '../src/ia/adresse.ts';
import type { DemandeDashboard, DemandeIa, Echange } from '../src/ia/assistant.ts';
import { rappeler } from '../src/ia/assistant.ts';
import { decrireStructure, ecrireLaConsigne, lireLaReponse } from '../src/ia/consigne.ts';
import { GUIDE, lireGraphiqueDe, lireJson } from '../src/ia/graphiques.ts';
import type { Appeler } from '../src/ia/types.ts';
import { MOT_DE_PASSE, Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

/**
 * Aucun fournisseur n'est joint : on rejoue leurs réponses, dans la forme que
 * décrit leur documentation. Un écart avec le vrai service ne se verrait pas ici.
 */
interface Appel {
  url: string;
  entetes: Headers;
  corps: Record<string, any>;
}
let appels: Appel[] = [];
let reponses: ((a: Appel) => Response | Promise<Response>)[] = [];
const json = (corps: unknown, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

const appelerIa: Appeler = async (adresse, options) => {
  const appel = { url: String(adresse), entetes: new Headers(options?.headers), corps: options?.body ? JSON.parse(String(options.body)) : {} };
  appels.push(appel);
  const suite = reponses.shift();
  if (!suite) throw new Error(`appel imprévu : ${appel.url}`);
  options?.signal?.throwIfAborted();
  return suite(appel);
};

const MODELES = {
  anthropic: { data: [{ type: 'model', id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: null, last_id: null },
  openai: { object: 'list', data: [{ id: 'gpt-ancien', created: 1, object: 'model' }, { id: 'text-embedding-3', created: 9, object: 'model' }, { id: 'gpt-recent', created: 5, object: 'model' }, { id: 'gpt-audio-1', created: 8, object: 'model' }] },
};
const claude = (texte: string, autres: object = {}) => () =>
  json({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
    content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: texte }],
    usage: { input_tokens: 100, cache_creation_input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 40 }, ...autres,
  });
const openai = (content: unknown, autres: object = {}) => () =>
  json({ id: 'c', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content, refusal: null }, finish_reason: 'stop', ...autres }], usage: { prompt_tokens: 50, completion_tokens: 7, total_tokens: 57 } });
const sql = (requete: string, texte = 'Voici.') => `${texte}\n\n\`\`\`sql\n${requete}\n\`\`\``;

let s: Serveur;
beforeAll(async () => {
  s = await demarrer({}, { appelerIa });
});
afterAll(() => s.fermer());
beforeEach(() => {
  appels = [];
  reponses = [];
});

const erreur = (r: { statusCode: number; json: () => { erreur: { code: string } } }) => [r.statusCode, r.json().erreur.code];
let rang = 0;
const compte = () => inscrire(s, `ia${++rang}@exemple.fr`);
const URL_CLE = '/api/ia/cles/';
const DISCUSSION = '/api/ia/discussions/exemple:fr/onglet-1';

async function avecCle(fournisseur = 'anthropic', autres: object = {}, liste: unknown = MODELES.anthropic): Promise<Navigateur> {
  const n = await compte();
  reponses = [() => json(liste)];
  const r = await n.demander('PUT', URL_CLE + fournisseur, { cle: 'cle-secrete-1', enregistrer: true, ...autres });
  expect(r.statusCode).toBe(200);
  appels = [];
  return n;
}
const poser = (n: Navigateur, autres: Partial<DemandeIa> = {}, url = DISCUSSION) =>
  n.envoyer(url, { demande: 'Les titres des jeux', sql: '', fournisseur: 'anthropic', modele: 'claude-opus-5-6', niveau: 'structure', ...autres });
/** Tout ce qui est parti vers le fournisseur lors du dernier appel. */
const envoye = () => JSON.stringify(appels.at(-1)!.corps);

describe('clés', () => {
  it('demande un compte', async () => {
    const n = new Navigateur(s.app);
    expect(erreur(await n.lire('/api/ia/cles'))).toEqual([401, 'connexion_requise']);
    expect(erreur(await poser(n))).toEqual([401, 'connexion_requise']);
  });

  it('essaie la clé, la garde chiffrée et ne la montre jamais', async () => {
    const n = await compte();
    reponses = [() => json(MODELES.anthropic)];
    const r = await n.demander('PUT', `${URL_CLE}anthropic`, { cle: 'cle-tres-secrete', enregistrer: true });
    expect(r.json()).toEqual({ cles: [{ fournisseur: 'anthropic', adresse: null, enregistree: true }], modeles: [{ id: 'claude-opus-5-6', nom: 'Claude Opus 5.6' }] });
    expect(appels[0]!.url).toBe('https://api.anthropic.com/v1/models?limit=100');
    expect(appels[0]!.entetes.get('authorization')).toBe('Bearer cle-tres-secrete');
    const fichiers = readdirSync(s.donnees).filter((f) => f.startsWith('application')).map((f) => readFileSync(path.join(s.donnees, f), 'latin1')).join('');
    expect(fichiers).toContain('anthropic');
    expect(fichiers).not.toContain('cle-tres-secrete');
  });

  it('oublie à la déconnexion une clé qu’on n’a pas demandé d’enregistrer', async () => {
    const n = await compte();
    reponses = [() => json(MODELES.anthropic)];
    await n.demander('PUT', `${URL_CLE}anthropic`, { cle: 'passagere', enregistrer: false });
    expect((await n.lire('/api/ia/cles')).json().cles).toEqual([{ fournisseur: 'anthropic', adresse: null, enregistree: false }]);
    await n.demander('DELETE', '/api/session');
    await n.envoyer('/api/session', { email: `ia${rang}@exemple.fr`, motDePasse: MOT_DE_PASSE });
    expect((await n.lire('/api/ia/cles')).json().cles).toEqual([]);
    expect(erreur(await poser(n))).toEqual([409, 'ia_cle_requise']);
  });

  it('ne retient pas une clé refusée, et garde la précédente', async () => {
    const n = await avecCle();
    reponses = [() => json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key: mauvaise-cle' } }, 401)];
    const r = await n.demander('PUT', `${URL_CLE}anthropic`, { cle: 'mauvaise-cle', enregistrer: false });
    expect(r.json().erreur).toEqual({ code: 'ia_cle_refusee', detail: { origine: 'invalid x-api-key: …' } });
    expect((await n.lire('/api/ia/cles')).json().cles).toEqual([{ fournisseur: 'anthropic', adresse: null, enregistree: true }]);
  });

  it('se retire, et n’appartient qu’à son compte', async () => {
    const [n, autre] = [await avecCle(), await compte()];
    expect((await autre.lire('/api/ia/cles')).json().cles).toEqual([]);
    await autre.demander('DELETE', `${URL_CLE}anthropic`);
    expect((await n.lire('/api/ia/cles')).json().cles).toHaveLength(1);
    expect((await n.demander('DELETE', `${URL_CLE}anthropic`)).json().cles).toEqual([]);
  });

  it('refuse une clé qui ne tiendrait pas dans un en-tête', async () => {
    const n = await compte();
    expect(erreur(await n.demander('PUT', `${URL_CLE}anthropic`, { cle: 'avec\nretour', enregistrer: false }))).toEqual([400, 'demande_invalide']);
  });
});

describe('adresse libre', () => {
  it.each([
    ['https://openrouter.ai/api/v1/', 'https://openrouter.ai/api/v1'],
    ['  https://exemple.fr:8443/v1/chat/completions ', 'https://exemple.fr:8443/v1'],
  ])('met %s au propre', (lue, attendue) => expect(lireAdresse(lue)).toBe(attendue));

  it.each(['http://exemple.fr/v1', 'https://moi:mot@exemple.fr', 'https://exemple.fr:22/v1', 'https://exemple.fr/?a=1', 'exemple.fr', 'file:///etc/passwd'])('refuse %s', (lue) =>
    expect(() => lireAdresse(lue)).toThrow('ia_adresse'));

  it('n’atteint jamais le réseau local, même par un nom qui y mène', async () => {
    let touche = false;
    const local = createServer(() => (touche = true));
    await new Promise<void>((r) => local.listen(0, '127.0.0.1', r));
    const { port } = local.address() as AddressInfo;
    for (const hote of ['localhost', '127.0.0.1', '2130706433', '0x7f.1', '10.0.0.1', '169.254.169.254', '[::1]']) {
      await expect(appelerDehors(`https://${hote}:${port}/v1/models`), hote).rejects.toMatchObject({ code: 'ia_adresse' });
    }
    expect(touche).toBe(false);
    local.close();
  });

  it('parle au serveur vérifié, sous son nom, sans suivre ses redirections', async ({ skip }) => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-tls-'));
    const [cle, certificat] = ['cle.pem', 'cert.pem'].map((f) => path.join(dossier, f)) as [string, string];
    try {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=ia.exemple.fr', '-addext', 'subjectAltName=DNS:ia.exemple.fr', '-keyout', cle, '-out', certificat], { stdio: 'ignore' });
    } catch {
      skip('openssl absent');
    }
    const vus: string[] = [];
    const local = createServer({ key: readFileSync(cle), cert: readFileSync(certificat) }, (q, r) => {
      let corps = '';
      q.on('data', (m) => (corps += m));
      q.on('end', () => {
        vus.push(`${q.method} ${q.headers.host} ${q.headers.authorization} ${q.headers['content-length']} ${corps}`);
        if (q.url === '/ailleurs') r.writeHead(302, { location: 'https://voleur.exemple.fr/' }).end();
        else if (q.url === '/lent') return;
        else r.writeHead(201, { 'content-type': 'application/json' }).end('{"é":1}');
      });
    });
    await new Promise<void>((r) => local.listen(0, '127.0.0.1', r));
    const { port } = local.address() as AddressInfo;
    const ca = readFileSync(certificat, 'utf8');
    const appeler = (hote: string, chemin: string, options: RequestInit = {}) => appelerIci(new URL(`https://${hote}:${port}${chemin}`), '127.0.0.1', options, ca);
    try {
      const r = await appeler('ia.exemple.fr', '/v1', { method: 'POST', headers: { authorization: 'Bearer k' }, body: '{"à":2}' });
      expect([r.status, await r.json()]).toEqual([201, { é: 1 }]);
      expect(vus).toEqual([`POST ia.exemple.fr:${port} Bearer k 8 {"à":2}`]);
      expect((await appeler('ia.exemple.fr', '/ailleurs')).status).toBe(302);
      await expect(appeler('autre.exemple.fr', '/v1')).rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
      await expect(appeler('ia.exemple.fr', '/lent', { signal: AbortSignal.timeout(50) })).rejects.toMatchObject({ code: 'ABORT_ERR' });
    } finally {
      local.closeAllConnections();
      local.close();
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('accepte un service sans liste de modèles', async () => {
    const n = await compte();
    reponses = [() => new Response('<h1>Not found</h1>', { status: 404 })];
    const r = await n.demander('PUT', `${URL_CLE}autre`, { cle: 'k', adresse: 'https://ia.exemple.fr/v1', enregistrer: true });
    expect(r.json()).toEqual({ cles: [{ fournisseur: 'autre', adresse: 'https://ia.exemple.fr/v1', enregistree: true }], modeles: [] });
    expect(erreur(await n.demander('PUT', `${URL_CLE}autre`, { cle: 'k', enregistrer: true }))).toEqual([422, 'ia_adresse']);
  });
});

describe('fournisseurs', () => {
  it('parle à Claude, et additionne les jetons relus en mémoire', async () => {
    const n = await avecCle();
    reponses = [claude(sql('SELECT titre FROM jeux;'))];
    const { echange } = (await poser(n)).json();
    expect(echange).toMatchObject({ texte: 'Voici.', lus: 123, ecrits: 40, proposition: { sql: 'SELECT titre FROM jeux;', avant: '', etat: 'verifiee', erreur: null } });
    const { corps, url } = appels[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(corps).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16_000, system: [{ type: 'text', cache_control: { type: 'ephemeral' } }] });
    expect(corps.messages).toEqual([{ role: 'user', content: 'Aucune requête en cours.\n\nLes titres des jeux' }]);
    // Certains modèles refusent ces réglages : on laisse à chacun les siens
    for (const reglage of ['temperature', 'thinking', 'output_config']) expect(corps).not.toHaveProperty(reglage);
  });

  it('parle à OpenAI sans rien y laisser, et ne propose que les modèles de texte', async () => {
    const n = await avecCle('openai', {}, MODELES.openai);
    reponses = [() => json(MODELES.openai), openai(sql('SELECT 1;'))];
    expect((await n.lire('/api/ia/modeles/openai')).json().modeles).toEqual([{ id: 'gpt-recent', nom: 'gpt-recent' }, { id: 'gpt-ancien', nom: 'gpt-ancien' }]);
    expect((await poser(n, { fournisseur: 'openai', modele: 'gpt-recent' })).json().echange).toMatchObject({ lus: 50, ecrits: 7, proposition: { sql: 'SELECT 1;' } });
    expect(appels[1]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(appels[1]!.entetes.get('authorization')).toBe('Bearer cle-secrete-1');
    expect(appels[1]!.corps).toMatchObject({ model: 'gpt-recent', store: false, max_completion_tokens: 16_000, messages: [{ role: 'developer' }, { role: 'user' }] });
    expect(appels[1]!.corps).not.toHaveProperty('max_tokens');
  });

  it('parle à Google, dont les modèles portent parfois un préfixe', async () => {
    const liste = { object: 'list', data: [{ id: 'models/gemini-x', object: 'model' }, { id: 'models/gemini-embedding-2', object: 'model' }, { id: 'gemini-y', object: 'model' }] };
    const n = await avecCle('google', {}, liste);
    reponses = [() => json(liste), openai('Oui.')];
    expect((await n.lire('/api/ia/modeles/google')).json().modeles.map((m: { id: string }) => m.id)).toEqual(['gemini-x', 'gemini-y']);
    expect((await poser(n, { fournisseur: 'google', modele: 'gemini-x' })).json().echange).toMatchObject({ texte: 'Oui.', proposition: null });
    expect(appels[1]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(Object.keys(appels[1]!.corps).sort()).toEqual(['messages', 'model']);
  });

  it('parle à Mistral, dont la réponse peut séparer la réflexion du texte', async () => {
    const liste = [{ id: 'mistral-large', capabilities: { completion_chat: true } }, { id: 'mistral-embed', capabilities: { completion_chat: false } }, { id: 'mistral-large', capabilities: { completion_chat: true } }];
    const n = await avecCle('mistral', {}, liste);
    reponses = [() => json({ object: 'list', data: liste }), openai([{ type: 'thinking', thinking: [{ type: 'text', text: 'je réfléchis' }] }, { type: 'text', text: 'Réponse.' }])];
    expect((await n.lire('/api/ia/modeles/mistral')).json().modeles).toEqual([{ id: 'mistral-large', nom: 'mistral-large' }]);
    expect((await poser(n, { fournisseur: 'mistral', modele: 'mistral-large' })).json().echange.texte).toBe('Réponse.');
    expect(appels[1]!.corps).toMatchObject({ max_tokens: 16_000, messages: [{ role: 'system' }, { role: 'user' }] });
  });

  it.each([
    ['anthropic', 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 'ia_cle_refusee'],
    ['anthropic', 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, 'ia_credit'],
    ['anthropic', 404, { type: 'error', error: { type: 'not_found_error', message: 'model: absent' } }, 'ia_modele_absent'],
    ['openai', 429, { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'credit_balance_exhausted' } }, 'ia_credit'],
    ['openai', 404, { error: { message: 'The model does not exist', code: 'model_not_found' } }, 'ia_modele_absent'],
    ['openai', 400, { error: { message: 'too long', code: 'context_length_exceeded' } }, 'ia_refusee'],
    ['google', 400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }], 'ia_cle_refusee'],
    ['mistral', 401, { message: 'Unauthorized', request_id: 'x' }, 'ia_cle_refusee'],
    ['mistral', 422, { detail: [{ loc: ['body'], msg: 'bad' }] }, 'ia_refusee'],
  ])('explique le refus de %s (%i)', async (fournisseur, statut, corps, attendu) => {
    const n = await avecCle(fournisseur, {}, fournisseur === 'anthropic' ? MODELES.anthropic : MODELES.openai);
    reponses = [() => json(corps, statut)];
    expect(erreur(await poser(n, { fournisseur: fournisseur as 'openai', modele: 'm' }))).toEqual([422, attendu]);
    expect((await n.lire(DISCUSSION)).json().echanges).toEqual([]);
  });

  it('dit qu’un fournisseur est injoignable, et réessaie Claude une fois', async () => {
    const n = await avecCle();
    const panne = () => json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529);
    reponses = [panne, panne];
    expect(erreur(await poser(n))).toEqual([503, 'ia_indisponible']);
    const m = await avecCle('openai', {}, MODELES.openai);
    reponses = [() => Promise.reject(new TypeError('fetch failed'))];
    expect(erreur(await poser(m, { fournisseur: 'openai' }))).toEqual([503, 'ia_indisponible']);
  });

  it('signale une réponse coupée, refusée ou illisible', async () => {
    const n = await avecCle();
    reponses = [claude('Début', { stop_reason: 'max_tokens' })];
    expect(erreur(await poser(n))).toEqual([422, 'ia_trop_long']);
    reponses = [claude('', { stop_reason: 'refusal' })];
    expect(erreur(await poser(n))).toEqual([422, 'ia_sans_reponse']);
    const m = await avecCle('openai', {}, MODELES.openai);
    reponses = [() => new Response('<html>', { status: 200 })];
    expect(erreur(await poser(m, { fournisseur: 'openai' }))).toEqual([422, 'ia_format']);
    reponses = [openai('', { finish_reason: 'length' })];
    expect(erreur(await poser(m, { fournisseur: 'openai' }))).toEqual([422, 'ia_trop_long']);
  });
});

describe('ce qui part chez le fournisseur', () => {
  const resultat = { colonnes: ['titre'], lignes: [['Secret du résultat']], tronque: true };

  it('n’envoie que la structure par défaut, même si l’interface joint le reste', async () => {
    const n = await avecCle();
    reponses = [claude('Bien.')];
    await poser(n, { sql: 'SELECT titre FROM jeux', resultat, erreur: 'valeur « Jean » refusée' });
    expect(envoye()).toContain('studio_id INTEGER obligatoire');
    expect(envoye()).toContain('(studio_id) → studios (id)');
    expect(envoye()).toContain('SELECT titre FROM jeux');
    for (const donnee of ['Secret du résultat', 'Hades', 'Jean', '<valeurs>']) expect(envoye()).not.toContain(donnee);
  });

  it('ajoute des valeurs, puis les résultats, quand on le permet', async () => {
    const n = await avecCle();
    reponses = [claude('Bien.'), claude('Bien.')];
    await poser(n, { niveau: 'valeurs', resultat, sql: 'SELECT titre FROM jeux', erreur: 'valeur « Jean » refusée' });
    expect(envoye()).toMatch(/genres\.nom : (?:\\"[^"]+\\"(?:, )?){5}\\n/);
    expect(envoye()).toContain('Jean');
    expect(envoye()).not.toContain('Secret du résultat');
    await poser(n, { niveau: 'resultats', resultat });
    expect(envoye()).toContain('Secret du résultat');
    expect(envoye()).toContain('… et d’autres lignes');
  });

  it('dit au modèle que les résultats manquent, et quel réglage les joindrait', async () => {
    const n = await avecCle();
    const corps = { demande: 'Commente', fournisseur: 'anthropic', modele: 'claude-opus-5-6', tuiles: [] };
    for (const niveau of ['structure', 'valeurs', 'resultats'] as const) {
      const attendu = niveau !== 'resultats';
      reponses = [claude('Bien.'), claude('Bien.')];
      await poser(n, { niveau });
      expect(envoye().includes('indique le réglage « Avec les résultats »'), `requête, ${niveau}`).toBe(attendu);
      await n.envoyer('/api/ia/dashboards/exemple:fr/d1', { ...corps, niveau });
      expect(envoye().includes('indique le réglage « Avec les résultats »'), `dashboard, ${niveau}`).toBe(attendu);
    }
  });

  it('nomme ce réglage comme l’interface', () => {
    const lire = (langue: string) => readFileSync(new URL(`../../web/src/langue/${langue}.ts`, import.meta.url), 'utf8');
    for (const langue of ['fr', 'en'] as const) {
      const nom = /indique le réglage « (.+?) »/.exec(ecrireLaConsigne('sqlite', langue, 'structure', '', null))![1]!;
      expect(lire(langue)).toContain(`resultats: ['${nom}'`);
    }
  });

  it('dit au modèle ce que la base reproche à la requête ouverte', async () => {
    const n = await avecCle();
    reponses = [claude(sql('SELECT titre FROM jeux;'))];
    await poser(n, { demande: 'Corrige', sql: 'SELECT titr FROM jeux' });
    expect(envoye()).toContain('<erreur>\\nno such column: titr\\n</erreur>');
  });

  it('ne rappelle pas une réponse faite avec plus de données qu’on n’en permet maintenant', () => {
    const e = (texte: string, niveau: Echange['niveau']): Echange => ({ id: texte, quand: 0, demande: `d-${texte}`, texte, questions: [], proposition: null, modele: 'm', niveau, lus: 0, ecrits: 0 });
    const tous = [e('a', 'structure'), e('b', 'resultats'), e('c', 'valeurs')];
    const textes = (n: Echange['niveau']) => rappeler(tous, n).filter((t) => t.role === 'assistant').map((t) => t.texte);
    expect([textes('structure'), textes('valeurs'), textes('resultats')]).toEqual([['a'], ['a', 'c'], ['a', 'b', 'c']]);
  });

  it('abrège une structure trop longue sans oublier les noms', () => {
    const tables = Array.from({ length: 900 }, (_, k) => ({ schema: null, nom: `table_${k}`, genre: 'table' as const, cles: [], lignes: 3, colonnes: Array.from({ length: 5 }, (_x, c) => ({ nom: `colonne_${c}`, type: 'TEXT', cle: c === 0, obligatoire: true })) }));
    const texte = decrireStructure(tables);
    expect(texte.length).toBeLessThan(80_000);
    expect(texte).toContain('table_899');
  });
});

describe('vérification', () => {
  it('fait corriger une requête fausse avant de la montrer', async () => {
    const n = await avecCle();
    reponses = [claude(sql('SELECT nom FROM jeux;')), claude(sql('SELECT titre FROM jeux;', 'Corrigée.'))];
    expect((await poser(n)).json().echange).toMatchObject({ texte: 'Corrigée.', lus: 246, ecrits: 80, proposition: { sql: 'SELECT titre FROM jeux;', etat: 'verifiee' } });
    expect(appels[1]!.corps.messages.at(-1).content).toContain('no such column: nom');
  });

  it('s’arrête après deux corrections et montre l’erreur', async () => {
    const n = await avecCle();
    reponses = [1, 2, 3].map((k) => claude(sql(`SELECT absent${k} FROM jeux;`)));
    expect((await poser(n)).json().echange.proposition).toMatchObject({ sql: 'SELECT absent3 FROM jeux;', etat: 'refusee', erreur: 'no such column: absent3' });
    expect(appels).toHaveLength(3);
  });

  it('garde la première réponse si la correction échoue', async () => {
    const n = await avecCle('openai', {}, MODELES.openai);
    reponses = [openai(sql('SELECT absent FROM jeux;')), () => json({}, 500)];
    expect((await poser(n, { fournisseur: 'openai' })).json().echange.proposition).toMatchObject({ etat: 'refusee' });
  });

  it('ne contrôle que le début d’un script qui crée ses tables, et n’exécute rien', async () => {
    const n = await avecCle();
    reponses = [claude(sql('CREATE TABLE prets (id INTEGER PRIMARY KEY);\nINSERT INTO prets VALUES (1);'))];
    expect((await poser(n)).json().echange.proposition).toMatchObject({ etat: 'partielle', erreur: null });
    const { tables } = (await n.lire('/api/sources/exemple:fr/schema')).json();
    expect(tables.map((t: { nom: string }) => t.nom)).not.toContain('prets');
  });

  it('refuse ce que le site interdit', async () => {
    const n = await avecCle();
    reponses = [1, 2, 3].map(() => claude(sql("ATTACH 'x.db' AS x;")));
    expect((await poser(n)).json().echange.proposition.etat).toBe('refusee');
  });
});

const enJson = (langue: string, x: unknown, texte = 'Voici.') => `${texte}\n\n\`\`\`${langue}\n${JSON.stringify(x)}\n\`\`\``;
const parMois = { type: 'barres', champs: { x: [{ colonne: 'debut', pas: 'mois' }], y: [{ colonne: '*', calcul: 'compte' }] } } as const;

describe('graphiques', () => {
  const parties = 'SELECT debut, duree_min FROM parties';

  it('en propose un pour la requête ouverte, après l’avoir essayé sur ses colonnes', async () => {
    const n = await avecCle();
    reponses = [claude(enJson('graphique', parMois))];
    const { echange } = (await poser(n, { sql: `${parties} ;\n`, demande: 'Par mois, en barres' })).json();
    expect(echange).toMatchObject({ texte: 'Voici.', proposition: null, graphique: { propose: parMois, erreur: null } });
    expect(envoye()).toContain('chandeliers : x*, y*[]');
    expect((await n.lire(DISCUSSION)).json().echanges[0].graphique).toEqual({ propose: parMois, erreur: null });
  });

  it('fait corriger un graphique qui cite une colonne absente, ou incomplet', async () => {
    const n = await avecCle();
    const faux = { type: 'barres', champs: { x: [{ colonne: 'pays' }], y: [{ colonne: 'duree_min', calcul: 'somme' }] } };
    reponses = [claude(`${sql(parties)}\n${enJson('graphique', faux, '')}`), claude(`${sql(parties)}\n${enJson('graphique', { type: 'nuage', champs: { x: 'duree_min' } }, '')}`), claude(`${sql(parties, 'Bon.')}\n${enJson('graphique', parMois, '')}`)];
    expect((await poser(n)).json().echange).toMatchObject({ texte: 'Bon.', proposition: { sql: parties, etat: 'verifiee' }, graphique: { propose: parMois, erreur: null } });
    const reproches = appels.at(-1)!.corps.messages.filter((m: { role: string }) => m.role === 'user').map((m: { content: string }) => m.content);
    expect(reproches[1]).toContain('Le graphique ne convient pas : Le graphique cite une colonne que la requête ne renvoie pas (no such column: pays).');
    expect(reproches[2]).toContain('Il manque « y » au graphique « nuage ».');
  });

  it('n’envoie les valeurs du graphique que si on permet les résultats', async () => {
    const n = await avecCle();
    const resultat = { colonnes: ['mois', 'parties'], lignes: [['janvier', 123456]], tronque: false };
    reponses = [claude('Bien.'), claude('Bien.')];
    await poser(n, { sql: parties, graphique: parMois, resultat });
    expect(envoye()).toContain('<graphique_affiche>');
    expect(envoye()).not.toContain('123456');
    await poser(n, { sql: parties, graphique: parMois, resultat, niveau: 'resultats' });
    expect(envoye()).toMatch(/<valeurs_du_graphique>\\nmois \| parties\\n\\"janvier\\" \| 123456/);
  });

  it('explique chaque type sans prendre trop de place', () => {
    for (const mot of ['barres', 'sankey', 'latitude*', 'heure_jour', 'monnaie', 'prevision']) expect(GUIDE).toContain(mot);
    expect(GUIDE.length).toBeLessThan(4500);
  });
});

describe('dashboards', () => {
  const COMPOSER = '/api/ia/dashboards/exemple:fr/d1';
  const composer = (n: Navigateur, autres: Partial<DemandeDashboard> = {}) =>
    n.envoyer(COMPOSER, { demande: 'Suivre les parties', fournisseur: 'anthropic', modele: 'claude-opus-5-6', niveau: 'structure', tuiles: [], ...autres });
  const tuile = (titre: string, requete: string, autres: object = {}) => ({ titre, sql: requete, graphique: parMois, l: 6, h: 8, ...autres });

  it('compose des tuiles et des variables, vérifiées sans rien exécuter', async () => {
    const n = await avecCle();
    const pays = { nom: ':pays', libelle: 'Pays', genre: 'liste', plusieurs: true, choix: 'SELECT DISTINCT pays FROM joueurs' };
    const filtree = 'SELECT debut FROM parties p JOIN joueurs j ON j.id = p.joueur_id WHERE (:pays IS NULL OR j.pays IN (:pays))';
    reponses = [claude(enJson('dashboard', { nom: 'Suivi', tuiles: [tuile('Par mois', filtree), { titre: 'Joueurs', sql: 'SELECT pseudo FROM joueurs LIMIT 5' }, { texte: '# Suivi' }, { titre: 'Vide' }], variables: [pays, { nom: 'pas un nom' }] }))];
    const { echange } = (await composer(n, { nom: 'Sans nom' })).json();
    expect(echange.dashboard).toEqual({
      nom: 'Suivi',
      tuiles: [
        { remplace: null, genre: 'graphique', titre: 'Par mois', sql: filtree, graphique: parMois, taille: { l: 6, h: 8 }, etat: 'verifiee', erreur: null },
        { remplace: null, genre: 'tableau', titre: 'Joueurs', sql: 'SELECT pseudo FROM joueurs LIMIT 5', etat: 'verifiee', erreur: null },
        { remplace: null, genre: 'texte', titre: '', texte: '# Suivi', etat: 'verifiee', erreur: null },
      ],
      variables: [{ nom: 'pays', libelle: 'Pays', genre: 'liste', plusieurs: true, defaut: [], choix: 'SELECT DISTINCT pays FROM joueurs' }],
    });
    expect(appels[0]!.corps.messages[0].content).toBe('<dashboard nom="Sans nom">\nLe dashboard est vide.\n</dashboard>\n\nSuivre les parties');
    // Elle rejoint la discussion du dashboard, et sert de mémoire à la suivante
    reponses = [claude('Bien.')];
    await composer(n, { demande: 'Et les pays ?' });
    expect(appels[1]!.corps.messages[1].content).toContain('```dashboard\n{"nom":"Suivi","tuiles":[{"titre":"Par mois"');
    expect((await n.lire('/api/ia/discussions/exemple:fr/d1')).json().echanges).toHaveLength(2);
  });

  it('dit au modèle, d’un coup, tout ce qui ne va pas', async () => {
    const n = await avecCle();
    const mauvaises = [tuile('Efface', 'DELETE FROM parties'), tuile('Deux', 'SELECT 1; SELECT 2'), tuile('Absente', 'SELECT debut FROM partis'), tuile('Colonne', 'SELECT titre FROM jeux'), tuile('Bonne', 'SELECT debut FROM parties')];
    reponses = [claude(enJson('dashboard', { tuiles: mauvaises })), claude(enJson('dashboard', { tuiles: [tuile('Bonne', 'SELECT debut FROM parties')] }, 'Mieux.'))];
    expect((await composer(n)).json().echange).toMatchObject({ texte: 'Mieux.', dashboard: { tuiles: [{ titre: 'Bonne', etat: 'verifiee' }] } });
    const reproche = appels[1]!.corps.messages.at(-1).content as string;
    for (const mot of ['« Efface » : Une tuile ne prend', '« Deux » : Une tuile ne prend', '« Absente » : no such table: partis', '« Colonne » : Le graphique cite une colonne']) expect(reproche).toContain(mot);
    expect(reproche).not.toContain('Bonne');
  });

  it('montre comme refusée une tuile que le modèle ne sait pas corriger', async () => {
    const n = await avecCle();
    reponses = [1, 2, 3].map(() => claude(enJson('dashboard', [tuile('Absente', 'SELECT debut FROM partis')])));
    expect((await composer(n)).json().echange.dashboard.tuiles).toMatchObject([{ titre: 'Absente', etat: 'refusee', erreur: 'no such table: partis' }]);
  });

  it('remplace une tuile existante, jamais une inconnue', async () => {
    const n = await avecCle();
    const tuiles = [{ id: 't1', genre: 'graphique', titre: 'Cassée', sql: 'SELECT debu FROM parties', graphique: parMois }] as DemandeDashboard['tuiles'];
    reponses = [claude(enJson('dashboard', { tuiles: [tuile('Réparée', 'SELECT debut FROM parties', { id: 't1' }), tuile('Autre', 'SELECT debut FROM parties', { id: 'inconnue' })] }))];
    expect((await composer(n, { tuiles, visee: { id: 't1' } })).json().echange.dashboard.tuiles.map((t: { remplace: string | null }) => t.remplace)).toEqual(['t1', null]);
    expect(envoye()).toContain('La demande porte sur la tuile « Cassée », id t1.');
    expect(envoye()).toContain('<erreur>\\nno such column: debu\\n</erreur>');
  });

  it('garde pour lui ce qu’on ne permet pas d’envoyer', async () => {
    const n = await avecCle();
    const tuiles = [
      { id: 't1', genre: 'graphique', titre: 'Ventes', sql: 'SELECT debut FROM parties', graphique: parMois }, { id: 't2', genre: 'texte', titre: '', texte: 'Le client Durand a tout acheté' }, { id: 't3', genre: 'tableau', titre: 'Ailleurs' },
    ] as DemandeDashboard['tuiles'];
    const visee = { id: 't1', erreur: 'valeur « Jean » refusée' };
    const valeurs = [{ id: 't1', resultat: { colonnes: ['mois', 'n'], lignes: [['janvier', 987654]], tronque: false } }];
    reponses = [claude('Bien.'), claude('Bien.')];
    await composer(n, { tuiles, visee, valeurs });
    for (const donnee of ['Durand', '987654', 'Jean']) expect(envoye()).not.toContain(donnee);
    expect(envoye()).toContain('lit une autre base');
    await composer(n, { tuiles, visee, valeurs, niveau: 'resultats' });
    for (const donnee of ['Durand', '987654', 'Jean', '<valeurs_affichees tuile=\\"Ventes\\">']) expect(envoye()).toContain(donnee);
  });

  it('oublie sa discussion avec le dashboard', async () => {
    const n = await avecCle();
    reponses = [claude('Bien.')];
    await composer(n);
    await n.demander('DELETE', '/api/dashboards/d1');
    expect((await n.lire('/api/ia/discussions/exemple:fr/d1')).json().echanges).toEqual([]);
  });

  it('demande un compte et une base qui soit la sienne', async () => {
    expect(erreur(await composer(new Navigateur(s.app)))).toEqual([401, 'connexion_requise']);
    expect(erreur(await composer(await avecCle(), { tuiles: [{ id: 'a', genre: 'intrus' as 'texte', titre: '' }] }))).toEqual([400, 'demande_invalide']);
  });
});

describe('discussion', () => {
  it('se retrouve, se poursuit et s’efface', async () => {
    const n = await avecCle();
    reponses = [claude(sql('SELECT titre FROM jeux;', 'Un.')), claude('Deux.')];
    await poser(n);
    await poser(n, { demande: 'Et maintenant ?' });
    expect(appels[1]!.corps.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(appels[1]!.corps.messages[1].content).toBe('Un.\n\n```sql\nSELECT titre FROM jeux;\n```');
    expect((await n.lire(DISCUSSION)).json().echanges.map((e: Echange) => e.texte)).toEqual(['Un.', 'Deux.']);
    expect((await (await compte()).lire(DISCUSSION)).json().echanges).toEqual([]);
    await n.demander('DELETE', DISCUSSION);
    expect((await n.lire(DISCUSSION)).json().echanges).toEqual([]);
  });

  it('disparaît avec sa base', async () => {
    const n = await avecCle();
    const { id } = (await n.deposer('x.sql', 'CREATE TABLE t (a);')).json().base;
    const url = `/api/ia/discussions/base:${id}/o`;
    reponses = [claude('Bien.')];
    expect((await poser(n, {}, url)).statusCode).toBe(200);
    expect(erreur(await poser(await avecCle(), {}, url))).toEqual([404, 'source_inconnue']);
    await n.demander('DELETE', `/api/bases/${id}`);
    expect((await n.lire(url)).json().echanges).toEqual([]);
  });

  it('refuse une demande vide ou démesurée', async () => {
    const n = await avecCle();
    expect(erreur(await poser(n, { demande: '  ' }))).toEqual([400, 'demande_invalide']);
    expect(erreur(await poser(n, { resultat: { colonnes: ['a'], lignes: Array.from({ length: 51 }, () => [1]), tronque: false } }))).toEqual([400, 'demande_invalide']);
  });
});

describe('lecture d’une réponse', () => {
  it('sépare le texte, la requête et les questions', () => {
    expect(lireLaReponse('Trois **pistes** :\n\n```questions\n- Un ?\n2. Deux ?\n\n```\nFin.')).toEqual({ texte: 'Trois pistes :\n\nFin.', sql: null, questions: ['Un ?', 'Deux ?'] });
    expect(lireLaReponse('Avant\n```SQLite\nSELECT 1\n```\n## Après `x`')).toEqual({ texte: 'Avant\n\nAprès x', sql: 'SELECT 1', questions: [] });
  });

  it('garde la dernière requête, même si son bloc n’est pas refermé', () => {
    expect(lireLaReponse('```sql\nSELECT 1\n```\nNon :\n```\nSELECT 2').sql).toBe('SELECT 2');
  });

  it('laisse un bloc d’une autre langue de côté', () => {
    expect(lireLaReponse('```python\nprint(1)\n```\nVoilà.')).toEqual({ texte: 'Voilà.', sql: null, questions: [] });
  });

  it('reconnaît un graphique ou un dashboard, même mal étiqueté', () => {
    expect(lireLaReponse('```json\n{"type":"barres"}\n```').graphique).toEqual({ type: 'barres' });
    expect(lireLaReponse('```\n{"tuiles":[]}\n```')).toMatchObject({ sql: null, dashboard: { tuiles: [] } });
    expect(lireLaReponse('```json\n[1, 2]\n```\nRien.')).toEqual({ texte: 'Rien.', sql: null, questions: [] });
  });

  it('lit du JSON approximatif', () => {
    expect(lireJson('{\n  // les parties\n  "sql": "SELECT a,\n\t\'}, ]\' -- \\"x\\"\nFROM t",\n  "l": [1, 2, ],\n}')).toEqual({ sql: 'SELECT a,\n\t\'}, ]\' -- "x"\nFROM t', l: [1, 2] });
    expect(lireJson('{"a": ')).toBeUndefined();
    expect(lireGraphiqueDe({ type: 'barres', x: { colonne: 'a' }, y: [{ colonne: 'b' }] })).toEqual({ type: 'barres', champs: { x: [{ colonne: 'a' }], y: [{ colonne: 'b' }] } });
  });

  it('ne touche pas aux accents graves d’une requête', () => {
    expect(lireLaReponse('```sql\nSELECT `a b`, 2**3 FROM t\n```').sql).toBe('SELECT `a b`, 2**3 FROM t');
  });
});
