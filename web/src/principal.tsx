import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource-variable/atkinson-hyperlegible-mono/index.css';
import 'dockview-react/dist/styles/dockview.css';
import '@xyflow/react/dist/base.css';
import './styles/jetons.css';
import './styles/base.css';
import './styles/interface.css';
import './styles/panneaux.css';
import './styles/sql.css';
import './styles/blocs.css';
import './styles/wireframe.css';
import './styles/ia.css';
import './styles/graphiques.css';
import './styles/dashboards.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { FiletDeLaPage } from './composants/Filet.tsx';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <FiletDeLaPage>
      <App />
    </FiletDeLaPage>
  </StrictMode>,
);
