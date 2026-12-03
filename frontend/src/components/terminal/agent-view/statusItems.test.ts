/**
 * Tests for the status bar's model naming (`statusItems.ts`).
 *
 *     node src/components/terminal/agent-view/statusItems.test.ts
 */
import { currentModel, modelName, prettyModelId } from './statusItems.ts';

let passed = 0;
const failures: string[] = [];
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const models = [
  { value: 'default', displayName: 'Default (recommended)', description: 'Opus 5.5 · Best for everyday, complex tasks', efforts: [], resolved: 'claude-opus-5-5' },
  { value: 'opus', displayName: 'Opus 5.5', description: 'Best for everyday, complex tasks', efforts: [], resolved: 'claude-opus-5-5' },
  { value: 'sonnet', displayName: 'Sonnet 5.5', description: 'Efficient', efforts: [], resolved: 'claude-sonnet-5-5' },
];
equal('default named by the model it stands for', modelName(models[0], models), 'Opus 5.5');
equal('default named from its description', modelName(models[0], [models[0]]), 'Opus 5.5');
equal('a named model keeps its name', modelName(models[2], models), 'Sonnet 5.5');
const state = (model: string) => ({ models, model }) as never;
equal('the resolved id is the named option', currentModel(state('claude-opus-5-5'))?.value, 'opus');
equal('an alias chosen by name', currentModel(state('default'))?.value, 'default');
equal('a model id as a name', prettyModelId('claude-opus-5-5'), 'Opus 5.5');
equal('with its 1M context', prettyModelId('claude-sonnet-5-5[1m]'), 'Sonnet 5.5 (1M)');
equal('with a date', prettyModelId('claude-haiku-4-5-20251001'), 'Haiku 4.5');
equal('anything else as it is', prettyModelId('gpt-x'), 'gpt-x');

if (failures.length > 0) throw new Error(failures.join('\n'));
console.log(`statusItems: ${passed} passed`);
