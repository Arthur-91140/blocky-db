import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Coffre, empreinteMotDePasse, verifierMotDePasse } from '../src/comptes/secrets.ts';
import { MOT_DE_PASSE, Navigateur, demarrer, inscrire, jetonDe } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
beforeAll(async () => {
  s = await demarrer({ fournisseurs: { github: { id: 'id-github', secret: 'secret' } } });
});
afterAll(() => s.fermer());
afterEach(() => vi.restoreAllMocks());

const visiteur = () => new Navigateur(s.app);
const inscription = (email: string, motDePasse = MOT_DE_PASSE) => ({ email, motDePasse, profil: 'leger', langue: 'fr' });
const code = (r: { statusCode: number; json: () => { erreur?: { code: string } } }) => [r.statusCode, r.json().erreur?.code];
const quiSuisJe = async (n: Navigateur) => (await n.lire('/api/session')).json().utilisateur;

describe('inscription', () => {
  it('active le compte par le lien reçu, une seule fois', async () => {
    const n = visiteur();
    expect((await n.envoyer('/api/comptes', inscription('Ana@Exemple.fr'))).statusCode).toBe(202);
    const message = s.courriels.at(-1)!;
    expect(message).toMatchObject({ a: 'ana@exemple.fr', sujet: 'Confirmez votre inscription à blocky-db' });
    expect(await quiSuisJe(n)).toBeNull();
    expect(code(await n.envoyer('/api/session', { email: 'ana@exemple.fr', motDePasse: MOT_DE_PASSE }))).toEqual([403, 'email_non_verifie']);
    const suivre = { jeton: jetonDe(message), genre: 'verification' };
    expect((await n.envoyer('/api/session/suivre', suivre)).json().utilisateur).toEqual({ email: 'ana@exemple.fr', langue: 'fr', profil: 'leger', motDePasse: true });
    expect(await quiSuisJe(n)).toMatchObject({ email: 'ana@exemple.fr' });
    expect(code(await visiteur().envoyer('/api/session/suivre', suivre))).toEqual([410, 'lien_perime']);
  });

  it('ne révèle pas qu’une adresse est déjà prise', async () => {
    await inscrire(s, 'prise@exemple.fr');
    const r = await visiteur().envoyer('/api/comptes', inscription('prise@exemple.fr'));
    expect([r.statusCode, r.json()]).toEqual([202, { envoye: 'prise@exemple.fr' }]);
    expect(s.courriels.at(-1)!.sujet).toContain('Vous avez déjà un compte');
  });

  it('n’active que l’inscription dont vient le lien, même si quelqu’un d’autre a pris l’adresse entre-temps', async () => {
    const email = 'victime@exemple.fr';
    await visiteur().envoyer('/api/comptes', inscription(email, 'le vrai mot de passe'));
    const lien = jetonDe(s.courriels.at(-1)!);
    await visiteur().envoyer('/api/comptes', inscription(email, 'celui de l’intrus !'));
    await visiteur().envoyer('/api/session/suivre', { jeton: lien, genre: 'verification' });
    expect((await visiteur().envoyer('/api/session', { email, motDePasse: 'le vrai mot de passe' })).statusCode).toBe(200);
    expect(code(await visiteur().envoyer('/api/session', { email, motDePasse: 'celui de l’intrus !' }))).toEqual([401, 'identifiants_incorrects']);
  });

  it.each([['pas-une-adresse', MOT_DE_PASSE], ['ok@exemple.fr', 'court']])('refuse %s avec « %s »', async (email, motDePasse) => {
    expect(code(await visiteur().envoyer('/api/comptes', inscription(email, motDePasse)))).toEqual([400, 'demande_invalide']);
  });

  it('n’écrit pas plus de cinq fois par heure à la même adresse', async () => {
    const avant = s.courriels.length;
    for (let k = 0; k < 8; k++) await visiteur().envoyer('/api/session/lien', { email: 'cible@exemple.fr', langue: 'fr' });
    expect(s.courriels.length - avant).toBe(5);
  });
});

