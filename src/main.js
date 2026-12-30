import './styles.css';
import { initPhysics } from './sim/sim.js';
import { Game } from './game.js';
import { blockZoom } from './input/noZoom.js';

blockZoom();

const boot = document.getElementById('boot');
const retry = document.getElementById('boot-retry');

async function start(attempt = 1) {
  try {
    await Promise.all([initPhysics(), document.fonts.load('20px "Lilita One"'), document.fonts.load('800 15px Nunito')]);
    const game = new Game(document.getElementById('game'));
    boot.remove();
    if (new URLSearchParams(location.search).has('debug')) window.__wobble = game;
  } catch (err) {
    console.error(err);
    if (attempt < 3) return setTimeout(() => start(attempt + 1), 1500 * attempt);
    document.getElementById('boot-text').textContent = "The wobblers didn't wake up. This game needs WebGL and WebAssembly.";
    retry.hidden = false;
    retry.onclick = () => location.reload();
  }
}
start();
