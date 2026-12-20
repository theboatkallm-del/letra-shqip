// Kthen ikonën nga SVG në PNG 1024×1024 për @capacitor/assets.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const p = f => fileURLToPath(new URL(f, import.meta.url));
await sharp(p('assets/logo.svg'), { density: 300 }).resize(1024, 1024).png().toFile(p('assets/logo.png'));
console.log('assets/logo.png gati');