it('reconnaît une adresse au domaine accentué, sous ses deux formes', async () => {
  const n = visiteur();
  expect((await n.envoyer('/api/comptes', inscription('Zoe@Pruvost-Rivière.fr'))).json().envoye).toBe('zoe@pruvost-rivière.fr');
  expect(s.courriels.at(-1)!.a).toBe('zoe@xn--pruvost-rivire-6jb.fr');
  // Le message dit d'où il vient
  expect(s.courriels.at(-1)!.texte).toContain('votre adresse a été saisie sur localhost');
  const suivi = await n.envoyer('/api/session/suivre', { jeton: jetonDe(s.courriels.at(-1)!), genre: 'verification' });
  expect(suivi.json().utilisateur.email).toBe('zoe@pruvost-rivière.fr');
  for (const email of ['zoe@pruvost-rivière.fr', 'zoe@xn--pruvost-rivire-6jb.fr']) {
    expect((await visiteur().envoyer('/api/session', { email, motDePasse: MOT_DE_PASSE })).statusCode).toBe(200);
  }
  expect((await n.demander('DELETE', '/api/compte', { email: 'zoe@xn--pruvost-rivire-6jb.fr' })).statusCode).toBe(200);
});

describe('connexion', () => {
  it('ouvre et ferme une session', async () => {
    await inscrire(s, 'bob@exemple.fr');
    const n = visiteur();
    expect(code(await n.envoyer('/api/session', { email: 'bob@exemple.fr', motDePasse: 'raté' }))).toEqual([401, 'identifiants_incorrects']);
    expect(code(await n.envoyer('/api/session', { email: 'inconnu@exemple.fr', motDePasse: 'raté' }))).toEqual([401, 'identifiants_incorrects']);
    const r = await n.envoyer('/api/session', { email: 'BOB@exemple.fr', motDePasse: MOT_DE_PASSE });
    expect(r.cookies.find((c) => c.name === 'session')).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    await n.demander('DELETE', '/api/session');
    expect(await quiSuisJe(n)).toBeNull();
  });

  it('crée un compte sans mot de passe par un lien de connexion', async () => {
    const n = visiteur();
    await n.envoyer('/api/session/lien', { email: 'lien@exemple.fr', langue: 'en' });
    expect(s.courriels.at(-1)!.sujet).toBe('Your blocky-db sign-in link');
    const jeton = jetonDe(s.courriels.at(-1)!);
    expect(code(await n.envoyer('/api/session/suivre', { jeton, genre: 'verification' }))).toEqual([410, 'lien_perime']);
    expect((await n.envoyer('/api/session/suivre', { jeton, genre: 'connexion' })).json().utilisateur).toMatchObject({ motDePasse: false });
  });

  it('change un mot de passe oublié et ferme les sessions ouvertes', async () => {
    const ancien = await inscrire(s, 'oubli@exemple.fr');
    await visiteur().envoyer('/api/comptes/oubli', { email: 'oubli@exemple.fr' });
    const neuf = visiteur();
    await neuf.envoyer('/api/comptes/mot-de-passe', { jeton: jetonDe(s.courriels.at(-1)!), motDePasse: 'un autre assez long' });
    expect(await quiSuisJe(neuf)).toMatchObject({ email: 'oubli@exemple.fr' });
    expect(await quiSuisJe(ancien)).toBeNull();
    expect((await visiteur().envoyer('/api/session', { email: 'oubli@exemple.fr', motDePasse: 'un autre assez long' })).statusCode).toBe(200);
  });
});

