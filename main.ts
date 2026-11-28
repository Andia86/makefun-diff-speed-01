// main.ts: the program the harness runs. It turns V8's incremental
// marking off before it imports solve.js (as the house baseline's driver
// does), reads every case from /input/cases.json, answers each with run,
// and writes the answers, one per case in the cases' order, to
// /output/answers.json.
import { setFlagsFromString } from 'node:v8';
setFlagsFromString('--no-incremental-marking');
import { readFileSync, writeFileSync } from 'node:fs';

const { run } = await import('./solve.js');

const cases = JSON.parse(readFileSync('/input/cases.json', 'utf8'));
const answers = new Array(cases.length);
for (let i = 0; i < cases.length; i++) {
  answers[i] = run(cases[i].input);
}
writeFileSync('/output/answers.json', JSON.stringify(answers));
