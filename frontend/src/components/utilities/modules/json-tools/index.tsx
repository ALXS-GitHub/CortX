import { useDeferredValue, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Copy, FileUp, FolderOpen, RotateCcw, Save } from 'lucide-react';

import { Segmented } from '@/components/ui/Segmented';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useT, type Messages } from '@/i18n';
import { cn } from '@/lib/utils';

import { Advanced, PanelLayout, Row, TextField, Toggle } from '../../fields';
import { usePanelOptions } from '../../options';
import type { UtilityFiles, UtilityPanelProps } from '../../types';
import { childCount, INDENTS, parseJson, printJson, type Indent, type JsonError, type JsonNode } from './json';

type OutputMode = 'format' | 'minify';

interface JsonOptions {
  output: OutputMode;
  indent: Indent;
  sortKeys: boolean;
  lenient: boolean;
  fileName: string;
}

const DEFAULT_OPTIONS: JsonOptions = {
  output: 'format',
  indent: '2',
  sortKeys: false,
  lenient: false,
  fileName: 'formatted.json',
};

/** Fictional data, one line, so formatting it shows what the tool does. */
const SAMPLE =
  '{"id":"ord-1042","customer":{"name":"Sam Example","email":"sam@example.com"},"items":[{"sku":"MUG-01","qty":2,"price":12.50},{"sku":"TEE-07","qty":1,"price":19.00}],"paid":true,"notes":null,"total":44.00}';

/** Children shown per node in the tree before "… N more". */
const TREE_PAGE = 200;

/** A name in `folder` that is not taken yet: `formatted.json`, then `formatted-1.json`… */
async function freePath(files: UtilityFiles, folder: string, name: string): Promise<string> {
  const first = await files.join(folder, name);
  if (!(await files.exists(first))) return first;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; i < 1000; i++) {
    const candidate = await files.join(folder, `${stem}-${i}${ext}`);
    if (!(await files.exists(candidate))) return candidate;
  }
  return first;
}

function errorText(m: Messages['tools']['utilities']['jsonTools'], error: JsonError): string {
  return error.code === 'unexpectedChar' ? m.unexpectedChar(error.found ?? '') : m.errors[error.code];
}

/** The line the error is on, cut around it, with a caret under the column. */
function ErrorExcerpt({ text, error }: { text: string; error: JsonError }) {
  const line = (text.split('\n')[error.line - 1] ?? '').replace(/\t/g, ' ');
  const start = Math.max(0, error.column - 50);
  const shown = line.slice(start, start + 100);
  return (
    <pre className="overflow-x-auto rounded bg-background/60 px-2 py-1 font-mono text-[12px] leading-snug text-foreground">
      {(start > 0 ? '…' : '') + shown}
      {'\n'}
      <span className="text-destructive">{' '.repeat(error.column - 1 - start + (start > 0 ? 1 : 0))}^</span>
    </pre>
  );
}

function Leaf({ node }: { node: JsonNode }) {
  switch (node.kind) {
    case 'string':
      return <span className="break-all text-success">{node.raw}</span>;
    case 'number':
      return <span className="text-info">{node.raw}</span>;
    case 'boolean':
      return <span className="text-warning">{node.value ? 'true' : 'false'}</span>;
    case 'null':
      return <span className="text-muted-foreground">null</span>;
    default:
      return null;
  }
}

