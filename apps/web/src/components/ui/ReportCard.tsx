import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';

// QBO-style report frame: centered company name / report title / as-of line,
// report body (usually a table), and a centered generated-at footer.
// This is the one visible title of a report page: the page's own <h1> is
// `sr-only` there, so the report is not named twice.
export function ReportCard({
  companyName,
  title,
  subtitle,
  lines = [],
  note,
  children,
}: {
  /** Empty hides the company line (Customize → Header). */
  companyName: string;
  title: string;
  subtitle: string;
  /** More heading lines: date prepared, "Amounts in thousands", filters. */
  lines?: string[];
  /** A footer note printed above the generated-at line. */
  note?: string;
  children: ReactNode;
}) {
  const generatedAt = new Date().toLocaleString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  });
  return (
    <Card>
      <CardContent className="space-y-6 p-6">
        <div className="text-center">
          {companyName && <div className="text-2xl font-semibold">{companyName}</div>}
          <div className="mt-1 text-sm font-medium text-muted-foreground">{title}</div>
          <div className="text-sm text-muted-foreground">{subtitle}</div>
          {lines.map(l => <div key={l} className="text-xs text-muted-foreground">{l}</div>)}
        </div>
        {children}
        {note && <p className="whitespace-pre-line text-sm text-muted-foreground">{note}</p>}
        <div className="border-t pt-4 text-center text-xs text-muted-foreground">{generatedAt}</div>
      </CardContent>
    </Card>
  );
}
