import type { readExif } from '@/lib/image/engine';
import type { ToolStrings } from '../_shared/strings';

type Result = Awaited<ReturnType<typeof readExif>>;

const PRIORITY = ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate', 'ModifyDate', 'Orientation', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Software', 'Artist', 'Copyright', 'ImageDescription', 'latitude', 'longitude', 'GPSAltitude'];

export function ExifTable({ name, result, s }: { name: string; result: Result | 'loading' | 'error' | undefined; s: ToolStrings }) {
  return (
    <details className="rounded-xl border border-border" open data-testid="exif-table">
      <summary className="cursor-pointer truncate px-3 py-2 text-sm font-medium">{name}</summary>
      <div className="max-h-64 overflow-auto px-3 pb-3 text-xs">
        {!result || result === 'loading' ? (
          <p className="text-fg-subtle">{s.exifLoading}</p>
        ) : result === 'error' ? (
          <p className="text-fg-subtle" data-testid="exif-none">
            {s.exifNone}
          </p>
        ) : Object.keys(result.tags).length === 0 ? (
          <p className="text-fg-subtle" data-testid="exif-none">
            {s.exifNone}
          </p>
        ) : (
          <>
            {result.gps ? (
              <p className="mb-2 rounded-lg bg-warning-soft p-2 text-warning">
                <strong>{s.exifGps}:</strong> {result.gps.latitude.toFixed(5)}, {result.gps.longitude.toFixed(5)}{' '}
                <a
                  className="underline"
                  href={`https://www.openstreetmap.org/?mlat=${result.gps.latitude}&mlon=${result.gps.longitude}#map=15/${result.gps.latitude}/${result.gps.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {s.exifMap}
                </a>
              </p>
            ) : null}
            <table className="w-full border-collapse">
              <tbody>
                {Object.entries(result.tags)
                  .sort(([a], [b]) => {
                    const ia = PRIORITY.indexOf(a);
                    const ib = PRIORITY.indexOf(b);
                    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b);
                  })
                  .map(([k, v]) => (
                    <tr key={k} className="border-t border-border">
                      <th scope="row" className="py-1 pr-2 text-left font-medium text-fg-muted">
                        {k}
                      </th>
                      <td className="break-all py-1">{String(v)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </details>
  );
}
