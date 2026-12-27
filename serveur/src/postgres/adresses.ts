/**
 * Trouve l'adresse d'un serveur, et refuse toutes celles qui ne sont pas publiques.
 *
 * N'importe qui peut demander une connexion : sans ce contrôle, le site servirait
 * à atteindre le réseau où il est hébergé. On se connecte ensuite à l'adresse
 * vérifiée, jamais au nom, qui pourrait changer de réponse entre-temps.
 */

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { ErreurMoteur } from '../commun/resultat.ts';

/** Plages réservées, privées ou locales : https://www.iana.org/assignments/iana-ipv4-special-registry */
const RESERVEES = new BlockList();
for (const [adresse, prefixe] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) RESERVEES.addSubnet(adresse, prefixe, 'ipv4');

export const estPublique = (ipv4: string): boolean => isIP(ipv4) === 4 && !RESERVEES.check(ipv4, 'ipv4');

const refus = (complement: string, hote: string) => new ErreurMoteur('connexion', `${complement}: ${hote}`, { complement });

/**
 * IPv4 seulement. En IPv6, les machines d'un réseau domestique ont elles aussi
 * des adresses publiques : rien ne les distinguerait d'un serveur distant.
 */
export async function resoudre(hote: string, localPermis = false): Promise<string> {
  const chercher = (family: 4 | 6) => lookup(hote, { family, all: true }).then((l) => l.map((a) => a.address), () => []);
  if (isIP(hote) === 6) throw refus('ipv6', hote);
  const adresses = await chercher(4);
  if (adresses.length === 0) throw refus((await chercher(6)).length ? 'ipv6' : 'introuvable', hote);
  // Une seule adresse privée dans la réponse suffit à la rendre suspecte
  if (!localPermis && !adresses.every(estPublique)) throw refus('prive', hote);
  return adresses[0]!;
}
