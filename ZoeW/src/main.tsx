import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { AppErrorBoundary } from './app/components/shell/AppErrorBoundary';
import { TermsGate } from './app/components/TermsGate';
import { connectAppCalls } from './app/lifecycle/app-calls';
import { termsAccepted } from './core/terms';
import { ROOT_ERROR_OPTIONS } from './app/root-errors';
import './styles/app.css';
import './styles/react-root.css';
import './styles/native.css';
import './styles/theme-dark.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root missing from index.html');

connectAppCalls();

if (import.meta.env.VITE_EXPOSE_GLOBALS === '1') {
    import('../../tools/audit-tools/zoew/runtime/expose-globals').then((m) => m.exposeGlobals());
}

function Root() {
    const [accepted, setAccepted] = useState(() => import.meta.env.VITE_EXPOSE_GLOBALS === '1' || termsAccepted());
    return accepted ? <App /> : <TermsGate onAccept={() => setAccepted(true)} />;
}

const app = <AppErrorBoundary><Root /></AppErrorBoundary>;
const tree = import.meta.env.DEV ? <StrictMode>{app}</StrictMode> : app;
createRoot(host, ROOT_ERROR_OPTIONS).render(tree);
