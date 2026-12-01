/** @type {import('tailwindcss').Config} */

// Sistema de diseño Concierge del prototipo (Hotel Resort Sierra Madre · Hospedaje):
// neutros zinc, color de marca champán #b89b6a y tipografía Geist.
const zinc = {
  50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#a1a1aa', 500: '#71717a',
  600: '#52525b', 700: '#3f3f46', 800: '#27272a', 900: '#18181b', 950: '#09090b',
};
const champan = {
  50: '#faf6ef', 100: '#f3eadb', 200: '#e7d6b9', 300: '#d8c096', 400: '#c8ab7e', 500: '#b89b6a',
  600: '#9c7f50', 700: '#7e6540', 800: '#634f33', 900: '#4a3b27', 950: '#2e2418',
};

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Las pantallas usan slate/blue/indigo/violet/purple; se remapean a la paleta del prototipo.
        slate: zinc,
        blue: champan,
        indigo: champan,
        violet: champan,
        purple: zinc,
        marca: champan,
        hotel: {
          sucia: '#875809',
          limpia: '#1f5fa8',
          inspeccionada: '#1f7a4c',
          bloqueada: '#b42318',
          ocupada: '#3f3f46',
        },
      },
      fontFamily: {
        sans: ['Geist', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
