/**
 * One measuring board measured, in a process of its own (tests/tools/measure/main.ts runs one for each
 * size, so that a board too large for the memory or the time allowed costs the others nothing):
 *   vite-node tests/tools/measure/one.ts <objects>
 * The steps as they finish go to the error stream, the result as one line of JSON to the output.
 */
import { measure } from './speed';

const size = Number(process.argv[2]);
const result = await measure(size, (s) => process.stderr.write(`${s}\n`));
process.stdout.write(`${JSON.stringify(result)}\n`);
