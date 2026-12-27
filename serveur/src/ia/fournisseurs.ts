/** Les fournisseurs d'IA : une même façon de leur poser une question, quel que soit leur format. */

import { demanderAAnthropic, modelesDAnthropic } from './anthropic.ts';
import { demanderAuFormatOpenAI, modelesAuFormatOpenAI } from './compatible.ts';
import type { AccesIa, Appeler, Modele, Question, Reponse } from './types.ts';

export const demander = (acces: AccesIa, q: Question, appeler: Appeler): Promise<Reponse> =>
  acces.fournisseur === 'anthropic' ? demanderAAnthropic(acces, q, appeler) : demanderAuFormatOpenAI(acces, q, appeler);

export const listerLesModeles = (acces: AccesIa, arret: AbortSignal, appeler: Appeler): Promise<Modele[]> =>
  acces.fournisseur === 'anthropic' ? modelesDAnthropic(acces, arret, appeler) : modelesAuFormatOpenAI(acces, arret, appeler);