describe('réglages', () => {
  it('garde le profil choisi et demande l’ancien mot de passe pour en changer', async () => {
    const n = await inscrire(s, 'reglages@exemple.fr', 'large');
    expect(await quiSuisJe(n)).toMatchObject({ profil: 'large' });
    await n.demander('PATCH', '/api/compte', { profil: 'leger', langue: 'en' });
    expect(await quiSuisJe(n)).toMatchObject({ profil: 'leger', langue: 'en' });
    const changer = (ancien: string) => n.demander('PUT', '/api/compte/mot-de-passe', { ancien, nouveau: 'tout neuf et bien long' });
    expect(code(await changer('faux'))).toEqual([403, 'mot_de_passe_incorrect']);
    expect((await changer(MOT_DE_PASSE)).statusCode).toBe(200);
    expect(await quiSuisJe(n)).not.toBeNull();
  });

  it('supprime le compte après confirmation de l’adresse', async () => {
    const n = await inscrire(s, 'adieu@exemple.fr');
    expect(code(await n.demander('DELETE', '/api/compte', { email: 'autre@exemple.fr' }))).toEqual([422, 'email_different']);
    expect((await n.demander('DELETE', '/api/compte', { email: 'adieu@exemple.fr' })).statusCode).toBe(200);
    expect(code(await visiteur().envoyer('/api/session', { email: 'adieu@exemple.fr', motDePasse: MOT_DE_PASSE }))).toEqual([401, 'identifiants_incorrects']);
  });

  it('refuse les réglages sans compte', async () => {
    expect(code(await visiteur().demander('PATCH', '/api/compte', { langue: 'fr' }))).toEqual([401, 'connexion_requise']);
  });
});

describe('GitHub', () => {
  /** Imite les réponses de GitHub. */
  const github = (id: number, email: string, verified = true) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      return Response.json(u.includes('access_token') ? { access_token: 'acces' } : u.endsWith('/emails') ? [{ email, primary: true, verified }] : { id });
    });

  const passer = async (n: Navigateur, etat?: string) => {
    const depart = await n.lire('/api/oauth/github');
    const vers = new URL(depart.headers.location as string);
    expect([vers.host, vers.searchParams.get('client_id'), vers.searchParams.get('code_challenge_method')]).toEqual(['github.com', 'id-github', 'S256']);
    return n.lire(`/api/oauth/github/retour?code=abc&state=${etat ?? vers.searchParams.get('state')}`);
  };

  it('retrouve le compte qui porte la même adresse confirmée', async () => {
    await inscrire(s, 'git@exemple.fr');
    github(42, 'Git@exemple.fr');
    const n = visiteur();
    expect((await passer(n)).headers.location).toBe('http://localhost:5173/');
    expect(await quiSuisJe(n)).toMatchObject({ email: 'git@exemple.fr', motDePasse: true });
  });

  it('refuse un retour qui ne correspond pas au départ, ou une adresse non confirmée', async () => {
    github(43, 'x@exemple.fr');
    const n = visiteur();
    expect((await passer(n, 'invente')).headers.location).toContain('echec=github');
    github(44, 'y@exemple.fr', false);
    expect((await passer(n)).headers.location).toContain('echec=github');
    expect(await quiSuisJe(n)).toBeNull();
  });

  it('ne propose que les fournisseurs réglés', async () => {
    expect((await visiteur().lire('/api/session')).json().fournisseurs).toEqual(['github']);
    expect(code(await visiteur().lire('/api/oauth/google'))).toEqual([404, 'fournisseur_absent']);
  });
});

describe('secrets', () => {
  it('ne garde des mots de passe qu’une empreinte salée', async () => {
    const [a, b] = await Promise.all([empreinteMotDePasse('été'), empreinteMotDePasse('été')]);
    expect(a).not.toBe(b);
    // « é » peut s'écrire de deux façons en Unicode
    expect([await verifierMotDePasse('été', a), await verifierMotDePasse('été'.normalize('NFD'), a), await verifierMotDePasse('ete', a)]).toEqual([true, true, false]);
  });

  it('n’ouvre un secret qu’avec la bonne clé et pour le bon propriétaire', () => {
    const ferme = new Coffre('clé').fermer('mot de passe', 'connexion:1');
    expect(new Coffre('clé').ouvrir(ferme, 'connexion:1')).toBe('mot de passe');
    expect(new Coffre('clé').ouvrir(ferme, 'connexion:2')).toBeNull();
    expect(new Coffre('autre').ouvrir(ferme, 'connexion:1')).toBeNull();
  });
});
