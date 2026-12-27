// Lance le serveur et l'interface ensemble. Usage : npm run dev
import { spawn } from 'node:child_process';

const lances = ['serveur', 'web'].map((nom) => spawn('npm', ['run', 'dev', '-w', nom], { stdio: 'inherit' }));

const tout = (signal) => lances.forEach((p) => p.kill(signal));
for (const p of lances) {
  p.on('exit', (code) => {
    tout('SIGTERM');
    process.exitCode ??= code ?? 0;
  });
}
process.on('SIGINT', () => tout('SIGINT'));
process.on('SIGTERM', () => tout('SIGTERM'));
