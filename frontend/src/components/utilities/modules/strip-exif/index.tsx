import { useCallback, useState } from 'react';
import { RotateCcw } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

import { JobInputs, JobResults } from '../../FileFields';
import { PanelLayout, Row, Toggle } from '../../fields';
import { useFileJob } from '../../job';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import { stripMetadata, type StripOptions } from './metadata';

const DEFAULT_OPTIONS: StripOptions = {
  keepColorProfile: true,
  keepDensity: false,
};

const EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

export default function StripExifPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.stripExif;
  const { options, update, reset } = usePanelOptions<StripOptions>(ctx, DEFAULT_OPTIONS);
  const [removed, setRemoved] = useState<string[]>([]);
  const job = useFileJob(ctx, { suffix: '-clean' });

  const process = useCallback(async () => {
    const seen = new Set<string>();
    setRemoved([]);

    await job.run(async (bytes) => {
      const result = stripMetadata(bytes, options);
      result.removed.forEach((entry) => seen.add(entry));
      // Keep the original extension: the bytes are the same image, only the
      // container's metadata blocks are gone.
      return { data: result.data };
    });

    setRemoved([...seen]);
  }, [job, options]);

  return (
    <PanelLayout
      options={
        <>

          <Toggle
            label={m.keepColorProfile}
            checked={options.keepColorProfile}
            onChange={(keepColorProfile) => update({ keepColorProfile })}
          />
          <Toggle
            label={m.keepDensity}
            checked={options.keepDensity}
            onChange={(keepDensity) => update({ keepDensity })}
          />

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <JobInputs
            files={ctx.files}
            job={job}
            pickOptions={{ title: m.pickImages, filters: [{ name: t.tools.utilities.image.filterName, extensions: EXTENSIONS }] }}
            dropLabel={m.dropImages}
          />
          <JobResults job={job} onRun={process} actionLabel={m.strip}>
            {job.inputs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {m.emptyHint}
              </p>
            ) : (
              removed.length > 0 && (
                <Row label={m.removed}>
                  <div className="flex flex-wrap gap-1.5">
                    {removed.map((entry) => (
                      <Badge key={entry} variant="outline">
                        {entry}
                      </Badge>
                    ))}
                  </div>
                </Row>
              )
            )}
          </JobResults>
        </>
      }
    />
  );
}
