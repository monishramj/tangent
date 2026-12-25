import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import Setup, { type Info } from './Setup';
import './setup.css';

// Only this small page runs before the tools are there; the app itself opens after it.
const plain: Info = { best: 'neutts', fits: { caramel: false, neutts: true }, sizes: { caramel: 3.65e9, neutts: 8e7 }, tools: 1.5e9, tuck: false };
void invoke<Info>('bootstrap_info').catch(() => plain).then(info => createRoot(document.getElementById('root')!).render(<Setup info={info} />));
