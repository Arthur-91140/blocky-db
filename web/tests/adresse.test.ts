import { expect, it } from 'vitest';
import { lireAdresse } from '../src/postgres/adresse.ts';

it.each([
  ['postgres://ana:s%40cret@db.exemple.fr:6543/boutique?sslmode=require', { hote: 'db.exemple.fr', port: 6543, base: 'boutique', identifiant: 'ana', motDePasse: 's@cret' }],
  [' postgresql://ana@db.exemple.fr ', { hote: 'db.exemple.fr', port: 5432, base: 'ana', identifiant: 'ana', motDePasse: '' }],
  ['https://exemple.fr', null],
  ['postgres://', null],
  ['postgres://a:%zz@b/c', null],
])('lit %s', (adresse, attendu) => {
  expect(lireAdresse(adresse)).toEqual(attendu);
});
