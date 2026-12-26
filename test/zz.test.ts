import { test } from 'vitest';
import { writeFileSync } from 'node:fs';
import { chases } from './human';
test('x', () => { writeFileSync('/tmp/chase.txt', (['pro', 'mid', 'low', 'lazy'] as const).map((h) => JSON.stringify(chases(h, 16))).join('\n')); }, 300000);
