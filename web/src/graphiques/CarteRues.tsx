/**
 * Points sur un fond de rues. Le fond vient d'OpenFreeMap, qui sert les données
 * d'OpenStreetMap sans clé ni compte. C'est le seul endroit du site qui s'adresse à
 * un autre serveur : il ne reçoit que la partie du monde regardée, jamais les points.
 */

import type { Filtre } from '@blocky-db/graphiques';
import { LngLatBounds, Map as Carte, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import ouvrier from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useMemo, useRef, useState } from 'react';
import { filtresDuPoint, pointsDeCarte } from './cartes.ts';
import { EFFACE, bulle } from './contexte.ts';
import type { Contexte } from './contexte.ts';

setWorkerUrl(ouvrier);

const FONDS = { clair: 'https://tiles.openfreemap.org/styles/positron', sombre: 'https://tiles.openfreemap.org/styles/dark' };

/** Cartes affichées, pour en tirer une image. */
export const cartes = new WeakMap<HTMLElement, Carte>();

export default function CarteRues({ c, surPoint }: { c: Contexte; surPoint: (f: Filtre[], ou: { x: number; y: number }) => void }) {
  const cadre = useRef<HTMLDivElement>(null);
  const [carte, setCarte] = useState<Carte | null>(null);
  const [panne, setPanne] = useState(false);
  const sombre = document.documentElement.dataset.theme === 'sombre';
  const lus = useMemo(() => pointsDeCarte(c), [c]);
  const actuel = useRef({ c, lus, surPoint });
  actuel.current = { c, lus, surPoint };
  const t = c.textes.graphiques;

  useEffect(() => {
    let m: Carte;
    try {
      m = new Carte({
        container: cadre.current!, style: FONDS[sombre ? 'sombre' : 'clair'], center: [2.4, 46.6], zoom: 1.5, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
        locale: { 'NavigationControl.ZoomIn': t.carte.plus, 'NavigationControl.ZoomOut': t.carte.moins, 'AttributionControl.ToggleAttribution': t.carte.sources },
      });
    } catch {
      // Pas de WebGL sur cet ordinateur
      setPanne(true);
      return;
    }
    cartes.set(cadre.current!, m);
    m.touchZoomRotate.disableRotation();
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    const info = new Popup({ closeButton: false, closeOnClick: false, className: 'graphique-bulle carte-bulle', maxWidth: '320px' });
    m.on('load', () => {
      // Les noms suivent la langue du site, quand la carte la connaît
      for (const calque of m.getStyle().layers) {
        if (calque.type === 'symbol' && /name/.test(JSON.stringify(calque.layout?.['text-field'] ?? ''))) {
          m.setLayoutProperty(calque.id, 'text-field', ['coalesce', ['get', `name:${actuel.current.c.langue}`], ['get', 'name:latin'], ['get', 'name']]);
        }
      }
      m.addSource('points', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'points', type: 'circle', source: 'points',
        paint: {
          'circle-radius': ['/', ['get', 'taille'], 2], 'circle-color': ['get', 'couleur'], 'circle-opacity': ['get', 'opacite'],
          'circle-stroke-color': actuel.current.c.couleurs.fond, 'circle-stroke-width': 1,
        },
      });
      m.on('mousemove', 'points', (e: MapLayerMouseEvent) => {
        const p = actuel.current.lus.points[Number(e.features?.[0]?.properties.rang)];
        if (!p) return;
        m.getCanvas().style.cursor = 'pointer';
        const { titre, lignes } = actuel.current.lus.decrire(p);
        info.setLngLat([p.lon, p.lat]).setDOMContent(bulle(titre, lignes)).addTo(m);
      });
      m.on('mouseleave', 'points', () => {
        m.getCanvas().style.cursor = '';
        info.remove();
      });
      m.on('click', 'points', (e: MapLayerMouseEvent) => {
        const p = actuel.current.lus.points[Number(e.features?.[0]?.properties.rang)];
        if (p) actuel.current.surPoint(filtresDuPoint(actuel.current.c, p), { x: e.originalEvent.clientX, y: e.originalEvent.clientY });
      });
      setCarte(m);
    });
    // Une tuile manquante n'est pas une panne ; un fond qui n'arrive jamais, si
    m.on('error', () => m.isStyleLoaded() || m.getStyle() || setPanne(true));
    return () => {
      setCarte(null);
      m.remove();
    };
  }, [sombre]);

  useEffect(() => {
    if (!carte) return;
    (carte.getSource('points') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      // Les plus grands dessous, pour que les petits restent visibles
      features: lus.points.map((p, rang) => ({ p, rang })).sort((a, b) => b.p.taille - a.p.taille).map(({ p, rang }) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { rang, taille: p.taille, couleur: p.couleur, opacite: p.retenu ? 0.8 : EFFACE },
      })),
    });
  }, [carte, lus]);

  // On cadre sur les points quand ils changent, pas quand on règle leur couleur
  const etendue = useMemo(() => {
    if (lus.points.length === 0) return null;
    const b = new LngLatBounds();
    for (const p of lus.points) b.extend([p.lon, p.lat]);
    return b;
  }, [c.d]);
  useEffect(() => {
    if (carte && etendue) carte.fitBounds(etendue, { padding: Math.min(48, c.h / 6), maxZoom: 13, duration: 0 });
  }, [carte, etendue]);

  return (
    <div className="carte-rues" style={{ width: c.l, height: c.h }}>
      <div ref={cadre} className="carte-cadre" />
      {panne && <p className="carte-panne doux">{t.carte.panne}</p>}
      {!panne && lus.ecartes > 0 && <p className="carte-note doux">{t.coordonnees(lus.ecartes)}</p>}
    </div>
  );
}
