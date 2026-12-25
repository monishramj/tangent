/** The setup's chalk drawings: size, then strokes in drawing order (path, colour, width). `art/draw.mjs` bakes the
 *  pictures; the page uncovers each one along the same strokes. */
const w = '#fefae0', g = '#a3a87c', r = '#bc4749', o = '#6f7850';
export type Stroke = readonly [path: string, colour: string, width: number];
export type Drawing = { size: readonly [number, number]; strokes: readonly Stroke[]; /** drawn instead of the strokes, which then only uncover it */ shapes?: string };

// The app's logo: outlines first, then the chalk is rubbed in along the tangent.
const rub = Array.from({ length: 17 }, (_, i) => 128 + i * 25).map((s, i) => {
  const from = Math.max(24, s - 276), to = Math.min(276, s - 24), a = `${from} ${s - from}`, b = `${to} ${s - to}`;
  return i % 2 ? `${b}L${a}` : `${a}L${b}`;
}).join('L');

export const drawings = {
  logo: { size: [300, 300], shapes: 'M30 270A240 240 0 0 1 270 30V100.8L100.8 270ZM113.5 270L164 219.5A117.6 117.6 0 0 0 152.4 270ZM270 113.5V152.4A117.6 117.6 0 0 0 219.5 164ZM160.6 270A109.4 109.4 0 0 1 270 160.6V270Z', strokes: [
    ['M32 268A238 238 0 0 1 268 32', w, -1], ['M268 32V268H32', w, -1], ['M98 272L272 98', w, 11], ['M156 270A114 114 0 0 1 270 156', w, 8], [`M${rub}`, w, 32]] },
  book: { size: [480, 372], strokes: [['M240 208C204 180 128 176 66 194L28 322C96 304 188 308 240 340', w, 7], ['M240 208C276 180 352 176 414 194L452 322C384 304 292 308 240 340', w, 7], ['M240 208V340', w, 6], ['M25 336C94 318 186 322 240 354 294 322 386 318 455 336', g, 5], ['M72 226q50 -13 92 5M67 247q60 -13 110 5M62 268q38 -13 70 5M300 231q50 -18 92 -5M306 252q50 -18 92 -5M312 273q30 -16 62 -7', g, 5.5], ['M150 160V40M130 140H330', g, 5], ['M160 40Q230 240 300 40', w, 7], ['M208 168 330 24', r, 7]] },
  list: { size: [320, 320], strokes: [['M34 22Q160 14 288 22L292 298Q160 306 30 298z', w, 6], ['M60 66h26v26h-26zM60 122h26v26h-26zM60 178h26v26h-26zM60 234h26v26h-26z', g, 5], ['M108 80H246M108 136H262M108 192H226M108 248H252', g, 6], ['M64 134 73 146 94 114', r, 8], ['M64 190 73 202 94 170', r, 8]] },
  film: { size: [420, 300], strokes: [['M34 14H386q18 0 18 18V206q0 18-18 18H34q-18 0-18-18V32q0-18 18-18z', w, 6], ['M76 40V200M60 184H366', g, 5], ['M92 52Q212 296 332 52', w, 7], ['M214 196 356 66', r, 7], ['M48 254v18M72 244v38M96 256v14M120 238v50M144 250v26M168 243v40M192 256v14M216 240v46M240 252v22M264 244v38M288 256v14M312 247v32M336 254v18M360 242v42M384 256v14', g, 6]] },
  ask: { size: [360, 270], strokes: [['M44 24Q180 16 316 24 336 26 336 46V170Q336 192 316 194H170L112 244 116 194H44Q24 192 24 172V46Q24 26 44 24z', w, 7], ['M150 84q2-32 34-32t34 30q0 20-32 34v16', r, 9], ['M186 160v2', r, 11]] },
  throw: { size: [640, 300], strokes: [['M240 236q-10 -22 6 -26 14 -2 20 22 12 34 54 34 42 0 54 -34 6 -24 20 -22 16 4 6 26 -8 30 -48 44V296M240 236q8 30 48 44V296', w, 6], ['M320 214V24', o, 4], ['M226 184V76M210 96 226 74 242 96', r, 7], ['M414 76V184M398 164 414 186 430 164', r, 7]] },
  ball: { size: [60, 60], strokes: [['M30 30m-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0', w, 20]] },
  plug: { size: [330, 150], strokes: [['M6 78Q50 40 88 76T154 76', g, 6], ['M170 38H232Q246 38 246 52V100Q246 114 232 114H170Q156 114 156 100V52Q156 38 170 38z', w, 7], ['M246 60H296M246 92H296', w, 7]] },
  socket: { size: [330, 150], strokes: [['M324 78Q280 116 240 80T160 76', g, 6], ['M96 26H146Q162 26 162 42V110Q162 126 146 126H96Q80 126 80 110V42Q80 26 96 26z', w, 7], ['M80 60H112M80 92H112', r, 6]] },
  board: { size: [600, 300], strokes: [['M150 18H450q14 0 14 14V222q0 14-14 14H150q-14 0-14-14V32q0-14 14-14z', w, 7], ['M172 44V208M158 192H330', g, 5], ['M186 50Q246 300 312 50', w, 7], ['M259 178 324 77', r, 7], ['M360 60H436M360 84H420', g, 5], ['M360 126H436M360 150H410M360 174H428', g, 5], ['M188 247 162 286M412 247 438 286', g, 6], ['M18 246q30 -14 52 6q22 -20 52 -6v34q-30 -12 -52 6q-22 -18 -52 -6zM70 252v34', w, 5], ['M484 276l44 -26 8 14 -44 26z', w, 6], ['M12 296H588', g, 6]] },
} satisfies Record<string, Drawing>;
export type DrawingName = keyof typeof drawings;
