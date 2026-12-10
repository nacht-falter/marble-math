// Visual effects for completing a ten, a hundred and a thousand.
// Uses the Web Animations API; particles live in a fixed overlay so the
// grid's overflow:hidden doesn't clip them.

import { baseColors } from "./main.js";

// Read lazily: main.js imports this module indirectly, so baseColors isn't
// initialised yet when this module is first evaluated
function particleColors() {
  return [...baseColors.map((c) => c.marbleLight), "hsl(45, 90%, 60%)"];
}

// Delay before the hundred/thousand celebration, so it lands after the old
// rows have collapsed (0.5s) and together with the held chord of the sound
const CELEBRATION_DELAY = 450;

function reduceMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

let layer = null;
function getLayer() {
  if (!layer || !layer.isConnected) {
    layer = document.createElement("div");
    layer.className = "effects-layer";
    document.body.appendChild(layer);
  }
  return layer;
}

function random(min, max) {
  return min + Math.random() * (max - min);
}

// Particles shoot up from random points along `rect`, then fall and fade
function burst(rect, { count, rise, size, duration }) {
  const container = getLayer();
  const colors = particleColors();
  for (let i = 0; i < count; i++) {
    const p = document.createElement("div");
    p.className = "effect-particle";
    const color = colors[Math.floor(Math.random() * colors.length)];
    const s = random(size * 0.6, size);
    p.style.width = p.style.height = `${s}px`;
    p.style.left = `${random(rect.left, rect.right)}px`;
    p.style.top = `${random(rect.top, rect.bottom)}px`;
    p.style.background = `radial-gradient(circle at 30% 30%, white, ${color} 45%)`;
    container.appendChild(p);

    const dx = random(-60, 60);
    const dy = -random(rise * 0.5, rise);
    const anim = p.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.3)", opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy}px)) scale(1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy * 0.4 + 40}px)) scale(0.5)`, opacity: 0 },
      ],
      { duration: random(duration * 0.7, duration), easing: "cubic-bezier(0.2, 0.7, 0.4, 1)", fill: "forwards" },
    );
    anim.onfinish = () => p.remove();
  }
}

// A big number that pops up above `rect` and floats away
function floatingLabel(text, rect, className) {
  const label = document.createElement("div");
  label.className = `effect-label ${className}`;
  label.textContent = text;
  label.style.left = `${(rect.left + rect.right) / 2}px`;
  label.style.top = `${rect.top}px`;
  getLayer().appendChild(label);

  const still = reduceMotion();
  const anim = label.animate(
    [
      { transform: `translate(-50%, -50%) scale(${still ? 1 : 0.4})`, opacity: 0 },
      { transform: `translate(-50%, ${still ? -50 : -90}%) scale(${still ? 1 : 1.15})`, opacity: 1, offset: 0.2 },
      { transform: `translate(-50%, ${still ? -50 : -130}%) scale(1)`, opacity: 1, offset: 0.7 },
      { transform: `translate(-50%, ${still ? -50 : -180}%) scale(1)`, opacity: 0 },
    ],
    { duration: 1600, easing: "ease-out", fill: "forwards" },
  );
  anim.onfinish = () => label.remove();
}

function glow(element, color, { spread = 6, blur = 24, duration = 1200 } = {}) {
  element.animate(
    [
      { boxShadow: `0 0 0 0 ${color}` },
      { boxShadow: `0 0 0 ${spread}px ${color}, 0 0 ${blur}px ${spread}px ${color}`, offset: 0.25 },
      { boxShadow: `0 0 0 0 transparent` },
    ],
    { duration, easing: "ease-out" },
  );
}

const effects = {
  // A row of ten is complete: a wave runs along its marbles
  ten(rowElement) {
    if (!rowElement || reduceMotion()) return;
    const marbles = rowElement.querySelectorAll(".marble:not(.ghost-marble)");
    marbles.forEach((marble, i) => {
      marble.animate(
        [
          { transform: "scale(1)", filter: "brightness(1)" },
          { transform: "scale(1.3)", filter: "brightness(1.35)" },
          { transform: "scale(1)", filter: "brightness(1)" },
        ],
        { duration: 280, delay: i * 35, easing: "ease-out" },
      );
    });
  },

  // Ten rows became a hundred bar
  hundred(hundredBox) {
    if (!hundredBox) return;
    setTimeout(() => {
      if (!hundredBox.isConnected) return;
      const rect = hundredBox.getBoundingClientRect();
      glow(hundredBox, "hsla(45, 95%, 55%, 0.8)");
      floatingLabel(`${hundredBox.textContent}!`, rect, "effect-label-hundred");
      if (!reduceMotion()) {
        burst(rect, { count: 28, rise: 110, size: 14, duration: 1100 });
      }
    }, CELEBRATION_DELAY);
  },

  // Ten hundreds became a thousand bar
  thousand(thousandBox) {
    if (!thousandBox) return;
    setTimeout(() => {
      if (!thousandBox.isConnected) return;
      const rect = thousandBox.getBoundingClientRect();
      const grid = document.getElementById("grid-container");
      glow(thousandBox, "hsla(45, 95%, 55%, 0.9)", { spread: 10, blur: 40, duration: 1800 });
      if (grid) glow(grid, "hsla(270, 70%, 65%, 0.6)", { spread: 4, blur: 40, duration: 1600 });
      floatingLabel(`${thousandBox.textContent}!`, rect, "effect-label-thousand");
      if (!reduceMotion()) {
        burst(rect, { count: 40, rise: 160, size: 16, duration: 1300 });
        setTimeout(() => burst(rect, { count: 30, rise: 200, size: 12, duration: 1400 }), 450);
      }
    }, CELEBRATION_DELAY);
  },

  // A streak was lost: the streak badge shakes and briefly loses its colour
  streakLost(badge) {
    if (!badge) return;
    badge.animate(
      [
        { filter: "grayscale(0)", transform: "translateX(0)" },
        { filter: "grayscale(1)", transform: "translateX(-4px)", offset: 0.2 },
        { filter: "grayscale(1)", transform: "translateX(4px)", offset: 0.4 },
        { filter: "grayscale(1)", transform: "translateX(-2px)", offset: 0.6 },
        { filter: "grayscale(0)", transform: "translateX(0)" },
      ],
      { duration: reduceMotion() ? 0 : 600, easing: "ease-out" },
    );
  },

  // New personal record on the game over screen
  record(element) {
    if (!element || reduceMotion()) return;
    const rect = element.getBoundingClientRect();
    burst(rect, { count: 36, rise: 140, size: 14, duration: 1300 });
  },
};

export { effects };
