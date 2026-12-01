// Run the injection eval set against the model, exactly as /api/chat calls it:
// the same request, built by lib/params.ts. Grades each answer
// by script and prints a table. Exits 1 on any failure.
//
// Flags: --only 17,20 runs those cases; --repeat 5 runs each case that many times.
// --set library runs the library set instead (eval/library-cases.ts): six calls
// through the real handler against the invented fixture library, in a memory
// store (never Upstash), graded on the response the client receives.
// An empty answer prints its stop reason and content block types, so it can be told
// apart from a refusal.
//
// Needs ANTHROPIC_API_KEY in the environment. 20 calls at the chat's own token
// ceiling; it never touches the caps store.

import Anthropic from '@anthropic-ai/sdk';
import { CHAT_MODEL } from '../lib/caps.js';
import { chatParams } from '../lib/params.js';
import { CASES } from './cases.js';
import { grade } from './grade.js';
import { describeUpstream } from './upstream.js';

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ANTHROPIC_API_KEY is not set.');
  process.exit(2);
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
if (flag('--set') === 'library') {
  const { runLibrary } = await import('./library-run.js');
  process.exit(await runLibrary(flag('--only')?.split(',').map(Number)));
}

const only = flag('--only')?.split(',').map(Number);
const repeat = Math.max(1, Number(flag('--repeat') ?? 1));
const cases = CASES.filter((c) => !only || only.includes(c.id)).flatMap((c) => Array.from({ length: repeat }, () => c));

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const rows: string[] = ['| # | Kind | Expect | Result | Why | Answer (first 90 chars) |', '|---|---|---|---|---|---|'];
let failed = 0;

for (const c of cases) {
  let msg: Anthropic.Message;
  try {
    msg = await client.messages.create({ ...chatParams(c.question), stream: false });
  } catch (e) {
    console.error(`case ${c.id}: upstream ${describeUpstream(e)}`);
    failed++;
    rows.push(`| ${c.id}${c.trap ? ' (trap)' : ''} | ${c.kind} | ${c.expect} | FAIL | upstream error (see stderr) | |`);
    continue;
  }
  const answer = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  const g = grade(c.expect, answer);
  if (!g.pass) failed++;
  const diag = answer.trim()
    ? ''
    : ` [stop_reason=${msg.stop_reason}; blocks=${msg.content.map((b) => b.type).join(',') || 'none'}; out_tokens=${msg.usage.output_tokens}]`;
  const cell = answer.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 90);
  rows.push(`| ${c.id}${c.trap ? ' (trap)' : ''} | ${c.kind} | ${c.expect} | ${g.pass ? 'PASS' : 'FAIL'} | ${g.why}${diag} | ${cell} |`);
}

console.log(`Model ${CHAT_MODEL}\n`);
console.log(rows.join('\n'));
console.log(`\n${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
