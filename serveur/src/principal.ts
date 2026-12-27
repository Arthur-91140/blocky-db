/** Démarre le serveur. */

import { creerApplication } from './application.ts';
import { lireReglages } from './reglages.ts';

const reglages = lireReglages();
const app = await creerApplication(reglages);
await app.listen({ port: reglages.port, host: reglages.hote });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
