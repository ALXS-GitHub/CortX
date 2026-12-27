/** Writes a made-up `.ani` with the app's own encoder, for Windows to read (`cursor-build.yml`). */
import { writeFileSync } from 'node:fs';
import { writeAni, writeCur, type Picture } from '../../../src/components/utilities/modules/cursors/lib/files.ts';

const picture = (side: number, blue: number): Picture => ({
  side,
  hot: [side / 4, side / 2],
  rgba: new Uint8ClampedArray(side * side * 4).map((_, i) => (i % 4 === 2 ? blue : i % 4 === 3 ? 255 : 0)),
});
const frame = (blue: number) => writeCur([32, 40, 48, 64].map((side) => picture(side, blue)));
writeFileSync(process.argv[2], writeAni([frame(50), frame(150), frame(50), frame(250)], [4, 4, 9, 4]));