function TreeNode({ label, node, depth, m }: { label: string | null; node: JsonNode; depth: number; m: Messages['tools']['utilities']['jsonTools'] }) {
  const [open, setOpen] = useState(depth < 2);
  const [limit, setLimit] = useState(TREE_PAGE);
  const keyLabel = label !== null && <span className="text-muted-foreground">{label}: </span>;

  if (node.kind !== 'object' && node.kind !== 'array') {
    return (
      <div className="py-px pl-5">
        {keyLabel}
        <Leaf node={node} />
      </div>
    );
  }

  const count = childCount(node);
  const [open1, close1] = node.kind === 'object' ? ['{', '}'] : ['[', ']'];
  const children =
    node.kind === 'object'
      ? node.entries.slice(0, limit).map((e, i) => ({ id: i, label: e.rawKey, node: e.value }))
      : node.items.slice(0, limit).map((item, i) => ({ id: i, label: String(i), node: item }));

  return (
    <div>
      <button
        type="button"
        onClick={() => count > 0 && setOpen(!open)}
        className={cn('flex w-full items-center gap-1 rounded-sm py-px text-left hover:bg-accent/50', count === 0 && 'cursor-default pl-4')}
      >
        {count > 0 && <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />}
        {keyLabel}
        <span className="text-muted-foreground">
          {open1}
          {!open || count === 0 ? `${count > 0 ? '…' : ''}${close1}` : ''}
        </span>
        <span className="text-[11px] text-faint">{node.kind === 'object' ? m.keys(count) : m.items(count)}</span>
      </button>
      {open && count > 0 && (
        <div className="ml-[7px] border-l border-border pl-2">
          {children.map((child) => (
            <TreeNode key={child.id} label={child.label} node={child.node} depth={depth + 1} m={m} />
          ))}
          {count > limit && (
            <button type="button" className="py-px pl-5 text-xs text-primary hover:underline" onClick={() => setLimit(limit + TREE_PAGE)}>
              {m.more(count - limit)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function JsonToolsPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.jsonTools;
  const { options, update, reset } = usePanelOptions<JsonOptions>(ctx, DEFAULT_OPTIONS);
  const [input, setInput] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // Typing in a big document stays smooth: the parse follows a beat behind.
  const source = useDeferredValue(input);
  const parsed = useMemo(() => (source.trim() ? parseJson(source, { lenient: options.lenient }) : null), [source, options.lenient]);

  const output = useMemo(
    () =>
      parsed?.ok
        ? printJson(parsed.node, { indent: options.output === 'minify' ? null : options.indent, sortKeys: options.sortKeys })
        : '',
    [parsed, options.output, options.indent, options.sortKeys],
  );

  const summary = parsed?.ok
    ? parsed.node.kind === 'object'
      ? m.summary.object(childCount(parsed.node))
      : parsed.node.kind === 'array'
        ? m.summary.array(childCount(parsed.node))
        : m.summary.value
    : '';

  const openFile = async () => {
    setFileError(null);
    try {
      const [path] = await ctx.files.pick({ title: m.pickFile, filters: [{ name: 'JSON', extensions: ['json', 'jsonc', 'json5', 'txt'] }] });
      if (!path) return;
      setInput(new TextDecoder().decode(await ctx.files.read(path)));
      setSaved(null);
    } catch (e) {
      setFileError(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    setFileError(null);
    setSaved(null);
    try {
      const folder = await ctx.files.pickDirectory(m.whereToSave);
      if (!folder) return;
      const path = await freePath(ctx.files, folder, options.fileName.trim() || DEFAULT_OPTIONS.fileName);
      await ctx.files.write(path, new TextEncoder().encode(output.endsWith('\n') ? output : `${output}\n`));
      setSaved(path);
    } catch (e) {
      setFileError(e instanceof Error ? e.message : String(e));
    }
  };

  const lenientFixes = parsed && !parsed.ok && (parsed.error.code === 'comment' || parsed.error.code === 'trailingComma');

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.output}>
            <Segmented
              value={options.output}
              onChange={(output) => update({ output })}
              options={[
                { value: 'format', label: m.outputs.format },
                { value: 'minify', label: m.outputs.minify },
              ]}
              className="flex w-full *:flex-1"
            />
          </Row>

          {options.output === 'format' && (
            <Row label={m.indent}>
              <Segmented
                value={options.indent}
                onChange={(indent) => update({ indent })}
                options={INDENTS.map((value) => ({ value, label: m.indents[value] }))}
                className="flex w-full *:flex-1"
              />
            </Row>
          )}

          <Toggle label={m.sortKeys} checked={options.sortKeys} onChange={(sortKeys) => update({ sortKeys })} />

          <Row hint={m.lenientHint}>
            <Toggle label={m.lenient} checked={options.lenient} onChange={(lenient) => update({ lenient })} />
          </Row>

          <Advanced active={options.fileName !== DEFAULT_OPTIONS.fileName}>
            <TextField label={m.fileName} mono value={options.fileName} onChange={(fileName) => update({ fileName })} />
          </Advanced>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <Row label={m.input}>
            <Textarea
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setSaved(null);
              }}
              className="min-h-40 font-mono text-[13px]"
              spellCheck={false}
            />
          </Row>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={openFile}>
              <FileUp />
              {m.openFile}
            </Button>
            {!input && (
              <Button variant="ghost" size="sm" onClick={() => setInput(SAMPLE)}>
                {m.sample}
              </Button>
            )}
          </div>

          {fileError && (
            <p className="flex items-start gap-2 text-xs text-destructive">
              <AlertCircle className="mt-px size-3.5 shrink-0" />
              {fileError}
            </p>
          )}

          {!parsed && <p className="text-sm text-muted-foreground">{m.emptyHint}</p>}

          {parsed && !parsed.ok && (
            <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>
                  <span className="font-medium">{m.errorAt(parsed.error.line, parsed.error.column)}</span>
                  {' · '}
                  {errorText(m, parsed.error)}
                  {lenientFixes && <span className="block text-xs">{m.lenientTip}</span>}
                </span>
              </div>
              <ErrorExcerpt text={source} error={parsed.error} />
            </div>
          )}

          {parsed?.ok && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-sm font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  {m.valid}
                </span>
                <span className="text-xs text-muted-foreground">{summary}</span>
                <div className="ml-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => ctx.copy(output)}>
                    <Copy />
                    {t.common.copy}
                  </Button>
                  <Button size="sm" onClick={save}>
                    <Save />
                    {m.save}
                  </Button>
                </div>
              </div>

              {saved && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate font-mono" title={saved}>
                    {m.saved(saved)}
                  </span>
                  <Button size="xs" variant="ghost" onClick={() => ctx.files.reveal(saved)}>
                    <FolderOpen />
                    {t.tools.utilities.showInFolder}
                  </Button>
                </div>
              )}

              <Tabs defaultValue="text">
                <TabsList>
                  <TabsTrigger value="text">{m.text}</TabsTrigger>
                  <TabsTrigger value="tree">{m.tree}</TabsTrigger>
                </TabsList>
                <TabsContent value="text">
                  <pre className="max-h-[32rem] overflow-auto rounded-md border bg-card p-3 font-mono text-[13px]">{output}</pre>
                </TabsContent>
                <TabsContent value="tree">
                  <div className="max-h-[32rem] overflow-auto rounded-md border bg-card p-2 font-mono text-[13px]">
                    <TreeNode label={null} node={parsed.node} depth={0} m={m} />
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </>
      }
    />
  );
}
