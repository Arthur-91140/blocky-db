/** Pose un tracé dans la page, et rapporte les gestes faits dessus. */

import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as PointeReact } from 'react';
import type { Trace, Vise } from './contexte.ts';
import type { EChartsType } from './moteur.ts';

/** Au-delà, une image se redessine bien plus vite que des milliers de tracés. */
const TROP_DE_TRACES = 2500;
/** Un clic qui tremble n'est pas une zone. */
const ELAN = 8;

export interface ZoneTiree {
  /** Bornes sur chaque axe : des valeurs, ou des rangs de catégories. */
  x?: [number, number];
  y?: [number, number];
}

interface Props {
  trace: Trace;
  largeur: number;
  hauteur: number;
  description: string;
  surClic?: (p: Vise, ou: { x: number; y: number }) => void;
  surVide?: () => void;
  surZone?: (z: ZoneTiree) => void;
}

export function Dessin({ trace, largeur, hauteur, description, surClic, surVide, surZone }: Props) {
  const cadre = useRef<HTMLDivElement>(null);
  const [dessin, setDessin] = useState<EChartsType | null>(null);
  const gestes = useRef({ surClic, surVide });
  gestes.current = { surClic, surVide };
  const [tire, setTire] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const rendu = (trace.points ?? 0) > TROP_DE_TRACES ? 'canvas' : 'svg';

  useEffect(() => {
    let vivant = true;
    let d: EChartsType | undefined;
    void import('./moteur.ts').then(({ init }) => {
      if (!vivant || !cadre.current) return;
      d = init(cadre.current, null, { renderer: rendu, width: largeur, height: hauteur });
      d.on('click', (p) => {
        const e = (p.event as { event?: MouseEvent } | undefined)?.event;
        gestes.current.surClic?.({ serie: p.seriesId ?? '', rang: p.dataIndex, donnee: p.data ?? p.value }, { x: e?.clientX ?? 0, y: e?.clientY ?? 0 });
      });
      d.getZr().on('click', (e: { target?: unknown }) => {
        if (!e.target) gestes.current.surVide?.();
      });
      setDessin(d);
    });
    return () => {
      vivant = false;
      d?.dispose();
      setDessin(null);
    };
    // La taille se change sans tout recommencer, plus bas
  }, [rendu]);

  useEffect(() => {
    if (!dessin || dessin.isDisposed()) return;
    if (dessin.getWidth() !== largeur || dessin.getHeight() !== hauteur) dessin.resize({ width: largeur, height: hauteur });
    dessin.setOption(trace.option, { notMerge: true });
  }, [dessin, trace, largeur, hauteur]);

  // Tirer un cadre pour zoomer. Au doigt, le geste fait défiler la page
  const zones = surZone && trace.zones && (trace.zones.x || trace.zones.y) ? trace.zones : null;
  const ici = (e: PointeReact) => {
    const r = cadre.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const lacher = () => {
    const t = tire;
    setTire(null);
    if (!t || !dessin || !surZone || !zones || Math.max(Math.abs(t.x1 - t.x0), Math.abs(t.y1 - t.y0)) < ELAN) return;
    const [a, b] = [[t.x0, t.y0], [t.x1, t.y1]].map((p) => dessin.convertFromPixel({ gridIndex: 0 }, p)) as unknown as [[number, number], [number, number]];
    if (!a || !b) return;
    const entre = (k: 0 | 1): [number, number] => [Math.min(Number(a[k]), Number(b[k])), Math.max(Number(a[k]), Number(b[k]))];
    surZone({ ...(zones.x && Math.abs(t.x1 - t.x0) >= ELAN ? { x: entre(0) } : {}), ...(zones.y && Math.abs(t.y1 - t.y0) >= ELAN ? { y: entre(1) } : {}) });
  };
  const cadreTire = tire && zones && Math.max(Math.abs(tire.x1 - tire.x0), Math.abs(tire.y1 - tire.y0)) >= ELAN && {
    left: zones.x ? Math.min(tire.x0, tire.x1) : 0, width: zones.x ? Math.abs(tire.x1 - tire.x0) : largeur,
    top: zones.y ? Math.min(tire.y0, tire.y1) : 0, height: zones.y ? Math.abs(tire.y1 - tire.y0) : hauteur,
  };

  return (
    <div
      className="dessin"
      role="img"
      aria-label={description}
      style={{ width: largeur, height: hauteur }}
      onPointerDown={(e) => {
        if (!zones || e.button !== 0 || e.pointerType === 'touch') return;
        const { x, y } = ici(e);
        if (dessin?.containPixel({ gridIndex: 0 }, [x, y])) setTire({ x0: x, y0: y, x1: x, y1: y });
      }}
      onPointerMove={(e) => {
        if (!tire) return;
        const { x, y } = ici(e);
        if (!e.currentTarget.hasPointerCapture(e.pointerId) && Math.hypot(x - tire.x0, y - tire.y0) >= ELAN) e.currentTarget.setPointerCapture(e.pointerId);
        setTire({ ...tire, x1: x, y1: y });
      }}
      onPointerUp={lacher}
      onPointerCancel={() => setTire(null)}
    >
      <div ref={cadre} className="dessin-toile" />
      {cadreTire && <div className="dessin-zone" style={cadreTire} />}
    </div>
  );
}
