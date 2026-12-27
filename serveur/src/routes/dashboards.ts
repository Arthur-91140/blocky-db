/** Dashboards gardés dans le compte. */

import { lireDashboard } from '@blocky-db/graphiques';
import type { Dashboard } from '@blocky-db/graphiques';
import type { FastifyInstance } from 'fastify';
import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import { exigerCompte } from './bases.ts';

/** Taille d'un dashboard, en octets, et nombre par compte. */
const POIDS_MAX = 600_000;
const NOMBRE_MAX = 100;

export interface DashboardGarde {
  dashboard: Dashboard;
  /** Version, à redonner pour l'enregistrer. */
  vu: number;
}

const parametres = { params: { type: 'object', properties: { id: { type: 'string', pattern: '^[\\w-]{1,40}$' } }, required: ['id'] } } as const;

export function routesDashboards(app: FastifyInstance, magasin: Magasin): void {
  const lire = (u: Utilisateur, id: string): DashboardGarde | null => {
    const l = magasin.dashboard(u.id, id);
    return l && { dashboard: JSON.parse(l.contenu) as Dashboard, vu: l.vu };
  };

  app.get('/api/dashboards', async (r) => ({ dashboards: magasin.dashboardsDe(exigerCompte(r).id) }));

  app.get<{ Params: { id: string } }>('/api/dashboards/:id', { schema: parametres }, async (r) => {
    const d = lire(exigerCompte(r), r.params.id);
    if (!d) throw new Refus(404, 'dashboard_absent');
    return d;
  });

  app.put<{ Params: { id: string }; Body: { dashboard: unknown; vu: number } }>(
    '/api/dashboards/:id',
    {
      schema: {
        ...parametres,
        body: { type: 'object', required: ['dashboard', 'vu'], additionalProperties: false, properties: { dashboard: { type: 'object' }, vu: { type: 'integer', minimum: 0 } } },
      },
    },
    async (r) => {
      const u = exigerCompte(r);
      const { id } = r.params;
      const dashboard = lireDashboard(r.body.dashboard);
      if (!dashboard || dashboard.id !== id) throw new Refus(400, 'demande_invalide');
      const contenu = JSON.stringify(dashboard);
      if (Buffer.byteLength(contenu) > POIDS_MAX) throw new Refus(413, 'trop_volumineux');
      if (r.body.vu === 0 && magasin.dashboardsDe(u.id).length >= NOMBRE_MAX) throw new Refus(409, 'trop_de_dashboards', { max: NOMBRE_MAX });
      const vu = magasin.garderDashboard(u.id, id, dashboard.nom, contenu, r.body.vu);
      // Une autre page a écrit entre-temps : l'interface décide quoi faire des deux versions
      if (vu === null) throw new Refus(409, 'dashboard_change', { ...(lire(u, id) ?? {}) });
      return { vu };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/dashboards/:id', { schema: parametres }, async (r) => {
    const u = exigerCompte(r);
    magasin.oublierLesDiscussions(u.id, r.params.id);
    if (!magasin.oublierDashboard(u.id, r.params.id)) throw new Refus(404, 'dashboard_absent');
    return { fait: true };
  });
}
