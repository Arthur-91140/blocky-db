/** Pose un élément à la racine de la page : une fenêtre ouverte depuis un cadre agrandi le serait deux fois. */

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const Dehors = ({ children }: { children: ReactNode }) => createPortal(children, document.body);
