/** pdf.js expects a few browser drawing classes to exist, also when it only reads words. This file is imported before it. */
class Shape {}
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) if (!(name in globalThis)) Object.assign(globalThis, { [name]: Shape })
